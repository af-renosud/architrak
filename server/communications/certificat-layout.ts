/**
 * Approved three-page certificat layout (contractor works track).
 *
 *   Page 1     — self-contained payment instruction (this certificat only)
 *   Appendix A — contractor record: signed Devis, certificates issued,
 *                invoice records, pending (unsigned) Devis kept apart
 *   Appendix B — whole project: signed commitments, excluded unsigned
 *                quotations, historical works completed outside ArchiTrak
 *
 * Pure HTML builders, rendered by Prince (DocRaptor): flexbox and tables
 * only — Prince ignores `display: grid`.
 *
 * Invariants kept from the previous layout:
 *  - unsigned values never enter a signed/contract total;
 *  - certificates are authorisations, not payments or receipts;
 *  - invoice records are not certificates;
 *  - historical works never affect the amount payable.
 */
import { formatCurrencyNoSymbol } from "@shared/financial-utils";
import type { ExternalCostOverview } from "@shared/external-works";
import type { ExcludedCommitmentRow } from "../services/commitment-reporting";

export type CommitmentState = "signed" | "unsigned" | "inactive";

export interface PaymentScopeItem {
  devisCode: string;
  title: string;
  translation: string | null;
  lotLabel: string | null;
  amountHt: number;
  amountTtc: number;
  commitment: CommitmentState;
  invoiceNumbers: string[];
}

export interface RetentionView {
  /** acompte: never withheld. bank_guarantee: no cash retention.
   * marche: rate recorded on the contractor's marché. no_marche: no marché
   * on record — any amount comes from the calculation default or an
   * architect override, so no rate is claimed as agreed. */
  mode: "acompte" | "bank_guarantee" | "marche" | "no_marche";
  ratePercent: number | null;
  /** Holdback added by this certificat; null when no prior basis can be read. */
  thisCertificat: number | null;
  cumulative: number;
  explainText: string;
}

export interface PaymentPageModel {
  certificateRef: string;
  dateIssued: string;
  projectName: string;
  projectCode: string;
  clientName: string;
  clientAddress: string | null;
  contractorName: string;
  contractorAddress: string | null;
  contractorSiret: string | null;
  banking: { holder: string; bankName: string | null; iban: string; bic: string | null };
  companyLogo: string | null;
  architectsLogo: string | null;
  isAcompte: boolean;
  isSolde: boolean;
  retenueReleased: boolean;
  retenueReleaseAmount: number;
  retenueReleaseDate: string | null;
  retenueReleaseReason: string | null;
  netHt: number;
  tvaAmount: number;
  netTtc: number;
  /** Pre-escaped HTML label, e.g. "10&nbsp;%". */
  tvaRateLabel: string;
  tvaAutoliquidation: boolean;
  amountInWords: string;
  transferRef: string | null;
  scope: PaymentScopeItem[];
  /** Acompte only: the devis percentage, printed only when it reproduces netHt. */
  acompte: { percent: number | null; devisHt: number } | null;
  waterfall: {
    grossCumulativeHt: number;
    cumulativeProrata: number;
    periodAcompteRecoupment: number;
    cumulativeAcompteRecoupment: number;
    previousPaymentsHt: number;
  };
  /** Progress certificats that recover an opening deposit; null otherwise. */
  depositRecovery: DepositRecoveryView | null;
  retention: RetentionView;
}

/** Figures are null when they do not reconcile with the deposit paid. */
export interface DepositRecoveryView {
  figures: {
    paidHt: number;
    recoveredBeforeHt: number;
    thisCertificatHt: number;
    remainingHt: number;
  } | null;
}

/** Client-facing explanation of progressive deposit (acompte) recovery. */
export function renderDepositRecoveryNotice(d: DepositRecoveryView | null): string {
  if (!d) return "";
  const f = d.figures;
  const figures = f
    ? `<br/><strong>Your deposit to date (amounts HT):</strong> deposit paid ${money(f.paidHt)} \u00B7 recovered on earlier certificats ${money(f.recoveredBeforeHt)} \u00B7 recovered on this certificat ${money(f.thisCertificatHt)} \u00B7 still to be recovered ${money(f.remainingHt)}.`
    : "";
  return `<div class="deposit-notice" data-testid="notice-deposit-recovery"><p class="notice"><strong>About your opening deposit (Acompte).</strong> The deposit paid at the start of the works has not been lost or overlooked. Under standard French building practice, it is an advance on the contract price that is recovered progressively: each Certificat de Paiement deducts a share of the deposit from the value of the works completed in that period, until the deposit has been recovered in full. The \u201CRemboursement d'Acompte\u201D line therefore shows only the part recovered on this certificat, not the full amount paid. The whole deposit is accounted for across the certificats for this Devis, and the total cost of the project is unchanged.${figures}</p></div>`;
}

export interface ContractorRecordModel {
  certificateRef: string;
  contractorName: string;
  paymentSummary: string;
  signed: Array<{
    devisCode: string;
    lotLabel: string | null;
    description: string;
    avenants: Array<{ number: string; type: string; description: string; amountHt: number }>;
    adjustedHt: number;
    adjustedTtc: number;
    isSubject: boolean;
  }>;
  signedTotalHt: number;
  signedTotalTtc: number;
  previousCertificats: Array<{ certificateRef: string; dateIssued: string; amountHt: number; amountTtc: number }>;
  current: { certificateRef: string; dateIssued: string; label: string; amountHt: number; amountTtc: number };
  authorisedHt: number;
  authorisedTtc: number;
  remainingHt: number;
  invoiceRecords: Array<{
    devisCode: string;
    isSubject: boolean;
    preInvoiceAcompte: boolean;
    invoices: Array<{ invoiceNumber: string; dateIssued: string | null; amountTtc: number; inThisCertificat: boolean }>;
  }>;
  pending: Array<{ devisCode: string; lotLabel: string | null; description: string; amountHt: number; amountTtc: number; invoicedTtc: number }>;
}

