/**
 * "Envoyer à l'entreprise": one bundled email carrying every unresolved
 * contractor question about a devis — or about one invoice / situation of
 * that devis (claim questions). Shared by the devis route and the claim
 * workspace so both keep the same guarantees:
 *   - idempotent per (question ids + latest message id) dedupe key;
 *   - questions frozen (row-locked compare) before anything leaves;
 *   - portal token rotated only when an email actually goes out;
 *   - follow-up rounds thread with the previous email of the same subject.
 */
import type { DevisCheck } from "@shared/schema";
import { storage } from "../storage";
import { env } from "../env";
import { issueDevisCheckToken, buildPortalUrl } from "./devis-checks";
import { queueDevisCheckBundle, sendCommunication } from "../communications/email-sender";

export const SENDABLE_CHECK_STATUSES = ["open", "awaiting_contractor", "awaiting_architect"] as const;

export type ClaimQuestionSubject =
  | { kind: "invoice"; id: number; label: string }
  | { kind: "situation"; id: number; label: string };

export type CheckBundleSendResult =
  | { ok: true; communicationId: number; reused: boolean; checksSent: number; portalUrl?: string }
  | { ok: false; status: number; message: string };

/** Dedupe prefix per subject: devis rounds and each claim's rounds thread separately. */
export function checkBundleDedupePrefix(devisId: number, subject?: ClaimQuestionSubject): string {
  if (!subject) return `devis-check-bundle:${devisId}:`;
  return `claim-check-bundle:${subject.kind}:${subject.id}:`;
}

export async function sendCheckBundle(opts: {
  devisId: number;
  /** Every question of the subject; unresolved ones are bundled. */
  checks: DevisCheck[];
  subject?: ClaimQuestionSubject;
  userId: number | null;
}): Promise<CheckBundleSendResult> {
  const { devisId, subject } = opts;
  const devis = await storage.getDevis(devisId);
  if (!devis) return { ok: false, status: 404, message: "Devis not found" };
  const contractor = await storage.getContractor(devis.contractorId);
  if (!contractor) return { ok: false, status: 404, message: "Contractor not found" };
  if (!contractor.email) return { ok: false, status: 409, message: "Contractor has no email on file" };

  // Every unresolved check joins the bundle, whichever side holds the ball:
  // this is what makes follow-up rounds go out.
  const sendable = opts.checks.filter((c) =>
    (SENDABLE_CHECK_STATUSES as readonly string[]).includes(c.status));
  if (sendable.length === 0) return { ok: false, status: 409, message: "No open checks to send" };

  // Canonical origin only — never derive the portal URL from the Host header.
  if (!env.PUBLIC_BASE_URL) return { ok: false, status: 500, message: "PUBLIC_BASE_URL is not configured" };
  const baseUrl = env.PUBLIC_BASE_URL;

  // Same ids + same latest message ⇒ idempotent retry; any new message or
  // question ⇒ a fresh round.
  const sortedIds = sendable.map((c) => c.id).sort((a, b) => a - b);
  const maxMsgId = await storage.getMaxMessageIdForChecks(sortedIds);
  const prefix = checkBundleDedupePrefix(devisId, subject);
  const dedupeKey = `${prefix}m${maxMsgId}:${sortedIds.join(",")}`;

  const priorSameBundle = await storage.getProjectCommunicationByDedupeKey(dedupeKey);
  if (priorSameBundle && priorSameBundle.status === "sent") {
    return { ok: true, communicationId: priorSameBundle.id, reused: true, checksSent: sendable.length };
  }

  // Freeze the exact draft snapshot before any outbound operation.
  const claimed = await storage.freezeDevisCheckDrafts(sendable);
  if (!claimed) return { ok: false, status: 409, message: "Questions changed. Review the latest list before sending." };

  // Hash-only token storage: rotate so the new email carries a working link.
  const issued = await issueDevisCheckToken({
    devisId,
    contractorId: contractor.id,
    contractorEmail: contractor.email,
    createdByUserId: opts.userId,
  });
  const portalUrl = buildPortalUrl(baseUrl, issued.raw);

  // Line position + HT amount let the contractor find each question on the PDF.
  // Situation-line questions point at the devis line the situation line tracks.
  const lineItems = await storage.getDevisLineItems(devisId);
  const lineMap = new Map(lineItems.map((li) => [li.id, li]));
  const summaries = sendable.map((c) => {
    const li = c.lineItemId ? lineMap.get(c.lineItemId) ?? null : null;
    return {
      query: c.query,
      lineDescription: li?.description ?? null,
      lineNumber: li?.lineNumber ?? null,
      totalHt: li?.totalHt ?? null,
    };
  });

  const { communicationId, alreadySent, refreshedBody, refreshedSubject } = await queueDevisCheckBundle({
    devisId,
    portalUrl,
    dedupeKey,
    checkSummaries: summaries,
    claimSubject: subject
      ? { kind: subject.kind === "invoice" ? "facture" : "situation", label: subject.label }
      : undefined,
  });
  if (alreadySent) return { ok: true, communicationId, reused: true, checksSent: sendable.length };

  // Retry path: the reused row must carry the freshly rotated portal URL.
  if (priorSameBundle && priorSameBundle.status !== "sent") {
    await storage.updateProjectCommunication(communicationId, { body: refreshedBody, subject: refreshedSubject });
  }

  const priorThread = await storage.getLatestSentCommunicationByDedupePrefix(prefix);
  try {
    await sendCommunication(communicationId, {
      threadId: priorThread?.emailThreadId ?? null,
      inReplyToMessageId: priorThread?.emailMessageId ?? null,
      sentByUserId: opts.userId,
    });
  } catch (err: unknown) {
    return { ok: false, status: 502, message: err instanceof Error ? err.message : "Email send failed" };
  }

  // Audit: a system message in each question's thread records the dispatch.
  const dispatchNote = `Question envoyée à ${contractor.email} le ${new Date().toLocaleString("fr-FR")}.`;
  await Promise.all(sendable.map((c) => storage.createDevisCheckMessage({
    checkId: c.id, authorType: "system", body: dispatchNote, channel: "email",
  })));

  // Status was frozen before dispatch; never overwrite a reply that arrived meanwhile.
  return { ok: true, communicationId, reused: false, checksSent: sendable.length, portalUrl };
}
