/**
 * Claim workspace (docs/payment-workflow-audit.md): one place to check a
 * request for money, then certify and send it.
 *
 * "Claim checked" merges the old confirm + approve steps. It composes the
 * existing services only — invoice confirmation, invoice approval (which
 * records the architect fee), situation confirmation, situation→invoice
 * choice — so money, locks and ledgers stay with their owners. On top it
 * adds three guarantees:
 *   - one claim at a time: a transaction-scoped advisory lock per claim key;
 *   - version binding: the architect approves exactly what they reviewed,
 *     otherwise 409 and a refreshed workspace;
 *   - unresolved contractor questions block unless a reason is recorded;
 * and an append-only claim_check_events audit row.
 */
import { createHash } from "node:crypto";
import { and, eq, ne, or, sql } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import {
  certificatSources, certificats, claimCheckEvents,
  type Devis, type DevisCheck, type Invoice, type Situation, type SituationLine,
} from "@shared/schema";
import {
  parseClaimKey,
  type ClaimCheckedBody,
  type ClaimKeyParts,
  type ClaimWorkspaceResponse,
} from "@shared/claim-workspace";
import { listPaymentClaims } from "./payment-claims.service";
import { confirmInvoiceDraft } from "./invoice-confirmation.service";
import { approveInvoice } from "./invoice-approval.service";
import { confirmSituation, SituationReviewError } from "./situation-review.service";
import { linkInvoiceToSituation, recordSituationAsInvoice, SituationInvoiceError } from "./situation-invoice.service";
import { SENDABLE_CHECK_STATUSES, type ClaimQuestionSubject } from "./check-bundle-send";

export class ClaimWorkspaceError extends Error {
  constructor(message: string, public status: number = 409, public code?: string, public details?: Record<string, unknown>) {
    super(message);
    this.name = "ClaimWorkspaceError";
  }
}

interface ResolvedClaim {
  parts: ClaimKeyParts;
  devis: Devis;
  invoice: Invoice | null;
  situation: Situation | null;
  situationLines: SituationLine[];
}

async function resolveClaim(key: string): Promise<ResolvedClaim> {
  const parts = parseClaimKey(key);
  if (!parts) throw new ClaimWorkspaceError("Unknown claim.", 404);
  if (parts.source === "invoice") {
    const invoice = await storage.getInvoice(parts.id);
    if (!invoice) throw new ClaimWorkspaceError("Invoice not found.", 404);
    const devis = await storage.getDevis(invoice.devisId);
    if (!devis) throw new ClaimWorkspaceError("Devis not found.", 404);
    // A situation billed by this invoice is checked together with it.
    const situation = (await storage.getSituationsByDevis(devis.id)).find((s) => s.invoiceId === invoice.id) ?? null;
    return { parts, devis, invoice, situation, situationLines: situation ? await storage.getSituationLines(situation.id) : [] };
  }
  if (parts.source === "situation") {
    const situation = await storage.getSituation(parts.id);
    if (!situation) throw new ClaimWorkspaceError("Situation not found.", 404);
    const devis = await storage.getDevis(situation.devisId);
    if (!devis) throw new ClaimWorkspaceError("Devis not found.", 404);
    const invoice = situation.invoiceId != null ? (await storage.getInvoice(situation.invoiceId)) ?? null : null;
    return { parts, devis, invoice, situation, situationLines: await storage.getSituationLines(situation.id) };
  }
  const devis = await storage.getDevis(parts.id);
  if (!devis) throw new ClaimWorkspaceError("Devis not found.", 404);
  const invoice = devis.acompteInvoiceId != null ? (await storage.getInvoice(devis.acompteInvoiceId)) ?? null : null;
  return { parts, devis, invoice, situation: null, situationLines: [] };
}

/** The record contractor questions attach to: the invoice when there is one, else the situation. */
export function questionSubjectFor(claim: Pick<ResolvedClaim, "invoice" | "situation">): ClaimQuestionSubject | null {
  if (claim.situation && (claim.situation.status === "draft" || !claim.invoice)) {
    return { kind: "situation", id: claim.situation.id, label: `n°${claim.situation.situationNumber}` };
  }
  if (claim.invoice) return { kind: "invoice", id: claim.invoice.id, label: claim.invoice.invoiceNumber };
  if (claim.situation) return { kind: "situation", id: claim.situation.id, label: `n°${claim.situation.situationNumber}` };
  return null;
}

