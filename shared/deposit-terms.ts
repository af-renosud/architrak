/**
 * Deposit (acompte) terms read from the quotation PDF but never set up on the
 * quotation itself. The guided certificate creation and the deposit gate only
 * look at the quotation's own deposit fields, so a gap here silently removes
 * the deposit step. Callers surface it as a warning; nothing is applied
 * automatically.
 */

export interface UnappliedExtractedDeposit {
  percent: number | null;
  amountHt: number | null;
  wording: string | null;
}

interface DevisDepositFields {
  acompteRequired: boolean | null;
  status: string;
  amountHt: string | null;
  aiExtractedData: unknown;
}

function positiveNumber(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

export function unappliedExtractedDeposit(devis: DevisDepositFields): UnappliedExtractedDeposit | null {
  if (devis.acompteRequired === true || devis.status === "void") return null;
  const data = devis.aiExtractedData;
  if (!data || typeof data !== "object") return null;
  const extracted = data as Record<string, unknown>;
  if (extracted.acompteRequired !== true) return null;
  const rawPercent = positiveNumber(extracted.acomptePercent);
  const percent = rawPercent != null && rawPercent <= 100 ? rawPercent : null;
  let amountHt = positiveNumber(extracted.acompteAmountHt);
  const devisHt = positiveNumber(devis.amountHt);
  if (amountHt == null && percent != null && devisHt != null) {
    amountHt = Math.round(devisHt * percent) / 100;
  }
  const wording = typeof extracted.acompteTrigger === "string" && extracted.acompteTrigger.trim()
    ? extracted.acompteTrigger.trim().split("\n")[0].slice(0, 200)
    : null;
  return { percent, amountHt, wording };
}
