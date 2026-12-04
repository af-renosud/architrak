export type CertificatRetentionSource =
  | "default"
  | "marche"
  | "override"
  | "bank_guarantee";

export interface CertificatDeductionExplanation {
  /** Gross cumulative works after applying the PV/MV adjustment. */
  grossCumulativeHt: string;
  pvMvAdjustment: string;
  previousPayments: string;
  retention: {
    /** The rule which determined the cumulative retention amount. */
    source: CertificatRetentionSource;
    /** Configured/default rate, even when an override/guarantee bypasses it. */
    ratePercent: string;
    rateSource: "default" | "marche";
    /** HT amount to which the configured/default rate applies. */
    baseHt: string;
  };
  /** How the deposit recovery on this certificat was computed. */
  acompteRecovery?: {
    /** Rule actually applied (progress rules fall back to asap without a contract total). */
    rule: "asap" | "percent" | "progress_threshold" | "progress";
    ruleSource: "marche" | "default";
    /** Deposit paid to the contractor (HT) that is being recovered. */
    paidAcompteHt: string;
    contractTotalHt: string | null;
    contractTotalSource: "marche" | "signed_quotations" | null;
    /** Progress % (2 decimals) applied for the 'progress' rule. */
    progressPercent: string | null;
  };
}