async function listQuestions(claim: ResolvedClaim) {
  // Questions asked on the situation stay with the claim after its invoice is linked.
  const rows = [
    ...(claim.situation ? await storage.listClaimChecks({ situationId: claim.situation.id }) : []),
    ...(claim.invoice ? await storage.listClaimChecks({ invoiceId: claim.invoice.id }) : []),
  ];
  return rows.sort((a, b) => a.id - b.id);
}

/**
 * Questions are delivered through the Devis contractor's portal and email.
 * When the invoice belongs to a different contractor (reassigned), that
 * would disclose the claim to the wrong business: refuse until fixed.
 */
export function questionsBlockedReason(claim: Pick<ResolvedClaim, "devis" | "invoice">): string | null {
  if (claim.invoice && claim.invoice.contractorId !== claim.devis.contractorId) {
    return "This invoice belongs to a different contractor than its Devis. Fix the invoice's contractor or Devis before asking questions.";
  }
  return null;
}

/** Deterministic fingerprint of every fact the architect approves in the check step. */
function versionOf(claim: Pick<ResolvedClaim, "devis" | "invoice" | "situation" | "situationLines">): string {
  const facts = {
    devis: { id: claim.devis.id, acompteState: claim.devis.acompteState, acompteInvoiceId: claim.devis.acompteInvoiceId,
      acompteAmountHt: claim.devis.acompteAmountHt, acomptePercent: claim.devis.acomptePercent, amountHt: claim.devis.amountHt },
    invoice: claim.invoice && {
      id: claim.invoice.id, status: claim.invoice.status, amountHt: claim.invoice.amountHt, tvaAmount: claim.invoice.tvaAmount,
      amountTtc: claim.invoice.amountTtc, invoiceNumber: claim.invoice.invoiceNumber, dateIssued: claim.invoice.dateIssued,
      devisId: claim.invoice.devisId, manualIntakeReviewRequired: claim.invoice.manualIntakeReviewRequired,
    },
    situation: claim.situation && {
      id: claim.situation.id, status: claim.situation.status, invoiceId: claim.situation.invoiceId,
      cumulativeHt: claim.situation.cumulativeHt, previousHt: claim.situation.previousHt, netHt: claim.situation.netHt,
      netToPayTtc: claim.situation.netToPayTtc,
    },
    lines: claim.situationLines
      .map((l) => [l.id, l.percentComplete, l.checkStatus, l.cumulativeAmount])
      .sort((a, b) => Number(a[0]) - Number(b[0])),
  };
  return createHash("sha256").update(JSON.stringify(facts)).digest("hex");
}

