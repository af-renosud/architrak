/** Read model for the quotation's "Invoices, situations & avenants" section. */
export type MoneyCoverageLink = {
  certificatId: number;
  certificateRef: string | null;
  /** Sealed, or ready/sent/paid: legally issued and therefore payable. */
  issued: boolean;
};

export type DevisMoneyCoverage = {
  invoices: Array<MoneyCoverageLink & { invoiceId: number }>;
  situations: Array<MoneyCoverageLink & { situationId: number }>;
  /** The deposit's own certificate (deposit certified without an invoice). */
  depositCertificats: MoneyCoverageLink[];
  /** Later certificates that subtracted the deposit, via the invoice they certified. */
  depositDeductions: Array<MoneyCoverageLink & { invoiceId: number; appliedTtc: string }>;
};
