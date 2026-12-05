/**
 * Payment claims: one read-only view of every open request for money
 * (deposit, invoice, situation, final, supplier), whatever paper it arrived
 * on. See docs/payment-workflow-audit.md §4. The projection lives in
 * server/services/payment-claims.service.ts; this file holds the wire types
 * shared with the client.
 */

export const PAYMENT_CLAIM_TYPES = ["deposit", "progress", "final", "supplier"] as const;
export type PaymentClaimType = typeof PAYMENT_CLAIM_TYPES[number];

/** Visible claim life cycle. Certified claims are never listed. */
export const PAYMENT_CLAIM_STATUSES = ["to_check", "checked", "certified"] as const;
export type PaymentClaimStatus = typeof PAYMENT_CLAIM_STATUSES[number];

export type PaymentClaimSource = "invoice" | "situation" | "deposit";

/** Stable codes for what stops a claim from being certified today. */
export type PaymentClaimMissingCode =
  | "INVOICE_TO_APPROVE"
  | "INVOICE_MANUAL_REVIEW"
  | "INVOICE_REQUEST_CONFLICT"
  | "NO_CLAIM_AMOUNT"
  | "SITUATION_TO_CONFIRM"
  | "SITUATION_INVOICE_CHOICE"
  | "SUPPLIER_SITUATION_NOT_ALLOWED"
  | "SUPPLIER_ROLLOUT_BLOCKED"
  | "SUPPLIER_AMOUNTS_INVALID"
  | "DEPOSIT_AMOUNT_MISSING"
  | "DEPOSIT_INVOICE_TO_APPROVE"
  | "DEPOSIT_INVOICE_UNUSABLE"
  | "DEPOSIT_NOT_SET_UP";

export interface PaymentClaimMissing {
  code: PaymentClaimMissingCode;
  message: string;
}

export interface PaymentClaim {
  /** Unique per underlying record, e.g. "invoice:12", "situation:3", "deposit:45". */
  key: string;
  source: PaymentClaimSource;
  sourceId: number;
  type: PaymentClaimType;
  status: PaymentClaimStatus;
  projectId: number;
  projectName: string;
  projectCode: string;
  contractorId: number;
  contractorName: string;
  devisId: number;
  devisLabel: string;
  documentLabel: string;
  dateIssued: string | null;
  /** Amount claimed this period (situation period figure when known). */
  amountHt: string | null;
  amountTtc: string | null;
  missing: PaymentClaimMissing[];
  /** Existing screen where this claim is handled today. */
  href: string;
}

export interface PaymentClaimGroup {
  key: string;
  projectId: number;
  projectName: string;
  projectCode: string;
  contractorId: number;
  contractorName: string;
  claims: PaymentClaim[];
  /**
   * Checked, unblocked non-deposit claims that will share one certificate by
   * default. "Checked" means the documents are approved; supplier bank
   * details are still verified against ArchiDoc when the certificate is made.
   */
  certifiableTogether: string[];
  /** Plain-language notes, e.g. why checked claims cannot share one certificate. */
  notes: string[];
}

export interface PaymentClaimsResponse {
  groups: PaymentClaimGroup[];
  totals: { toCheck: number; checked: number };
}