function money(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

export async function getClaimWorkspace(key: string): Promise<ClaimWorkspaceResponse> {
  const claim = await resolveClaim(key);
  const { devis, invoice, situation } = claim;
  const project = await storage.getProject(devis.projectId);
  if (!project) throw new ClaimWorkspaceError("Project not found.", 404);
  const contractorId = invoice?.contractorId ?? devis.contractorId;
  const contractor = await storage.getContractor(contractorId);

  // The projection lists each record once: a Devis's linked deposit invoice
  // as its deposit claim, a situation with an invoice as that invoice.
  const canonicalKey = canonicalClaimKey(claim);
  const listing = await listPaymentClaims({ projectId: project.id });
  const group = listing.groups.find((g) => g.claims.some((c) => c.key === canonicalKey)) ?? null;
  const projected = group?.claims.find((c) => c.key === canonicalKey) ?? null;
  const version = versionOf(claim);

  const questions = await listQuestions(claim);
  const openQuestions = questions.filter((q) => (SENDABLE_CHECK_STATUSES as readonly string[]).includes(q.status)).length;

  // Certificate already holding this claim (non-superseded).
  const sourceMatch = [
    ...(invoice ? [eq(certificatSources.invoiceId, invoice.id)] : []),
    ...(situation ? [eq(certificatSources.situationId, situation.id)] : []),
  ];
  const [held] = sourceMatch.length
    ? await db.select({ id: certificats.id, reference: certificats.certificateRef, status: certificats.status, track: certificats.certificateTrack })
      .from(certificatSources).innerJoin(certificats, eq(certificats.id, certificatSources.certificatId))
      .where(and(or(...sourceMatch), ne(certificats.status, "superseded"))).limit(1)
    : claim.parts.source === "deposit"
      ? await db.select({ id: certificats.id, reference: certificats.certificateRef, status: certificats.status, track: certificats.certificateTrack })
        .from(certificats).where(and(eq(certificats.acompteDevisId, devis.id), ne(certificats.status, "superseded"))).limit(1)
      : [];
  // An invoiced deposit certificate is keyed by its Devis, not a source row.
  const heldDeposit = !held && invoice && devis.acompteInvoiceId === invoice.id
    ? (await db.select({ id: certificats.id, reference: certificats.certificateRef, status: certificats.status, track: certificats.certificateTrack })
      .from(certificats).where(and(eq(certificats.acompteDevisId, devis.id), ne(certificats.status, "superseded"))).limit(1))[0]
    : undefined;

  const depositLink: ClaimWorkspaceResponse["depositLink"] = projected?.type === "deposit" && canonicalKey === key && claim.parts.source === "invoice" && invoice
    ? {
        status: devis.acompteInvoiceId === invoice.id ? "linked" : devis.acompteInvoiceId == null ? "can_link" : "other_linked",
        linkedInvoiceId: devis.acompteInvoiceId,
      }
    : null;

  // Fee preview only — approveInvoice is the authority that records it.
  const rate = devis.feePercentageOverride != null ? parseFloat(devis.feePercentageOverride) : parseFloat(project.feePercentage ?? "0");
  const feeBase = invoice ? parseFloat(invoice.amountHt) : situation ? parseFloat(situation.netHt) : null;
  const fee = feeBase != null && Number.isFinite(rate) && rate > 0
    ? { ratePercent: rate.toFixed(2), baseHt: money(feeBase), amountHt: money(feeBase * rate / 100) }
    : null;

  const pdf = situation && situation.sourceStorageKey && (situation.status === "draft" || !invoice?.pdfPath)
    ? { url: `/api/situations/${situation.id}/source`, downloadUrl: `/api/situations/${situation.id}/source?download=1`,
        name: situation.sourceFileName ?? `situation-${situation.situationNumber}.pdf` }
    : invoice?.pdfPath
      ? { url: `/api/invoices/${invoice.id}/pdf`, downloadUrl: `/api/invoices/${invoice.id}/pdf?download=1`, name: `facture-${invoice.invoiceNumber}.pdf` }
      : null;

  const linkableInvoices = situation && situation.status === "confirmed" && situation.invoiceId == null
    ? (await storage.getInvoicesByDevis(devis.id))
      .filter((i) => i.id !== devis.acompteInvoiceId && i.status !== "void" && i.status !== "rejected")
      .map((i) => ({ id: i.id, invoiceNumber: i.invoiceNumber, amountHt: i.amountHt, status: i.status }))
    : [];

  // The send route applies the lot / English-description rule to
  // contractor-works certificates only; supplier certificates never need it.
  const heldRow = held ?? heldDeposit ?? null;
  const heldCertificat = heldRow
    ? { ...heldRow, delivered: (await storage.getCertificatSentComms([heldRow.id])).has(heldRow.id) }
    : null;
  const sendBlockers = heldCertificat?.track !== "contractor_works" ? [] : (await storage.getDevisByProject(project.id))
    .filter((d) => d.contractorId === contractorId && d.status !== "void")
    .map((d) => ({ devisId: d.id, devisCode: d.devisCode, missingLot: !d.lotId, missingEnglish: !d.descriptionUk || d.descriptionUk.trim() === "" }))
    .filter((b) => b.missingLot || b.missingEnglish);

  // A deposit with no invoice has no document approval to stand on: the
  // projection calls it certifiable once an amount is set, but the architect
  // must still record "Claim checked" against the exact figures shown.
  const depositCheckPending = claim.parts.source === "deposit" && claim.devis.acompteState === "pending" && !invoice
    ? !(await hasRecordedDepositCheck(key, version))
    : false;

  return {
    key,
    canonicalKey,
    depositCheckPending,
    claim: projected,
    group,
    project: { id: project.id, name: project.name, archived: project.archivedAt != null },
    devis: {
      id: devis.id,
      label: devis.devisNumber ? `${devis.devisCode} · ${devis.devisNumber}` : devis.devisCode,
      contractorId,
      contractorName: contractor?.name ?? "Unknown contractor",
      contractorEmail: contractor?.email ?? null,
    },
    invoice: invoice && {
      id: invoice.id, invoiceNumber: invoice.invoiceNumber, status: invoice.status,
      amountHt: invoice.amountHt, tvaAmount: invoice.tvaAmount, amountTtc: invoice.amountTtc,
      dateIssued: invoice.dateIssued, manualIntakeReviewRequired: invoice.manualIntakeReviewRequired,
      aiConfidence: invoice.aiConfidence,
      validationWarnings: Array.isArray(invoice.validationWarnings)
        ? (invoice.validationWarnings as Array<{ field: string; severity: string; message: string }>)
        : [],
      aiExtractedData: invoice.aiExtractedData,
      hasPdf: !!invoice.pdfPath,
    },
    situation: situation && {
      id: situation.id, situationNumber: situation.situationNumber, status: situation.status,
      invoiceId: situation.invoiceId, cumulativeHt: situation.cumulativeHt, previousHt: situation.previousHt ?? "0.00",
      netHt: situation.netHt, netToPayTtc: situation.netToPayTtc,
      hasSource: !!situation.sourceStorageKey, sourceFileName: situation.sourceFileName,
    },
    linkableInvoices,
    deposit: claim.parts.source === "deposit"
      ? { state: devis.acompteState, amountHt: devis.acompteAmountHt }
      : null,
    pdf,
    fee,
    openQuestions,
    certificat: heldCertificat,
    depositLink,
    questionsBlocked: questionsBlockedReason(claim),
    sendBlockers,
    version,
  };
}

/** The key the "To certify" list uses for this record. */
export function canonicalClaimKey(claim: Pick<ResolvedClaim, "parts" | "devis" | "invoice">): string {
  const { parts, devis, invoice } = claim;
  if (parts.source === "invoice" && invoice && devis.acompteInvoiceId === invoice.id) return `deposit:${devis.id}`;
  if (parts.source === "situation" && invoice) return `invoice:${invoice.id}`;
  return `${parts.source}:${parts.id}`;
}

type DbOrTx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * No-invoice deposit certification from the claim workspace: the architect
 * recorded "Claim checked" against one version of the Devis deposit figures.
 * Called inside the certificate-creation transaction with the LOCKED Devis
 * row, so an amount changed after the check (or never checked) is refused.
 */
export async function verifyCheckedDepositVersionTx(tx: DbOrTx, lockedDevis: Devis, reviewedVersion: string): Promise<boolean> {
  const current = versionOf({ devis: lockedDevis, invoice: null, situation: null, situationLines: [] });
  if (current !== reviewedVersion) return false;
  return hasRecordedDepositCheck(`deposit:${lockedDevis.id}`, current, tx);
}

async function hasRecordedDepositCheck(key: string, version: string, conn: DbOrTx = db): Promise<boolean> {
  const rows = await conn.select({ steps: claimCheckEvents.steps }).from(claimCheckEvents)
    .where(and(eq(claimCheckEvents.claimKey, key), eq(claimCheckEvents.version, version)));
  return rows.some((r) => r.steps.includes("deposit_amount_checked") && !r.steps.includes("failed"));
}

/** Run an existing invoice service result, turning refusals into a workspace error. */
function refuse(status: number, body: Record<string, unknown>): never {
  const message = typeof body.message === "string" ? body.message : "The claim could not be checked.";
  const code = typeof body.code === "string" ? body.code : undefined;
  throw new ClaimWorkspaceError(message, status, code);
}

async function confirmAndApproveInvoice(
  invoiceId: number,
  corrections: ClaimCheckedBody["invoice"],
  userId: number,
  steps: string[],
): Promise<void> {
  const current = await storage.getInvoice(invoiceId);
  if (!current) throw new ClaimWorkspaceError("Invoice not found.", 404);
  if (current.status === "draft") {
    const confirmed = await confirmInvoiceDraft(invoiceId, corrections ?? {}, userId);
    if (!confirmed.ok) refuse(confirmed.status, confirmed.body);
    steps.push("invoice_confirmed");
  } else if (corrections && Object.keys(corrections).length > 0) {
    throw new ClaimWorkspaceError("This invoice is no longer a draft, so its figures cannot be corrected here.", 409);
  }
  const approval = await approveInvoice(invoiceId);
  if (!approval.success) refuse(approval.status, approval.data as Record<string, unknown>);
  if (!("idempotent" in approval.data && approval.data.idempotent)) steps.push("invoice_approved");
}

async function checkSituation(claim: ResolvedClaim, body: ClaimCheckedBody, userId: number, steps: string[]): Promise<number | null> {
  const situation = claim.situation;
  if (!situation) throw new ClaimWorkspaceError("Situation not found.", 404);
  if (situation.status === "draft") {
    const accept = new Set(body.acceptLineIds ?? []);
    const byId = new Map(claim.situationLines.map((l) => [l.id, l]));
    for (const id of Array.from(accept)) {
      const line = byId.get(id);
      if (!line) throw new ClaimWorkspaceError("A ticked line is not on this situation.", 400);
      // Only fill in still-open lines: never overwrite a decision already taken.
      if ((line.checkStatus || "unchecked") === "unchecked") {
        await storage.updateSituationLine(id, { checkStatus: "green" });
      }
    }
    if (accept.size > 0) steps.push("situation_lines_accepted");
    try {
      await confirmSituation(situation.id);
    } catch (err) {
      if (err instanceof SituationReviewError) throw new ClaimWorkspaceError(err.message, err.status);
      throw err;
    }
    steps.push("situation_confirmed");
  }
  if (situation.invoiceId != null) {
    await confirmAndApproveInvoice(situation.invoiceId, body.invoice, userId, steps);
    return situation.invoiceId;
  }
  const choice = body.invoiceChoice;
  if (!choice) throw new ClaimWorkspaceError("Choose: the situation is the invoice, link the separate invoice, or decide later.", 400);
  try {
    if (choice.mode === "situation_is_invoice") {
      const { invoice } = await recordSituationAsInvoice(situation.id);
      steps.push("situation_recorded_as_invoice", "invoice_approved");
      return invoice.id;
    }
    if (choice.mode === "link") {
      await linkInvoiceToSituation(situation.id, choice.invoiceId);
      steps.push("situation_invoice_linked");
      await confirmAndApproveInvoice(choice.invoiceId, body.invoice, userId, steps);
      return choice.invoiceId;
    }
  } catch (err) {
    if (err instanceof SituationInvoiceError) throw new ClaimWorkspaceError(err.message, err.status);
    throw err;
  }
  steps.push("situation_invoice_later");
  return null;
}

export async function markClaimChecked(
  key: string,
  body: ClaimCheckedBody,
  userId: number,
): Promise<{ steps: string[]; invoiceId: number | null }> {
  // A transaction only to hold the per-claim advisory lock for the whole
  // run; the composed services keep their own transactions and row locks.
  return db.transaction(async (lockTx) => {
    await lockTx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`claim-checked:${key}`}))`);
    const claim = await resolveClaim(key);
    const project = await storage.getProject(claim.devis.projectId);
    if (!project) throw new ClaimWorkspaceError("Project not found.", 404);
    if (project.archivedAt != null) throw new ClaimWorkspaceError("This project is archived.", 409);
    if (versionOf(claim) !== body.version) {
      throw new ClaimWorkspaceError("This claim changed since you opened it. Review the latest version and check it again.", 409, "claim_version_changed");
    }
    const questions = await listQuestions(claim);
    const unresolved = questions.filter((q) => (SENDABLE_CHECK_STATUSES as readonly string[]).includes(q.status));
    if (unresolved.length > 0 && !body.proceedReason) {
      throw new ClaimWorkspaceError(
        `${unresolved.length} contractor question(s) on this claim are not resolved. Resolve them or give a reason to go ahead.`,
        409, "claim_open_questions", { openQuestions: unresolved.length },
      );
    }

    const steps: string[] = [];
    let invoiceId: number | null = claim.invoice?.id ?? null;
    let failure: unknown = null;
    try {
      if (claim.parts.source === "situation" || (claim.situation && claim.situation.status === "draft")) {
        invoiceId = await checkSituation(claim, body, userId, steps);
      } else if (claim.invoice) {
        await confirmAndApproveInvoice(claim.invoice.id, body.invoice, userId, steps);
      } else if (claim.parts.source === "deposit") {
        // No-invoice deposit: the check is the amount on the Devis.
        const hasAmount = (claim.devis.acompteAmountHt != null && Number(claim.devis.acompteAmountHt) > 0)
          || (claim.devis.acomptePercent != null && Number(claim.devis.acomptePercent) > 0);
        if (claim.devis.acompteState !== "pending" || !hasAmount) {
          throw new ClaimWorkspaceError("Set up the deposit amount on the Devis before checking it.", 409);
        }
        steps.push("deposit_amount_checked");
      }
    } catch (err) {
      failure = err;
    }

    // Audit every run that changed something, including a partial one.
    if (steps.length > 0 || failure == null) {
      await db.insert(claimCheckEvents).values({
        projectId: project.id,
        claimKey: key,
        devisId: claim.devis.id,
        invoiceId,
        situationId: claim.situation?.id ?? null,
        version: body.version,
        steps: failure ? [...steps, "failed"] : steps,
        openQuestionsReason: unresolved.length > 0 ? body.proceedReason ?? null : null,
        userId,
      });
    }
    if (failure) throw failure;
    return { steps, invoiceId };
  });
}

/** Questions for the claim (newest subject first: situation then invoice). */
export async function listClaimQuestions(key: string) {
  const claim = await resolveClaim(key);
  const questions = await listQuestions(claim);
  return Promise.all(questions.map(async (c) => ({ ...c, messages: await storage.listDevisCheckMessages(c.id) })));
}

export async function createClaimQuestion(
  key: string,
  input: { query: string; situationLineId?: number },
  userId: number | null,
) {
  const claim = await resolveClaim(key);
  const subject = questionSubjectFor(claim);
  if (!subject) throw new ClaimWorkspaceError("This claim has no invoice or situation to ask about yet.", 409);
  const blocked = questionsBlockedReason(claim);
  if (blocked) throw new ClaimWorkspaceError(blocked, 409);
  if (input.situationLineId != null) {
    if (!claim.situation) throw new ClaimWorkspaceError("Line questions are for situations.", 400);
    const line = claim.situationLines.find((l) => l.id === input.situationLineId);
    if (!line) throw new ClaimWorkspaceError("That line is not on this situation.", 400);
    const row = await storage.upsertSituationLineCheck(claim.devis.id, claim.situation.id, line.devisLineItemId, input.query, userId);
    return applyRepeatedLineQuestion(row, input.query, userId);
  }
  return storage.createDevisCheck({
    devisId: claim.devis.id,
    origin: "general",
    status: "open",
    query: input.query,
    invoiceId: subject.kind === "invoice" ? subject.id : undefined,
    situationId: subject.kind === "situation" ? subject.id : undefined,
    createdByUserId: userId ?? undefined,
  });
}

/**
 * One question thread per situation line. Asking again never drops text:
 * an unsent draft takes the new wording; a sent or closed thread gets the
 * text as a new architect message, and a closed thread reopens; the next
 * send includes it. Sent history is never rewritten.
 */
async function applyRepeatedLineQuestion(row: DevisCheck, query: string, userId: number | null): Promise<DevisCheck> {
  if (row.query === query) return row;
  if (row.status === "open") {
    return (await storage.updateDevisCheck(row.id, { query })) ?? row;
  }
  const user = userId != null ? await storage.getUser(userId) : undefined;
  await storage.createDevisCheckMessage({
    checkId: row.id,
    authorType: "architect",
    authorUserId: user?.id ?? undefined,
    authorEmail: user?.email ?? undefined,
    authorName: user ? `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || user.email : undefined,
    body: query,
    channel: "portal",
  });
  // Same as an architect reply on a devis question: the ball goes back to
  // the contractor, and the new message makes the next send a fresh round.
  return (await storage.updateDevisCheck(row.id, { status: "awaiting_contractor", resolvedAt: null, resolvedByUserId: null })) ?? row;
}

/** Everything the send step needs: the devis, the subject label and the unresolved questions. */
export async function claimQuestionBundle(key: string) {
  const claim = await resolveClaim(key);
  const subject = questionSubjectFor(claim);
  if (!subject) throw new ClaimWorkspaceError("This claim has no invoice or situation to ask about yet.", 409);
  const blocked = questionsBlockedReason(claim);
  if (blocked) throw new ClaimWorkspaceError(blocked, 409);
  return { devisId: claim.devis.id, subject, checks: await listQuestions(claim) };
}
