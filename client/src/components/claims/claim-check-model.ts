/**
 * Pure rules for the claim workspace check step, kept apart from the UI so
 * they can be unit tested: which situation lines are pre-ticked, what still
 * blocks "Claim checked", and which step the workspace opens on.
 */
import type { ClaimWorkspaceResponse } from "@shared/claim-workspace";
import type { SituationReviewLine } from "@/components/devis/SituationsSection";

const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** A still-open line whose claimed % the architect would approve unchanged. */
export function isMatchingLine(line: SituationReviewLine): boolean {
  if ((line.checkStatus || "unchecked") !== "unchecked") return false;
  if (line.flags.length > 0 || line.claimedPercent == null) return false;
  if (!same(line.claimedPercent, line.approvedPercent)) return false;
  if (line.documentAmount != null && !same(line.documentAmount, parseFloat(line.cumulativeAmount))) return false;
  return true;
}

export function initialPreTicked(lines: SituationReviewLine[]): Set<number> {
  return new Set(lines.filter(isMatchingLine).map((l) => l.id));
}

export type ClaimStep = "check" | "certificate" | "send";

export function workspaceStep(ws: ClaimWorkspaceResponse): ClaimStep {
  if (ws.certificat) return "send";
  if (ws.claim?.status === "checked" && !ws.depositCheckPending) return "certificate";
  return "check";
}

export interface CheckIssue {
  id: string;
  message: string;
  /** CSS selector of the field or line that fixes it. */
  target?: string;
  /** Blocks "Claim checked" (otherwise informational). */
  blocking: boolean;
}

export function checkIssues(input: {
  ws: ClaimWorkspaceResponse;
  lines: SituationReviewLine[];
  preTicked: Set<number>;
  invoiceFieldsValid: boolean;
  manualReviewConfirmed: boolean;
  invoiceChoiceMade: boolean;
  /**
   * Request conflict for the figures currently on screen (corrections
   * included); null when they are fine. Undefined falls back to the saved
   * projection. The server re-checks either way.
   */
  localRequestConflict?: string | null;
}): CheckIssue[] {
  const { ws, lines, preTicked } = input;
  const issues: CheckIssue[] = [];
  if (ws.project.archived) issues.push({ id: "archived", message: "This project is archived. Restore it before checking claims.", blocking: true });

  const situationDraft = ws.situation?.status === "draft";
  if (situationDraft) {
    for (const line of lines) {
      if ((line.checkStatus || "unchecked") === "unchecked" && !preTicked.has(line.id)) {
        issues.push({
          id: `line-${line.id}`,
          message: `Line ${line.lineNumber}: approve, question or reject it.`,
          target: `[data-testid="row-situation-line-${line.id}"]`,
          blocking: true,
        });
      }
    }
  }
  const invoiceDraft = ws.invoice?.status === "draft";
  if (invoiceDraft && !input.invoiceFieldsValid) {
    issues.push({ id: "invoice-amounts", message: "Enter valid HT and TTC amounts for this invoice.", target: '[data-testid="input-claim-invoice-ht"]', blocking: true });
  }
  if (invoiceDraft && ws.invoice?.manualIntakeReviewRequired && !input.manualReviewConfirmed) {
    issues.push({ id: "manual-review", message: "Confirm you reviewed this manually submitted PDF.", target: '[data-testid="checkbox-claim-manual-review"]', blocking: true });
  }
  (ws.invoice?.validationWarnings ?? []).forEach((w, i) => {
    issues.push({ id: `warning-${i}`, message: w.message, target: `[data-testid="input-claim-invoice-${w.field === "amountTtc" ? "ttc" : "ht"}"]`, blocking: false });
  });
  const needsChoice = ws.situation != null && ws.situation.invoiceId == null && ws.invoice == null;
  if (needsChoice && !input.invoiceChoiceMade) {
    issues.push({ id: "invoice-choice", message: "Choose whether the situation is the invoice, or link the separate invoice.", target: '[data-testid="group-claim-invoice-choice"]', blocking: true });
  }
  const conflict = input.localRequestConflict !== undefined && ws.invoice?.status === "draft"
    ? input.localRequestConflict
    : ws.claim?.missing.some((m) => m.code === "INVOICE_REQUEST_CONFLICT")
      ? "This invoice asks for more than the quotation allows. Correct the figures against the PDF."
      : null;
  if (conflict) {
    issues.push({ id: "request-conflict", message: conflict, target: '[data-testid="input-claim-invoice-ht"]', blocking: true });
  }
  if (ws.claim?.missing.some((m) => m.code === "DEPOSIT_NOT_SET_UP" || m.code === "DEPOSIT_AMOUNT_MISSING")) {
    issues.push({ id: "deposit-setup", message: "Set up the deposit amount on the Devis.", blocking: true });
  }
  if (ws.openQuestions > 0) {
    issues.push({ id: "questions", message: `${ws.openQuestions} contractor question(s) not resolved.`, target: '[data-testid="claim-questions"]', blocking: false });
  }
  return issues;
}

/** Every claim type (deposit, progress, final, supplier) opens the workspace. */
export function claimLink(claim: { key: string }): string {
  return `/claims/${claim.key}`;
}

/**
 * Workspace key for a certificate row on the history page: its deposit Devis,
 * else its first invoice source. Null for manual certificates with no source.
 */
export function certificatWorkspaceKey(
  cert: { id: number; acompteDevisId: number | null },
  links: ReadonlyArray<{ certificatId: number; invoiceId: number | null }>,
): string | null {
  if (cert.acompteDevisId != null) return `deposit:${cert.acompteDevisId}`;
  const invoiceIds = links
    .filter((l) => l.certificatId === cert.id && l.invoiceId != null)
    .map((l) => l.invoiceId as number)
    .sort((a, b) => a - b);
  return invoiceIds.length ? `invoice:${invoiceIds[0]}` : null;
}