/** Whole-project signed contract values and issued contractor authorisations.
 * Row `description` holds the contractor name. */
export interface ProjectSummarySection {
  externalOverview?: ExternalCostOverview | null;
  excludedRows?: ExcludedCommitmentRow[];
  rows: Array<{ devisCode: string; description: string; adjustedHt: number; certifiedHt: number; resteARealiser: number }>;
  totalContractedHt: number;
  totalContractedTtc: number;
  totalCertifiedHt: number;
  totalCertifiedTtc: number;
  totalResteARealiser: number;
  totalResteARealiserTtc: number;
}

export interface AppendixContext {
  certificateRef: string;
  contractorName: string;
  paymentSummary: string;
  projectLabel: string;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function escapeCssString(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ");
}

const money = (v: number) => formatCurrencyNoSymbol(v);
const pct = (v: number) => `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(v)}&nbsp;%`;
const formatIban = (iban: string) => iban.replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();

function letterhead(m: { certificateRef: string; dateIssued: string; projectCode: string; companyLogo: string | null }, appendix?: string): string {
  const brand = m.companyLogo
    ? `<img class="brand-logo" src="${m.companyLogo}" alt="Architects-France" />`
    : `<div class="brand">ARCHITECTS\u2013FRANCE</div>`;
  return `<div class="letterhead">
    <div class="lh-left">${brand}<div class="brand-sub">SAS ARCHITECTS-FRANCE \u00B7 Architecture &amp; project management</div></div>
    <div class="doc-meta">
      <div class="doc-meta-title"><span class="cert-word">CERTIFICATE</span><span class="certificate-no">${escapeHtml(m.certificateRef)}</span>${appendix ? `<span class="appendix-tag">/ ${escapeHtml(appendix)}</span>` : ""}</div>
      <div>${escapeHtml(m.dateIssued)} \u00B7 ${escapeHtml(m.projectCode)}</div>
    </div>
  </div>`;
}

function heading(num: string, title: string): string {
  return `<div class="section-head"><span class="section-number">${escapeHtml(num)}</span><span class="section-title">${title}</span></div>`;
}

function scopeCodes(m: PaymentPageModel): string {
  return m.scope.map((s) => s.devisCode).join(" + ") || "\u2014";
}

export function paymentSummaryText(m: PaymentPageModel): string {
  return `${money(m.netTtc)} TTC to ${m.contractorName}, for ${scopeCodes(m)} only`;
}

function retentionRateLine(r: RetentionView): string {
  switch (r.mode) {
    case "acompte": return "Not withheld on an Acompte";
    case "bank_guarantee": return "Bank guarantee in place \u2014 no cash retention";
    case "marche": return r.ratePercent != null ? `Rate recorded on the marché: ${pct(r.ratePercent)}` : "Rate recorded on the marché";
    case "no_marche": return "No marché on record \u2014 no agreed rate is stated";
  }
}

function renderCalc(m: PaymentPageModel): string {
  const tvaRow = `<tr><td>TVA \u00B7 ${m.tvaRateLabel}</td><td class="num">${money(m.tvaAmount)}</td></tr>`;
  const totalRow = `<tr class="total"><td>Amount to pay TTC</td><td class="num">${money(m.netTtc)}</td></tr>`;
  const autoliq = m.tvaAutoliquidation ? `<p class="retention-explainer"><strong>Autoliquidation</strong> \u2014 TVA due par le preneur (art. 283 CGI).</p>` : "";

  if (m.isAcompte) {
    const a = m.acompte;
    const pctLabel = a?.percent != null ? `${pct(a.percent)} ` : "";
    const explanation = a?.percent != null
      ? `${pct(a.percent)} \u00D7 ${money(a.devisHt)} HT = ${money(m.netHt)} HT.`
      : `Acompte agreed on the signed Devis: ${money(m.netHt)} HT.`;
    return `<table class="calc" aria-label="Deposit calculation"><tr>
      <td class="calc-left">
        <div class="eyebrow">How the amount is calculated</div>
        <p class="small muted calc-text">${explanation}</p>
        <p class="retention-explainer"><strong>Retenue de Garantie: ${money(0)}.</strong> No retention is withheld on an opening Acompte.</p>${autoliq}
      </td>
      <td class="calc-right"><table class="calc-table"><tbody>
        <tr><td>Acompte \u00B7 ${pctLabel}HT</td><td class="num">${money(m.netHt)}</td></tr>
        ${tvaRow}
        <tr class="retention-zero"><td>Retenue de Garantie \u00B7 not withheld on an Acompte</td><td class="num">${money(0)}</td></tr>
        ${totalRow}
      </tbody></table></td>
    </tr></table>`;
  }

  const w = m.waterfall;
  const r = m.retention;
  const releaseRow = m.isSolde && m.retenueReleased
    ? `<tr><td>Libération Retenue de Garantie (solde)</td><td class="num pos">+ ${money(m.retenueReleaseAmount)}</td></tr>` : "";
  const recoupRow = w.periodAcompteRecoupment > 0 || w.cumulativeAcompteRecoupment > 0
    ? `<tr><td>Remboursement d'Acompte \u00B7 this certificat</td><td class="num neg">\u2212 ${money(w.periodAcompteRecoupment)}</td></tr>` : "";
  const retentionFacts = [
    `<div class="ret-line"><span>Rate</span><strong>${retentionRateLine(r)}</strong></div>`,
    `<div class="ret-line"><span>Held on this certificat</span><strong>${r.thisCertificat != null ? money(r.thisCertificat) : "\u2014"}</strong></div>`,
    `<div class="ret-line"><span>Retained to date (cumulative)</span><strong>${money(r.cumulative)}</strong></div>`,
  ].join("");
  const soldeNote = m.isSolde && !m.retenueReleased && r.cumulative > 0
    ? `<p class="retention-explainer"><strong>Certificat de SOLDE</strong> \u2014 Retenue de Garantie de ${money(r.cumulative)} conservée, to be released after parfait achèvement.</p>`
    : m.isSolde && m.retenueReleased
      ? `<p class="retention-explainer"><strong>Certificat de SOLDE</strong> \u2014 Retenue de Garantie released${m.retenueReleaseDate ? ` on ${escapeHtml(m.retenueReleaseDate)}` : ""}${m.retenueReleaseReason ? ` \u2014 ${escapeHtml(m.retenueReleaseReason)}` : ""}.</p>`
      : "";
  const prorataNote = w.cumulativeProrata > 0
    ? `<p class="retention-explainer"><strong>Compte Prorata:</strong> ${money(w.cumulativeProrata)} cumulative levy, paid to the site Compte Prorata manager.</p>` : "";
  return `<table class="calc" aria-label="Payment calculation"><tr>
    <td class="calc-left">
      <div class="eyebrow">How the amount is calculated</div>
      <p class="small muted calc-text">Works certified to date, less the cumulative Retenue de Garantie and Compte Prorata, less everything certified before this certificat.</p>
      <div class="retention-box"><div class="eyebrow">Retenue de Garantie</div>${retentionFacts}</div>
      ${soldeNote}${prorataNote}${autoliq}
    </td>
    <td class="calc-right"><table class="calc-table"><tbody>
      <tr><td>Works certified to date HT (incl. PV/MV)</td><td class="num">${money(w.grossCumulativeHt)}</td></tr>
      <tr><td>Retenue de Garantie \u00B7 retained to date</td><td class="num neg">\u2212 ${money(r.cumulative)}</td></tr>
      <tr><td>Compte Prorata \u00B7 cumulative</td><td class="num neg">\u2212 ${money(w.cumulativeProrata)}</td></tr>
      ${recoupRow}
      <tr><td>Certified before this certificat HT</td><td class="num neg">\u2212 ${money(w.previousPaymentsHt)}</td></tr>
      ${releaseRow}
      <tr class="subtotal"><td>Net HT \u00B7 this certificat</td><td class="num">${money(m.netHt)}</td></tr>
      ${tvaRow}
      ${totalRow}
    </tbody></table></td>
  </tr></table>`;
}

function renderScope(m: PaymentPageModel): string {
  if (m.scope.length === 0) {
    return `<div class="scope"><div class="eyebrow">Scope of this certificate</div><p class="small muted">No Devis linked.</p></div>`;
  }
  const items = m.scope.map((s) => {
    const badge = s.commitment === "signed"
      ? `<span class="badge">Signed Devis</span>`
      : `<span class="badge pending">${s.commitment === "unsigned" ? "Not signed" : "Inactive"}</span>`;
    const invoiceLine = m.isAcompte
      ? ""
      : `<div class="small muted">Invoice${s.invoiceNumbers.length === 1 ? "" : "s"} certified: ${s.invoiceNumbers.length ? s.invoiceNumbers.map((n) => escapeHtml(n)).join(", ") : "\u2014"}</div>`;
    return `<div class="scope-item">
      <div class="scope-top"><span class="scope-code">${escapeHtml(s.devisCode)}</span>${badge}</div>
      <div class="scope-title">${escapeHtml(s.title)}</div>
      ${s.translation ? `<div class="small">${escapeHtml(s.translation)}</div>` : ""}
      <div class="small muted">${s.lotLabel ? `${escapeHtml(s.lotLabel)} \u00B7 ` : ""}Devis: ${money(s.amountHt)} HT / ${money(s.amountTtc)} TTC</div>
      ${invoiceLine}
    </div>`;
  }).join("");
  return `<div class="scope"><div class="eyebrow">Scope of this certificate</div>${items}</div>`;
}

export function renderPaymentPage(m: PaymentPageModel): string {
  const codes = scopeCodes(m);
  const single = m.scope.length === 1;
  const forWhat = m.isAcompte ? "For this Devis only" : single ? "For this Devis only" : "For these Devis only";
  const heroSub = m.isAcompte
    ? `${m.acompte?.percent != null ? `${pct(m.acompte.percent)} ` : ""}Acompte on the signed Devis`
    : m.isSolde ? "Final (solde) certificate" : "Progress payment certificate";
  const bic = m.banking.bic
    ? `<div class="banking-key-value">${escapeHtml(m.banking.bic)}</div>`
    : `<div class="banking-key-missing">Not provided by the bank</div>`;
  const contractorLines = [m.contractorAddress ? escapeHtml(m.contractorAddress) : null, m.contractorSiret ? `SIRET ${escapeHtml(m.contractorSiret)}` : null]
    .filter(Boolean).join("<br/>");
  const acompteNotice = m.isAcompte
    ? `<p class="notice"><strong>About this Acompte.</strong> This is an opening deposit on the signed Devis, before works are invoiced. No Retenue de Garantie or Compte Prorata applies. The deposit is recovered progressively from the following Certificats de Paiement for ${escapeHtml(codes)} until fully repaid; the total project cost is unchanged.</p>`
    : `<p class="notice"><strong>Retenue de Garantie (retention).</strong> ${m.retention.explainText}</p>
       <p class="notice"><strong>Compte Prorata (shared site costs).</strong> Each contractor's contribution to the shared costs of the site (water, electricity, cleaning, common facilities), paid to the site's prorata account manager.</p>`;

  return `<div class="page page-payment">
    ${letterhead(m)}
    <div class="eyebrow">Payment instruction \u00B7 ${m.isAcompte ? "Opening deposit" : "Works certified"}</div>
    <div class="page-title">Certificat de Paiement${m.isAcompte ? " \u2014 Acompte" : ""}</div>
    <div class="subtitle">SAS ARCHITECTS-FRANCE instructs the client to make the payment below.</div>

    <table class="client-strip"><tr>
      <td><div class="eyebrow">Issued to</div><strong>${escapeHtml(m.clientName)}</strong>${m.clientAddress ? `<div class="small muted">${escapeHtml(m.clientAddress)}</div>` : ""}</td>
      <td><div class="eyebrow">Project</div><strong>${escapeHtml(m.projectName)}</strong><div class="small muted">ArchiDoc reference: ${escapeHtml(m.projectCode)}</div></td>
    </tr></table>

    <table class="payment-hero"><tr>
      <td class="hero-left"><div class="eyebrow">Pay ${escapeHtml(m.contractorName)} \u00B7 ${forWhat}</div><div class="hero-code">${escapeHtml(codes)}</div><div class="hero-sub">${heroSub}</div></td>
      <td class="hero-right"><div class="amount">${money(m.netTtc)}</div><div class="small">TTC \u00B7 Amount to pay</div></td>
    </tr></table>
    <div class="payment-amount-words">${escapeHtml(m.amountInWords)}</div>

    ${renderScope(m)}
    ${renderCalc(m)}

    <div class="pay-section">
      ${heading("01", "Make your payment")}
      <div class="banking-card">
        <table class="bank-top"><tr>
          <td><div class="eyebrow">Beneficiary</div><strong>${escapeHtml(m.banking.holder)}</strong>${contractorLines ? `<div class="small muted">${contractorLines}</div>` : ""}</td>
          <td class="bank-name small muted">${m.banking.bankName ? `${escapeHtml(m.banking.bankName)}<br/>` : ""}Bank transfer</td>
        </tr></table>
        <table class="banking-keys"><tr>
          <td class="banking-key banking-key-iban"><div class="eyebrow">IBAN</div><div class="banking-key-value">${escapeHtml(formatIban(m.banking.iban))}</div></td>
          <td class="banking-key banking-key-bic"><div class="eyebrow">BIC</div>${bic}</td>
        </tr></table>
        ${m.transferRef ? `<div class="transfer-ref-box"><div class="eyebrow">Use this exact payment reference</div><div class="transfer-ref-value">${escapeHtml(m.transferRef)}</div></div>` : ""}
      </div>
      <div class="explain-section">
        <p class="notice"><strong>Payment attention.</strong> Pay the exact amount of ${money(m.netTtc)}. If paying from more than one account, the transfers must total this amount. All bank and transfer fees remain yours; no fees may be deducted from the recipient's payment.</p>
        ${acompteNotice}
      </div>
    </div>
    ${m.isAcompte ? "" : renderDepositRecoveryNotice(m.depositRecovery)}
    <div class="doc-footer">
      ${m.architectsLogo ? `<img src="${m.architectsLogo}" alt="Order of Architects" />` : ""}
      <div><strong>Issued by SAS ARCHITECTS-FRANCE</strong> \u00B7 2 Route d'Aigues-Vives, 34480 Cabrerolles<br/>SIRET 953 443 918 00016 \u00B7 Order of Architects Occitanie S24348</div>
    </div>
  </div>`;
}

export function renderAppendixA(r: ContractorRecordModel, lh: { certificateRef: string; dateIssued: string; projectCode: string; companyLogo: string | null }): string {
  const ref = escapeHtml(r.certificateRef);
  const signedRows = r.signed.map((s) => {
    const avenantLines = s.avenants.map((a) =>
      `<br/>${escapeHtml(a.number)} \u00B7 ${a.type === "pv" ? "PV +" : "MV \u2212"}${money(a.amountHt)} HT \u00B7 ${escapeHtml(a.description)}`).join("");
    return `<tr${s.isSubject ? ' class="highlight"' : ""}>
      <td><strong>${escapeHtml(s.devisCode)} \u00B7 ${s.isSubject ? `Subject of ${ref}` : "Other signed Devis"}</strong><span class="detail">${s.lotLabel ? `${escapeHtml(s.lotLabel)}<br/>` : ""}${escapeHtml(s.description)}${avenantLines}</span></td>
      <td class="num">${money(s.adjustedHt)}</td><td class="num">${money(s.adjustedTtc)}</td>
    </tr>`;
  }).join("") || `<tr><td colspan="3" class="muted">No signed Devis recorded for ${escapeHtml(r.contractorName)}.</td></tr>`;

  const prevRows = r.previousCertificats.length
    ? r.previousCertificats.map((c) => `<tr><td>${escapeHtml(c.certificateRef)} \u00B7 ${escapeHtml(c.dateIssued)}</td><td class="num">${money(c.amountHt)}</td><td class="num">${money(c.amountTtc)}</td></tr>`).join("")
    : `<tr><td><span class="muted">Before ${ref} \u00B7 No earlier certificates</span></td><td class="num">${money(0)}</td><td class="num">${money(0)}</td></tr>`;

  const invoiceRows = r.invoiceRecords.map((d) => {
    if (d.preInvoiceAcompte && d.invoices.length === 0) {
      return `<tr><td><strong>${escapeHtml(d.devisCode)}</strong></td><td>No invoice referenced in ${ref}<span class="detail">This certificate is a pre-invoice Acompte.</span></td><td class="num">\u2014</td></tr>`;
    }
    if (d.invoices.length === 0) {
      return `<tr><td><strong>${escapeHtml(d.devisCode)}</strong></td><td>No invoices recorded</td><td class="num">${money(0)}</td></tr>`;
    }
    const total = d.invoices.reduce((n, i) => n + i.amountTtc, 0);
    const list = d.invoices.map((i) =>
      `${escapeHtml(i.invoiceNumber)}${i.dateIssued ? ` \u00B7 ${escapeHtml(i.dateIssued)}` : ""} \u00B7 ${money(i.amountTtc)}${i.inThisCertificat ? ` \u00B7 <strong>certified by ${ref}</strong>` : ""}`).join("<br/>");
    return `<tr><td><strong>${escapeHtml(d.devisCode)}</strong></td><td>${d.invoices.length} invoice${d.invoices.length === 1 ? "" : "s"}<span class="detail">${list}</span></td><td class="num">${money(total)}</td></tr>`;
  }).join("") || `<tr><td colspan="3" class="muted">No signed Devis.</td></tr>`;

  const pending = r.pending.length
    ? `<div class="pending-box">
        <table class="pending-top"><tr><td><strong>A4 \u00B7 Pending Devis \u2014 outside the signed contract</strong></td><td class="pending-badge"><span class="badge pending">Not signed</span></td></tr></table>
        ${r.pending.map((p) => `<div class="pending-item"><strong>${escapeHtml(p.devisCode)}</strong><div class="small muted">${p.lotLabel ? `${escapeHtml(p.lotLabel)} \u00B7 ` : ""}${escapeHtml(p.description)}</div>
          <table class="inline-values"><tr><td>${money(p.amountHt)} HT / ${money(p.amountTtc)} TTC</td><td class="num">Invoiced: ${money(p.invoicedTtc)} TTC</td></tr></table></div>`).join("")}
        <p class="footnote">Pending quotations are not contracted liabilities. Excluded from every signed contract and project commitment total; no payment is requested for ${r.pending.length === 1 ? "this Devis" : "these Devis"}.</p>
      </div>`
    : "";

  return `<div class="page page-appendix-a">
    ${letterhead(lh, "APPENDIX A")}
    <div class="eyebrow">Supporting context \u00B7 ${escapeHtml(r.contractorName)}</div>
    <div class="page-title">Contractor record</div>
    <div class="subtitle">Signed commitments, certificates and invoice records</div>
    <div class="appendix-intro"><strong>For information only \u2014 no additional payment is requested here.</strong><br/>${ref} authorises only ${escapeHtml(r.paymentSummary)} on page 1.</div>

    <div class="appendix-section">
      ${heading("A1", "Signed Devis \u2014 contracted works only")}
      <table class="data-table"><thead><tr><th style="width:62%;">Devis / scope \u00B7 Status: signed</th><th class="num">Value HT</th><th class="num">Value TTC</th></tr></thead><tbody>
        ${signedRows}
        <tr class="sum"><td>Total signed contract with ${escapeHtml(r.contractorName)}</td><td class="num">${money(r.signedTotalHt)}</td><td class="num">${money(r.signedTotalTtc)}</td></tr>
      </tbody></table>
      ${r.signed.some((s) => s.avenants.length) ? `<p class="footnote">Values include approved Avenants: PV (plus-value) adds agreed works, MV (moins-value) deducts omitted works.</p>` : ""}
    </div>

    <div class="appendix-section">
      ${heading("A2", "Certificates issued \u2014 authorisations, not payments")}
      <table class="data-table"><thead><tr><th>Certificate / date</th><th class="num">Amount HT</th><th class="num">Amount TTC</th></tr></thead><tbody>
        ${prevRows}
        <tr class="highlight"><td><strong>${escapeHtml(r.current.certificateRef)} \u00B7 ${escapeHtml(r.current.dateIssued)}</strong><span class="detail">${escapeHtml(r.current.label)}</span></td><td class="num"><strong>${money(r.current.amountHt)}</strong></td><td class="num"><strong>${money(r.current.amountTtc)}</strong></td></tr>
        <tr class="sum"><td>Total authorisations issued to date</td><td class="num">${money(r.authorisedHt)}</td><td class="num">${money(r.authorisedTtc)}</td></tr>
      </tbody></table>
      <table class="ledger-summary"><tr>
        <td><div class="eyebrow">Signed ${escapeHtml(r.contractorName)} contract HT</div><strong>${money(r.signedTotalHt)}</strong></td>
        <td><div class="eyebrow">Less authorisations HT</div><strong>${money(r.authorisedHt)}</strong></td>
        <td><div class="eyebrow">Remaining to certify HT</div><strong>${money(r.remainingHt)}</strong></td>
      </tr></table>
      <p class="footnote">Figures include this certificate. They are issued authorisations, not confirmation of payment or contractor receipt. Remaining value is not an unpaid balance or a measure of work completed.</p>
    </div>

    <div class="appendix-section">
      ${heading("A3", "Invoice records \u2014 signed Devis only")}
      <table class="data-table"><thead><tr><th style="width:28%;">Signed Devis</th><th>Invoice record</th><th class="num">Invoiced TTC</th></tr></thead><tbody>${invoiceRows}</tbody></table>
      <p class="footnote">Invoice records are not certificates or evidence of payment. They are not added to the authorisations above.${r.invoiceRecords.some((d) => d.preInvoiceAcompte) ? " A dash means no invoiced amount is stated for this Acompte." : ""}</p>
    </div>
    ${pending}
  </div>`;
}

function historicalWorksHtml(o: ExternalCostOverview, ref: string | null): string {
  const rows = o.entries.map((r) => `<tr>
    <td><strong>${escapeHtml(r.companyName || r.description)}</strong><span class="detail reference">${escapeHtml(r.reference)}${r.companyName ? ` \u00B7 ${escapeHtml(r.description)}` : ""}${r.lot ? ` \u00B7 Lot ${escapeHtml(r.lot)}` : ""}</span></td>
    <td class="num">${money(Number(r.amountHt))}</td><td class="num">${money(Number(r.amountTtc))}</td>
  </tr>`).join("");
  return `<div class="appendix-section">
    ${heading("B2", "Historical works \u2014 completed outside ArchiTrak")}
    <p class="footnote lead">Historical costs recorded by the architect. These amounts are not certified or confirmed paid by ArchiTrak and do not affect the amount payable${ref ? ` under ${escapeHtml(ref)}` : ""}.</p>
    <table class="data-table historical-table"><thead><tr><th style="width:58%;">Historical reference / contractor</th><th class="num">HT</th><th class="num">TTC</th></tr></thead><tbody>
      ${rows}
      <tr class="sum"><td>Total historical works</td><td class="num">${money(o.totalExternalHt)}</td><td class="num">${money(o.totalExternalTtc)}</td></tr>
    </tbody></table>
    <table class="combined"><tr>
      <td><strong>Combined project cost</strong><div class="footnote">Signed commitments + historical works<br/>Excludes pending Devis \u00B7 Not a payment request</div></td>
      <td class="num"><strong>${money(o.totalCombinedCostHt)} HT</strong><br/>${money(o.totalCombinedCostTtc)} TTC</td>
    </tr></table>
  </div>`;
}

/** Appendix B body (whole project). Exported for unit tests. */
export function renderProjectSummary(ps: ProjectSummarySection, ctx?: { certificateRef: string; contractorName: string }): string {
  const rows = ps.rows.map((r) => `<tr${ctx && r.description === ctx.contractorName ? ' class="highlight"' : ""}>
    <td><strong>${escapeHtml(r.description)}</strong><span class="detail">${escapeHtml(r.devisCode)}</span></td>
    <td class="num">${money(r.adjustedHt)}</td><td class="num">${money(r.certifiedHt)}</td><td class="num">${money(r.resteARealiser)}</td>
  </tr>`).join("") || `<tr><td colspan="4" class="muted">No signed commitments on this project.</td></tr>`;

  const excluded = (ps.excludedRows ?? []).map((d) => {
    const label = d.commitmentStatus === "unsigned" ? "not signed" : "inactive";
    const evidence = d.hasFinancialEvidence ? ` Recorded financial evidence ${money(d.certifiedHt)} HT / ${money(d.certifiedTtc)} TTC \u2014 review required.` : "";
    return `<div>${escapeHtml(d.devisCode)} (${label}), ${money(d.adjustedHt)} HT / ${money(d.adjustedTtc)} TTC.${evidence}</div>`;
  }).join("");
  const excludedHtml = excluded
    ? `<div class="footnote excluded"><strong>Excluded \u2014 not in the signed totals:</strong>${excluded}A pending quotation is not a contracted liability.</div>`
    : "";

  return `<div class="appendix-section">
      ${heading("B1", "Signed project commitments")}
      <p class="footnote lead">Signed Devis only, grouped by contractor. Each certificate is counted once; invoices are not added again. Authorisations issued are not confirmation of payment or receipt.</p>
      <table class="data-table"><thead><tr><th style="width:43%;">Contractor / Devis</th><th class="num">Signed value<br/>HT</th><th class="num">Authorisations<br/>issued HT</th><th class="num">Remaining<br/>to certify HT</th></tr></thead><tbody>
        ${rows}
        <tr class="sum"><td>Total HT</td><td class="num">${money(ps.totalContractedHt)}</td><td class="num">${money(ps.totalCertifiedHt)}</td><td class="num">${money(ps.totalResteARealiser)}</td></tr>
        <tr class="subsum"><td>Total TTC</td><td class="num">${money(ps.totalContractedTtc)}</td><td class="num">${money(ps.totalCertifiedTtc)}</td><td class="num">${money(ps.totalResteARealiserTtc)}</td></tr>
      </tbody></table>
      ${excludedHtml}
    </div>
    ${ps.externalOverview?.entries.length ? historicalWorksHtml(ps.externalOverview, ctx?.certificateRef ?? null) : ""}
    <p class="notice"><strong>How to read these figures.</strong> \u201CRemaining to certify\u201D means signed value less authorisations issued; it is not an unpaid balance, money overdue or a measure of work completed. An Acompte is part of the signed value, not an extra project cost. Only page 1 tells you what to pay now.</p>`;
}

export function renderAppendixB(ps: ProjectSummarySection, ctx: AppendixContext, lh: { certificateRef: string; dateIssued: string; projectCode: string; companyLogo: string | null }): string {
  return `<div class="page page-appendix-b">
    ${letterhead(lh, "APPENDIX B")}
    <div class="eyebrow">Supporting context \u00B7 Whole project</div>
    <div class="page-title">Project financial overview</div>
    <div class="subtitle">${escapeHtml(ctx.projectLabel)} \u00B7 Position including ${escapeHtml(ctx.certificateRef)}</div>
    <div class="appendix-intro"><strong>Context only \u2014 these totals are not amounts to pay.</strong><br/>Your payment instruction remains ${escapeHtml(ctx.paymentSummary)}.</div>
    ${renderProjectSummary(ps, ctx)}
  </div>`;
}

export function certificatCss(f: { projectLabel: string; certificateRef: string }): string {
  const font = "Inter, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
  const left = escapeCssString(f.projectLabel);
  const ref = escapeCssString(f.certificateRef);
  const margin = (label: string) => `
    margin: 7mm 9mm 12mm 9mm;
    border: 0.65pt solid #0b2545;
    padding: 4mm 5mm;
    @bottom-left { content: "${left}"; font-family: ${font}; font-size: 6.5pt; color: #617080; }
    @bottom-center { content: "${ref} \u00B7 ${escapeCssString(label)}"; font-family: ${font}; font-size: 6.5pt; color: #617080; }
    @bottom-right { content: counter(page) " / " counter(pages); font-family: ${font}; font-size: 6.5pt; color: #617080; }`;
  return `
  @page { size: A4; ${margin("Payment instruction")} }
  @page appendixA { size: A4; ${margin("Contractor context \u00B7 Not a payment request")} }
  @page appendixB { size: A4; ${margin("Project context \u00B7 Not a payment request")} }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: ${font}; font-size: 8.5pt; color: #24364b; line-height: 1.38; }
  .page-appendix-a { page: appendixA; page-break-before: always; }
  .page-appendix-b { page: appendixB; page-break-before: always; }
  table { border-collapse: collapse; width: 100%; }
  td, th { vertical-align: top; }
  .eyebrow { font-size: 6.3pt; text-transform: uppercase; letter-spacing: 0.14em; font-weight: 700; color: #617080; }
  .small { font-size: 7.4pt; }
  .muted { color: #617080; }
  .num { text-align: right; white-space: nowrap; }
  .letterhead { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 3mm; border-bottom: 1.5pt solid #0b2545; margin-bottom: 4mm; }
  .brand-logo { height: 34px; width: auto; }
  .brand { font-size: 11pt; font-weight: 800; letter-spacing: 0.1em; color: #0b2545; }
  .brand-sub { font-size: 6.5pt; color: #617080; margin-top: 1mm; }
  .doc-meta { text-align: right; font-size: 7pt; color: #617080; }
  .doc-meta-title { display: flex; justify-content: flex-end; align-items: center; margin-bottom: 1mm; }
  .cert-word { color: #0b2545; font-size: 9pt; font-weight: 700; letter-spacing: 0.06em; }
  .certificate-no { display: inline-block; background: #0b2545; color: #ffffff; font-size: 9pt; font-weight: 700; padding: 1.2mm 2.2mm; margin-left: 2mm; }
  .appendix-tag { font-size: 7pt; color: #617080; margin-left: 2mm; }
  .page-title { color: #0b2545; font-size: 19pt; font-weight: 650; line-height: 1.15; margin: 1.5mm 0 1mm; }
  .subtitle { color: #617080; font-size: 8.5pt; }
  .client-strip { margin: 4mm 0; border-top: 0.5pt solid #d9dee3; border-bottom: 0.5pt solid #d9dee3; }
  .client-strip td { width: 50%; padding: 2.5mm 0; }
  .client-strip strong { display: block; margin-top: 0.6mm; color: #0b2545; font-size: 8.5pt; }
  .payment-hero { background: #0b2545; color: #fffefa; }
  .payment-hero td { padding: 4.5mm 5mm 4mm; vertical-align: middle; }
  .payment-hero .eyebrow { color: #ddc7aa; }
  .hero-code { font-size: 15pt; font-weight: 650; margin: 1.2mm 0 0.8mm; }
  .hero-sub { font-size: 8.5pt; }
  .hero-right { text-align: right; white-space: nowrap; }
  .amount { font-size: 25pt; font-weight: 650; line-height: 1.1; white-space: nowrap; }
  .hero-right .small { color: #d9e1ea; margin-top: 1mm; }
  .payment-amount-words { padding: 1.6mm 3mm; background: #eef0f1; color: #617080; font-size: 7.4pt; text-align: right; margin-bottom: 3.5mm; text-transform: none; }
  .scope { padding-bottom: 2.5mm; }
  .scope-item { margin-top: 1.6mm; page-break-inside: avoid; }
  .scope-top { margin-bottom: 0.4mm; }
  .scope-code { color: #0b2545; font-weight: 700; font-size: 8.5pt; }
  .scope-title { color: #0b2545; font-weight: 650; font-size: 9.5pt; }
  .badge { display: inline-block; padding: 0.4mm 1.6mm; border: 0.5pt solid #acb9b6; color: #3e6055; font-size: 6pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; background: #f0f4ee; margin-left: 2mm; white-space: nowrap; }
  .badge.pending { color: #7d613c; background: #f5efe6; border-color: #cdbb9f; }
  .calc { border-top: 0.5pt solid #d9dee3; margin-bottom: 3mm; page-break-inside: avoid; }
  .calc-left { width: 46%; padding: 2.5mm 5mm 0 0; }
  .calc-right { width: 54%; padding: 2.5mm 0 0 0; }
  .calc-text { margin-top: 1.5mm; }
  .calc-table td { padding: 0.8mm 0; font-size: 8pt; }
  .calc-table td.num { padding-left: 3mm; }
  .calc-table .neg { color: #8a2f3b; }
  .calc-table .pos { color: #1b7a3d; }
  .calc-table .subtotal td { border-top: 0.5pt solid #d9dee3; font-weight: 650; padding-top: 1.2mm; }
  .calc-table .total td { border-top: 1pt solid #0b2545; font-weight: 750; padding-top: 1.4mm; color: #0b2545; font-size: 9pt; }
  .calc-table .retention-zero td { color: #617080; font-size: 7.4pt; }
  .calc-table .retention-zero td.num { color: #0b2545; font-weight: 650; }
  .retention-explainer { margin-top: 1.8mm; padding-left: 2mm; border-left: 1.2pt solid #c1a27b; font-size: 7pt; color: #617080; }
  .retention-explainer strong { color: #0b2545; }
  .retention-box { margin-top: 2mm; padding: 1.8mm 2.2mm; background: #f4f0e9; border-left: 1.2pt solid #c1a27b; }
  .ret-line { display: flex; justify-content: space-between; font-size: 7.2pt; color: #617080; margin-top: 0.8mm; }
  .ret-line strong { color: #0b2545; text-align: right; margin-left: 2mm; }
  .section-head { display: flex; align-items: baseline; border-bottom: 0.5pt solid #d9dee3; padding-bottom: 1.2mm; margin: 0 0 2mm; }
  .section-number { color: #9b7b52; font-size: 7pt; font-weight: 700; margin-right: 2.5mm; }
  .section-title { color: #0b2545; font-size: 10.5pt; font-weight: 650; }
  .pay-section { page-break-inside: avoid; }
  .banking-card { border: 0.75pt solid #c6ccd3; padding: 3mm 3.5mm; page-break-inside: avoid; }
  .bank-top strong { font-size: 9.5pt; color: #0b2545; display: block; }
  .bank-name { text-align: right; }
  .banking-keys { margin-top: 2mm; }
  .banking-key { padding-right: 4mm; }
  .banking-key-iban { width: 68%; }
  .banking-key-iban .banking-key-value { color: #B23A48; font-size: 11pt; font-weight: 700; letter-spacing: 0.03em; white-space: nowrap; }
  .banking-key-bic .banking-key-value { color: #B23A48; font-size: 11pt; font-weight: 700; letter-spacing: 0.03em; white-space: nowrap; }
  .banking-key-missing { color: #617080; font-size: 7.4pt; font-style: italic; }
  .transfer-ref-box { background: #f2eee7; padding: 2mm 2.5mm; margin-top: 2.5mm; }
  .transfer-ref-value { font-size: 9.5pt; font-weight: 700; letter-spacing: 0.03em; color: #0b2545; margin-top: 0.5mm; }
  .deposit-notice { page-break-inside: avoid; break-inside: avoid; margin-top: 3mm; }
  .deposit-notice .notice { margin-top: 0; }
  .notice { border-left: 1.8pt solid #c1a27b; padding-left: 2.5mm; font-size: 7.3pt; margin-top: 2.2mm; }
  .notice strong { color: #0b2545; }
  .doc-footer { display: flex; align-items: center; margin-top: 3mm; font-size: 7pt; color: #617080; }
  .doc-footer img { height: 22px; width: auto; margin-right: 3mm; }
  .doc-footer strong { color: #0b2545; }
  .appendix-intro { margin: 3mm 0 4mm; padding: 2.2mm 3mm; background: #f2eee7; color: #68583f; font-size: 8pt; border-left: 1.8pt solid #c1a27b; }
  .appendix-section { margin-bottom: 4mm; }
  .data-table { font-size: 7.6pt; margin-bottom: 1.5mm; }
  .data-table thead { display: table-header-group; }
  .data-table tr { page-break-inside: avoid; }
  .data-table th { text-align: left; color: #617080; font-size: 6.2pt; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; padding: 1.6mm 2mm; border-bottom: 0.75pt solid #0b2545; background: #f0f2f3; vertical-align: bottom; }
  .data-table th.num { text-align: right; }
  .data-table td { padding: 1.4mm 2mm; border-bottom: 0.5pt solid #d9dee3; }
  .data-table strong { color: #0b2545; font-weight: 650; }
  .data-table .detail { display: block; color: #617080; font-size: 6.8pt; margin-top: 0.5mm; line-height: 1.35; }
  .data-table .highlight td { background: #f4f0e9; }
  .data-table .sum td { background: #ecf0f3; color: #0b2545; font-weight: 700; border-bottom: 0; }
  .data-table .subsum td { background: #f3f5f5; border-bottom: 0; }
  .historical-table .reference { word-break: break-all; }
  .footnote { color: #617080; font-size: 6.8pt; line-height: 1.45; }
  .footnote.lead { margin-bottom: 1.8mm; }
  .footnote.excluded { margin-top: 1.5mm; }
  .ledger-summary { background: #edf1f3; margin: 2mm 0; }
  .ledger-summary td { padding: 2.2mm 3mm; width: 33%; }
  .ledger-summary strong { display: block; color: #0b2545; font-size: 11.5pt; font-weight: 650; margin-top: 0.6mm; white-space: nowrap; }
  .pending-box { border: 0.75pt dashed #c6b89f; padding: 2.6mm 3mm; background: #faf7f1; page-break-inside: avoid; }
  .pending-top td { vertical-align: middle; }
  .pending-top strong { color: #0b2545; font-size: 8pt; }
  .pending-badge { text-align: right; }
  .pending-item { margin-top: 1.8mm; }
  .pending-item strong { color: #0b2545; }
  .inline-values td { font-size: 7.8pt; padding: 0.8mm 0; }
  .combined { border-top: 1.5pt solid #c1a27b; margin-top: 2.5mm; }
  .combined td { padding: 2.2mm 0; vertical-align: middle; }
  .combined strong { color: #0b2545; font-size: 9.5pt; }
  `;
}
