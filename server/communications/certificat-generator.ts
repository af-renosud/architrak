import { storage } from "../storage";
import { uploadDocument, getDocumentBuffer } from "../storage/object-storage";
import { convertHtmlToPdf } from "../services/docraptor";
import { getProjectFinancialSummary } from "../services/financial-summary.service";
import { externalOverviewFromSummary } from "../services/external-works-reporting";
import type { ExternalCostOverview, ExternalCostRow } from "@shared/external-works";
import type { ExcludedCommitmentRow } from "../services/commitment-reporting";
import { quotationCommitmentStatus } from "@shared/quotation-commitment";
import {
  certificatCss,
  paymentSummaryText,
  renderAppendixA,
  renderAppendixB,
  renderPaymentPage,
  renderProjectSummary,
  type CommitmentState,
  type ContractorRecordModel,
  type DepositRecoveryView,
  type PaymentPageModel,
  type ProjectSummarySection,
  type RetentionView,
} from "./certificat-layout";
import { roundCurrency } from "@shared/financial-utils";
import { certificateAuthorisationSummary } from "../services/certificate-authorisation-summary";
import type { Certificat, Project, Contractor, Devis, Lot, Invoice } from "@shared/schema";
import { formatLotDescription } from "@shared/lot-label";
import { ibansMatch, normaliseIban } from "@shared/iban";
import { assertSupplierPaymentReadiness } from "../services/supplier-payment-readiness.service";
import { SupplierCertificateSourceError } from "../services/certificat-from-invoices.service";
import { deriveTransferRef } from "../services/certificat-transfer-ref.service";
import type { SupplierPaymentReadinessSnapshot } from "@shared/supplier-payment-readiness";

interface DevisWithDetails {
  devis: Devis;
  lot: Lot | null;
  invoices: Invoice[];
  invoicedTtc: number;
}

/**
 * Task #225 — Typed blocker thrown when a certificat is being materialised
 * for a contractor whose banking details are missing from ArchiDoc. The
 * API route handler unwraps this and returns 422 with the French message
 * so the architect knows to complete the contractor record in ArchiDoc
 * (banking fields are read-only here — they only flow inbound).
 */
export class BankingDetailsMissingError extends Error {
  readonly code = "BANKING_DETAILS_MISSING" as const;
  readonly userMessageFr = "Coordonnées bancaires manquantes — à compléter dans Archi Doc";
  constructor(readonly contractorId: number, readonly contractorName: string) {
    super(`Contractor ${contractorId} (${contractorName}) has no IBAN on file`);
    this.name = "BankingDetailsMissingError";
  }
}

/**
 * Task #225 — Anti-fraud gate. Raised when at least one related devis or
 * invoice was extracted with an IBAN that disagrees with the
 * ArchiDoc-verified value AND no architect-recorded override exists for
 * that specific (doc_kind, doc_id, doc_iban, archidoc_iban) tuple. The
 * architect must either correct ArchiDoc or record an override before
 * the certificat can be issued.
 */
export interface BankingMismatchDocRef {
  docKind: "devis" | "invoice";
  docId: number;
  docCode: string;
  docIban: string;
}

export class BankingMismatchError extends Error {
  readonly code = "BANKING_MISMATCH" as const;
  readonly userMessageFr =
    "Coordonnées bancaires différentes de celles enregistrées dans Archi Doc — vérifier avant paiement";
  constructor(
    readonly contractorId: number,
    readonly contractorName: string,
    readonly archidocIban: string,
    readonly mismatches: BankingMismatchDocRef[],
  ) {
    super(`Contractor ${contractorId} (${contractorName}) has ${mismatches.length} doc(s) with a mismatched IBAN`);
    this.name = "BankingMismatchError";
  }
}

export interface SupplierDirectPaymentPresentation {
  certificateRef: string;
  issueDate: string;
  project: {
    id: number;
    archidocId: string;
    code: string | null;
    name: string;
    clientName: string | null;
    clientContactEmail: string | null;
    clientAddress: string | null;
  };
  supplier: {
    id: string;
    name: string;
    siret: string | null;
    address1: string | null;
    address2: string | null;
    postcode: string | null;
    town: string | null;
    countryCode: string | null;
    contactName: string | null;
    contactJobTitle: string | null;
    contactEmail: string | null;
  };
  banking: {
    accountHolderName: string;
    iban: string;
    bic: string | null;
    bankName: string | null;
    verifiedAt: string | null;
    verifiedBy: string | null;
  };
  assignment: {
    id: string;
    directPaymentStatus: string;
    validFrom: string | null;
    validUntil: string | null;
  };
  invoices: Array<{
    invoiceId: number;
    invoiceNumber: string;
    invoiceDate: string | null;
    amountHt: string;
    tvaAmount: string;
    amountTtc: string;
  }>;
  totals: {
    netToPayHt: string;
    tvaAmount: string;
    netToPayTtc: string;
    tvaRatePercent: string;
    tvaAutoliquidation: boolean;
  };
  transferRef: string | null;
}

/** Annexe inputs: the full contractor record (Appendix A) and the whole
 * project (Appendix B). Signed and unsigned Devis are kept apart here so no
 * unsigned value can reach a contract total. */
interface AnnexeData {
  record: ContractorRecordModel;
  projectSummary: ProjectSummarySection;
}

/** Every live Devis of the contractor with its full invoice history, used to
 * build the contractor record independently of the page-1 scope. */
interface ContractorDevisEntry {
  devis: Devis;
  lot: Lot | null;
  invoices: Invoice[];
}

interface CertificatPdfData {
  certificat: Certificat;
  project: Project;
  contractor: Contractor;
  devisDetails: DevisWithDetails[];
  companyLogoBase64: string | null;
  architectsLogoBase64: string | null;
  annexeData: AnnexeData | null;
  /** Task #485 — the marché's configured retention rate (bank guarantee ⇒ 0),
   * mirroring the deduction resolver. The explanation text only states this
   * rate when the certificat's persisted retention amount actually matches
   * it (architect amount-overrides take precedence in the resolver, so the
   * rate is otherwise unprovable) — see buildRetenueExplainText. */
  retenuePercent: number;
  hasBankGuarantee: boolean;
  /** A marché exists for this contractor: only then is a rate "recorded". */
  hasMarche: boolean;
  /** Cumulative retention on the latest prior progress certificat; null
   * when the ordering basis (issue dates) is unavailable. */
  priorCumulativeRetenue: number | null;
  /** Task #491 — acompte (opening/deposit) certificat: no supplier invoice,
   * no waterfall deductions; labelled distinctly and explained as a deposit
   * recovered from the following progress certificats. */
  isAcompte: boolean;
  /** Total opening deposit paid (HT) on this contractor's live Devis and
   * still recovered through progress certificats — same basis as the
   * deduction resolver. Drives the client deposit-recovery note. */
  paidAcompteHt: number;
  /** Task #627 — bank-transfer reference rendered in the PDF banking block.
   * Derived from certified invoice numbers / devis codes. Null for the
   * static design preview (replaced with a sample string there). */
  transferRef: string | null;
}

/**
 * Task #485 — plain-language client explanation of the Retenue de Garantie.
 *
 * Provenance-aware: the deduction resolver lets an architect override the
 * cumulative retention amount, and that override wins over the marché rate.
 * The certificat row persists only amounts (no rate/override provenance), so
 * a percentage is stated ONLY when the persisted cumulative retention equals
 * the marché rate applied to the gross cumulative works (within 1 cent).
 * Otherwise the wording stays amount-based and rate-neutral, so the
 * explanation can never contradict the figures printed above it.
 * Exported for unit tests.
 */
export function buildRetenueExplainText(args: {
  retenuePercent: number;
  hasBankGuarantee: boolean;
  grossCumulativeHt: number;
  cumulativeRetenue: number;
  isSolde: boolean;
  retenueReleased: boolean;
}): string {
  const { retenuePercent, hasBankGuarantee, grossCumulativeHt, cumulativeRetenue, isSolde, retenueReleased } = args;

  if (isSolde && retenueReleased) {
    // Release amounts stem from prior certificats (possibly overridden);
    // never claim a rate here.
    return "The retenue de garantie (the cumulative retention held back on previous certificats) is released on this final (solde) certificat, the works having been accepted. The released amount is added back on the \u201CLib\u00E9ration Retenue de Garantie\u201D line above.";
  }

  if (cumulativeRetenue === 0) {
    if (hasBankGuarantee) {
      return "No cash retention (retenue de garantie) is withheld on this contract: the contractor has provided a bank guarantee, which replaces the usual cumulative holdback on the works.";
    }
    return "No retenue de garantie is withheld on this certificat.";
  }

  const expected = roundCurrency((grossCumulativeHt * retenuePercent) / 100);
  const rateProven = retenuePercent > 0 && Math.abs(expected - cumulativeRetenue) <= 0.01;
  const rateLabel = `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(retenuePercent)}%`;

  if (rateProven) {
    return `The retenue de garantie is a retention of ${rateLabel} of the cumulative value of the works, required under French construction practice. It is held during the parfait ach\u00E8vement (making-good) guarantee period and released in accordance with the contract, in particular once any reserves are lifted. It is not a permanent deduction: it will be paid to the contractor in due course.`;
  }
  return "The retenue de garantie is a cumulative retention on the value of the works, shown on the \u201CRetenue de Garantie\u201D line above. It is held during the parfait ach\u00E8vement (making-good) guarantee period and released in accordance with the contract, in particular once any reserves are lifted. It is not a permanent deduction: it will be paid to the contractor in due course.";
}

function formatCurrency(value: string | number): string {
  const num = typeof value === "string" ? parseFloat(value) : value;
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(num);
}

function formatCurrencyNoSymbol(value: string | number): string {
  const num = typeof value === "string" ? parseFloat(value) : value;
  return new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num) + " \u20AC";
}

function formatDateFr(date: string | Date | null): string {
  if (!date) return new Date().toLocaleDateString("fr-FR");
  return new Date(date).toLocaleDateString("fr-FR");
}

// Task #244 — the redesigned certificat is in English, so the legal
// amount-in-words line is rendered in English (uppercase, short-scale).
function numberToEnglishWords(n: number): string {
  if (n === 0) return "ZERO EUROS";

  const ones = ["", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE",
    "TEN", "ELEVEN", "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN", "SEVENTEEN", "EIGHTEEN", "NINETEEN"];
  const tens = ["", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"];

  function below1000(num: number): string {
    let s = "";
    if (num >= 100) {
      s += `${ones[Math.floor(num / 100)]} HUNDRED`;
      num %= 100;
      if (num > 0) s += " ";
    }
    if (num >= 20) {
      s += tens[Math.floor(num / 10)];
      if (num % 10 > 0) s += `-${ones[num % 10]}`;
    } else if (num > 0) {
      s += ones[num];
    }
    return s;
  }

  const totalCents = Math.round(n * 100);
  const euros = Math.floor(totalCents / 100);
  const cents = totalCents % 100;

  const scales: { value: number; name: string }[] = [
    { value: 1_000_000_000, name: "BILLION" },
    { value: 1_000_000, name: "MILLION" },
    { value: 1_000, name: "THOUSAND" },
  ];

  let remaining = euros;
  let words = "";
  for (const sc of scales) {
    if (remaining >= sc.value) {
      const count = Math.floor(remaining / sc.value);
      words += `${words ? " " : ""}${below1000(count)} ${sc.name}`;
      remaining %= sc.value;
    }
  }
  if (remaining > 0) words += `${words ? " " : ""}${below1000(remaining)}`;
  if (!words) words = "ZERO";

  let result = `${words} EURO${euros === 1 ? "" : "S"}`;
  if (cents > 0) {
    result += ` AND ${below1000(cents)} CENT${cents === 1 ? "" : "S"}`;
  }

  return result.trim();
}

async function loadLogoAsBase64(assetType: string): Promise<string | null> {
  try {
    const asset = await storage.getTemplateAssetByType(assetType);
    if (!asset) return null;
    const buffer = await getDocumentBuffer(asset.storageKey);
    const mime = asset.mimeType || "image/png";
    return `data:${mime};base64,${buffer.toString("base64")}`;
  } catch {
    return null;
  }
}

function lotLabelOf(lot: Lot | null): string | null {
  if (!lot) return null;
  const desc = formatLotDescription(lot);
  return `Lot ${lot.lotNumber}${desc ? ` ${desc}` : ""}`;
}

/** Signed state of a Devis — `shared/quotation-commitment.ts` is the authority. */
function commitmentOf(d: Devis): CommitmentState {
  return quotationCommitmentStatus(d);
}

async function buildAnnexeData(args: {
  certificat: Certificat;
  project: Project;
  contractor: Contractor;
  entries: ContractorDevisEntry[];
  subjectDevisIds: Set<number>;
  certifiedInvoiceIds: Set<number>;
  currentLabel: string;
  paymentSummary: string;
}): Promise<AnnexeData> {
  const { certificat, contractor, entries, subjectDevisIds, certifiedInvoiceIds } = args;
  const isAcompte = certificat.acompteDevisId != null;
  const signedEntries = entries.filter((e) => commitmentOf(e.devis) === "signed");
  const pendingEntries = entries.filter((e) => commitmentOf(e.devis) === "unsigned");

  // TVA-neutral: every monetary value is read as stored; per-row TVA is
  // implicit in TTC − HT. Only approved Avenants adjust a signed value.
  const signed = await Promise.all(signedEntries.map(async ({ devis: d, lot }) => {
    const avenants = (await storage.getAvenantsByDevis(d.id)).filter((a) => a.status === "approved");
    const delta = (type: string, key: "amountHt" | "amountTtc") =>
      avenants.filter((a) => a.type === type).reduce((s, a) => s + parseFloat(a[key]), 0);
    return {
      devisCode: d.devisCode,
      lotLabel: lotLabelOf(lot),
      description: d.descriptionFr || d.descriptionUk || "\u2014",
      avenants: avenants.map((a) => ({
        number: a.avenantNumber || "\u2014",
        type: a.type,
        description: a.descriptionUk || a.descriptionFr,
        amountHt: roundCurrency(parseFloat(a.amountHt)),
      })),
      adjustedHt: roundCurrency(parseFloat(d.amountHt) + delta("pv", "amountHt") - delta("mv", "amountHt")),
      adjustedTtc: roundCurrency(parseFloat(d.amountTtc) + delta("pv", "amountTtc") - delta("mv", "amountTtc")),
      isSubject: subjectDevisIds.has(d.id),
    };
  }));
  signed.sort((x, y) => Number(y.isSubject) - Number(x.isSubject));
  const signedTotalHt = roundCurrency(signed.reduce((s, r) => s + r.adjustedHt, 0));
  const signedTotalTtc = roundCurrency(signed.reduce((s, r) => s + r.adjustedTtc, 0));

  const allCertificats = await storage.getCertificatsByProjectAndContractor(certificat.projectId, certificat.contractorId);
  // Task #457 — superseded certificats were corrected by a reissue: keeping
  // them would double-count the replaced authorisation.
  const previousCerts = allCertificats.filter((c) =>
    c.id !== certificat.id && c.id !== certificat.reissuedFromCertificatId &&
    (c.certificateTrack ?? "contractor_works") === "contractor_works" &&
    c.status !== "superseded" && c.issuedAt &&
    (!certificat.issuedAt || new Date(c.issuedAt) <= new Date(certificat.issuedAt)));
  const previousCertificats = previousCerts.map((c) => ({
    certificateRef: c.certificateRef,
    dateIssued: formatDateFr(c.dateIssued),
    amountHt: roundCurrency(parseFloat(c.netToPayHt)),
    amountTtc: roundCurrency(parseFloat(c.netToPayTtc)),
  }));
  const currentHt = roundCurrency(parseFloat(certificat.netToPayHt));
  const currentTtc = roundCurrency(parseFloat(certificat.netToPayTtc));
  const authorisedHt = roundCurrency(previousCertificats.reduce((s, c) => s + c.amountHt, 0) + currentHt);
  const authorisedTtc = roundCurrency(previousCertificats.reduce((s, c) => s + c.amountTtc, 0) + currentTtc);

  const invoiceRecords = signedEntries
    .map(({ devis: d, invoices }) => ({
      devisCode: d.devisCode,
      isSubject: subjectDevisIds.has(d.id),
      preInvoiceAcompte: isAcompte && d.id === certificat.acompteDevisId,
      invoices: invoices.map((inv) => ({
        invoiceNumber: inv.invoiceNumber,
        dateIssued: inv.dateIssued ? formatDateFr(inv.dateIssued) : null,
        amountTtc: roundCurrency(parseFloat(inv.amountTtc)),
        inThisCertificat: certifiedInvoiceIds.has(inv.id),
      })),
    }))
    .sort((x, y) => Number(y.isSubject) - Number(x.isSubject));

  const pending = pendingEntries.map(({ devis: d, lot, invoices }) => ({
    devisCode: d.devisCode,
    lotLabel: lotLabelOf(lot),
    description: d.descriptionUk || d.descriptionFr || "\u2014",
    amountHt: roundCurrency(parseFloat(d.amountHt)),
    amountTtc: roundCurrency(parseFloat(d.amountTtc)),
    invoicedTtc: roundCurrency(invoices.reduce((s, inv) => s + parseFloat(inv.amountTtc), 0)),
  }));

  const record: ContractorRecordModel = {
    certificateRef: certificat.certificateRef,
    contractorName: contractor.name,
    paymentSummary: args.paymentSummary,
    signed,
    signedTotalHt,
    signedTotalTtc,
    previousCertificats,
    current: {
      certificateRef: certificat.certificateRef,
      dateIssued: formatDateFr(certificat.dateIssued),
      label: args.currentLabel,
      amountHt: currentHt,
      amountTtc: currentTtc,
    },
    authorisedHt,
    authorisedTtc,
    remainingHt: roundCurrency(signedTotalHt - authorisedHt),
    invoiceRecords,
    pending,
  };

  // Whole project (Appendix B) — deliberately not scoped to this certificat.
  // Task #546 — the issuance render runs while this certificat is still
  // `draft`, so it must be treated as issued for its own project table.
  const summaryResult = await getProjectFinancialSummary(certificat.projectId, {
    treatAsIssuedCertificatIds: [certificat.id],
  });
  if (!summaryResult.success) {
    throw new Error(`Project financial summary unavailable for project ${certificat.projectId}`);
  }
  const summary = summaryResult.data as {
    externalWorks?: ExternalCostRow[];
    totalExternalHt?: number;
    totalExternalTtc?: number;
    totalCombinedCostHt?: number;
    totalCombinedCostTtc?: number;
    devis: Array<{
      contractorId: number;
      devisCode: string;
      commitmentEligible: boolean;
      commitmentStatus: string;
      adjustedHt: number;
      adjustedTtc: number;
    }>;
  };
  const issued = certificateAuthorisationSummary(
    summary.devis,
    await storage.getCertificatsByProject(certificat.projectId),
    certificat,
  );
  const contractorNames = new Map<number, string>();
  for (const r of issued.rows) {
    contractorNames.set(r.contractorId, (await storage.getContractor(r.contractorId))?.name || "Contractor");
  }
  const excludedRows: ExcludedCommitmentRow[] = [];
  for (const d of summary.devis.filter((x) => x.commitmentStatus === "unsigned")) {
    const name = contractorNames.get(d.contractorId) ?? (await storage.getContractor(d.contractorId))?.name;
    excludedRows.push({
      devisCode: name ? `${name} \u00B7 ${d.devisCode}` : d.devisCode,
      commitmentStatus: d.commitmentStatus,
      adjustedHt: d.adjustedHt,
      adjustedTtc: d.adjustedTtc,
      certifiedHt: 0,
      certifiedTtc: 0,
      hasFinancialEvidence: false,
    });
  }
  const projectSummary: ProjectSummarySection = {
    ...issued,
    externalOverview: externalOverviewFromSummary(summary),
    excludedRows,
    rows: issued.rows.map((r) => ({
      devisCode: r.codes.join(" + ") || "No active signed quotation",
      description: contractorNames.get(r.contractorId) ?? "Contractor",
      adjustedHt: r.adjustedHt,
      certifiedHt: r.certifiedHt,
      resteARealiser: r.resteARealiser,
    })),
  };

  return { record, projectSummary };
}

/** Appendix B body — whole project. Exported for unit tests. */
export function buildProjectSummaryHtml(
  ps: ProjectSummarySection,
  ctx?: { certificateRef: string; contractorName: string },
): string {
  return renderProjectSummary(ps, ctx);
}


/**
 * Task #451 — render the certificat PDF.
 *
 * `mode: "preview"` (default) is EPHEMERAL: the buffer is returned to the
 * caller and nothing is persisted — no object-storage upload, no Drive
 * enqueue. `mode: "issue"` is the single persistence path used by the seal
 * service at explicit issue/send time: it uploads the bytes and enqueues the
 * Drive mirror. Previews of a draft therefore never leave stray artefacts.
 */
export async function generateCertificatPdf(
  certificatId: number,
  opts: {
    mode: "preview" | "issue";
    supplierReadinessSnapshot?: SupplierPaymentReadinessSnapshot;
  } = { mode: "preview" },
): Promise<{
  storageKey: string | null;
  pdfBuffer: Buffer;
  fileName: string;
  sourceInvoiceIds: number[];
  sourceInvoiceSnapshot: Array<{
    invoiceId: number;
    projectId: number;
    contractorId: number;
    amountHt: string;
    tvaAmount: string;
    amountTtc: string;
    status: string;
    datePaid: string | null;
  }>;
  /** Task #627 — bank-transfer reference derived from the certified invoices. */
  transferRef: string;
  /** Present only in issue mode — inputs for the winner-only Drive enqueue. */
  driveSeed?: {
    projectId: number;
    lotId: number | null;
    displayName: string;
    seedDevisCode: string;
  };
  supplierPresentation: SupplierDirectPaymentPresentation | null;
  externalWorksOverview: ExternalCostOverview | null;
}> {
  const certificat = await storage.getCertificat(certificatId);
  if (!certificat) throw new Error(`Certificat ${certificatId} not found`);

  const project = await storage.getProject(certificat.projectId);
  if (!project) throw new Error(`Project ${certificat.projectId} not found`);

  const contractor = await storage.getContractor(certificat.contractorId);
  if (!contractor) throw new Error(`Contractor ${certificat.contractorId} not found`);
  const certificateTrack =
    certificat.certificateTrack ?? "contractor_works";

  let supplierReadinessSnapshot: SupplierPaymentReadinessSnapshot | null = null;
  if (certificateTrack === "supplier_direct_payment") {
    supplierReadinessSnapshot =
      opts.supplierReadinessSnapshot ??
      await assertSupplierPaymentReadiness({
        contractorId: certificat.contractorId,
        projectId: certificat.projectId,
        issueDate: certificat.dateIssued ?? undefined,
      });
  }

  // Task #225 — Banking gate. A certificat de paiement IS a payment
  // instruction; we refuse to materialise one without a verified IBAN.
  // The mirror writer (sync-service.upsertContractor) only stores
  // checksum-valid IBANs, so a null here means ArchiDoc has nothing
  // usable for this contractor.
  const authoritativeIban =
    certificateTrack === "supplier_direct_payment"
      ? supplierReadinessSnapshot?.supplier.banking?.iban ?? null
      : contractor.iban;
  if (!authoritativeIban) {
    throw new BankingDetailsMissingError(contractor.id, contractor.name);
  }

  const allDevis = await storage.getDevisByProjectAndContractor(certificat.projectId, certificat.contractorId);
  const allActiveDevis = allDevis.filter(d => d.status !== "void");

  // Multi-facture certificats — explicit `certificat_sources` invoice rows
  // scope the document: the PDF must present ONLY the selected factures and
  // their parent devis, or a grouped certificat would visually claim every
  // invoice of the contractor. No invoice sources (manual, acompte, legacy)
  // ⇒ historical whole-contractor behavior.
  const sourceRows = (await storage.getCertificatSources(certificatId)).filter(s => !s.lateAssociation);
  const selectedInvoiceIds = new Set(
    sourceRows.map((s) => s.invoiceId).filter((id): id is number => id != null),
  );
  const scoped = selectedInvoiceIds.size > 0;
  if (
    certificateTrack === "supplier_direct_payment" &&
    (!scoped ||
      sourceRows.some(
        (source) => source.situationId != null || source.invoiceId == null,
      ))
  ) {
    throw new SupplierCertificateSourceError(
      "Le paiement direct fournisseur doit être lié uniquement à une ou plusieurs factures approuvées.",
    );
  }

  const devisWithAllInvoices = await Promise.all(
    allActiveDevis.map(async (d) => ({ devis: d, invoicesAll: await storage.getInvoicesByDevis(d.id) })),
  );
  // Acompte certificats are scoped to their own Devis and certify no invoice:
  // the deposit precedes invoicing. Falling back to the whole contractor
  // would present every Devis as the subject of the deposit and claim
  // unrelated invoices as certificat sources at seal.
  const isAcompte = certificat.acompteDevisId != null;
  if (isAcompte && !devisWithAllInvoices.some((e) => e.devis.id === certificat.acompteDevisId)) {
    throw new Error(`Le devis de l'acompte (${certificat.acompteDevisId}) est introuvable ou annulé pour le certificat ${certificat.certificateRef}.`);
  }
  // A deposit certified from its linked facture d'acompte carries that one
  // invoice as its source; it is the only invoice the document presents.
  const scopedEntries = isAcompte
    ? devisWithAllInvoices
        .filter((e) => e.devis.id === certificat.acompteDevisId)
        .map((e) => ({
          devis: e.devis,
          invoices: e.invoicesAll.filter((inv) =>
            inv.id === e.devis.acompteInvoiceId && selectedInvoiceIds.has(inv.id)),
        }))
    : scoped
      ? devisWithAllInvoices
          .map((e) => ({ devis: e.devis, invoices: e.invoicesAll.filter((inv) => selectedInvoiceIds.has(inv.id)) }))
          .filter((e) => e.invoices.length > 0)
      : devisWithAllInvoices.map((e) => ({ devis: e.devis, invoices: e.invoicesAll }));
  const activeDevis = scopedEntries.map((e) => e.devis);

  // Task #225 — Mismatch gate. Walk every in-scope devis + its in-scope invoices,
  // collect rows whose extracted_iban disagrees with the ArchiDoc value,
  // and demand an architect override for each unique disagreeing IBAN.
  // Null/empty extracted_iban is treated as "AI couldn't see one" and is
  // skipped — only an actually-extracted, validated IBAN can fire the
  // gate. Comparison is whitespace/case insensitive via ibansMatch.
  const archidocIbanCanonical = normaliseIban(authoritativeIban);
  const mismatches: BankingMismatchDocRef[] = [];
  for (const { devis: d, invoices: invoicesForDevis } of scopedEntries) {
    if (d.extractedIban && !ibansMatch(d.extractedIban, authoritativeIban)) {
      const override = await storage.findBankingMismatchOverride({
        docKind: "devis",
        docId: d.id,
        docIban: d.extractedIban,
        archidocIban: archidocIbanCanonical,
      });
      if (!override) {
        mismatches.push({
          docKind: "devis", docId: d.id, docCode: d.devisCode, docIban: d.extractedIban,
        });
      }
    }
    for (const inv of invoicesForDevis) {
      if (inv.extractedIban && !ibansMatch(inv.extractedIban, authoritativeIban)) {
        const override = await storage.findBankingMismatchOverride({
          docKind: "invoice",
          docId: inv.id,
          docIban: inv.extractedIban,
          archidocIban: archidocIbanCanonical,
        });
        if (!override) {
          mismatches.push({
            docKind: "invoice", docId: inv.id, docCode: inv.invoiceNumber, docIban: inv.extractedIban,
          });
        }
      }
    }
  }
  if (mismatches.length > 0) {
    throw new BankingMismatchError(contractor.id, contractor.name, archidocIbanCanonical, mismatches);
  }

  // Task #627 — derive the bank-transfer reference from the certified
  // documents. Acompte certificats carry no supplier invoice; the devis code
  // is the only meaningful matching key for the contractor's bank statement.
  // Legacy certificats (no source rows) fall back to all active devis codes.
  let acompteDevisCode: string | null = null;
  if (certificat.acompteDevisId != null) {
    const acompteDevis = await storage.getDevis(certificat.acompteDevisId);
    acompteDevisCode = acompteDevis?.devisCode ?? null;
  }
  const invoiceNumbers = scoped
    ? scopedEntries.flatMap((e) => e.invoices.map((inv) => inv.invoiceNumber))
    : [];
  const fallbackDevisCodes = acompteDevisCode
    ? [acompteDevisCode]
    : !scoped
      ? scopedEntries.map((e) => e.devis.devisCode).filter(Boolean)
      : [];
  const transferRef = deriveTransferRef({
    projectCode: project.code,
    projectName: project.name,
    certificateRef: certificat.certificateRef,
    invoiceNumbers,
    devisCodes: fallbackDevisCodes,
  });

  const devisDetails: DevisWithDetails[] = await Promise.all(
    scopedEntries.map(async ({ devis: d, invoices }) => {
      const lot =
        certificateTrack === "contractor_works" && d.lotId
          ? (await storage.getLot(d.lotId)) ?? null
          : null;
      const invoicedTtc = invoices.reduce((sum, inv) => sum + parseFloat(inv.amountTtc), 0);
      return { devis: d, lot, invoices, invoicedTtc };
    })
  );

  let supplierPresentation: SupplierDirectPaymentPresentation | null = null;
  if (certificateTrack === "supplier_direct_payment") {
    const readiness = supplierReadinessSnapshot;
    const banking = readiness?.supplier.banking;
    if (!readiness || !banking?.iban || !banking.accountHolderName) {
      throw new SupplierCertificateSourceError(
        "Le snapshot de présentation fournisseur est incomplet.",
      );
    }
    supplierPresentation = {
      certificateRef: certificat.certificateRef,
      issueDate:
        certificat.dateIssued ?? new Date().toISOString().slice(0, 10),
      project: {
        id: project.id,
        archidocId:
          project.archidocId ?? readiness.assignment.projectId,
        code: project.code,
        name: project.name,
        clientName: project.clientName,
        clientContactEmail: project.clientContactEmail,
        clientAddress: project.clientAddress,
      },
      supplier: {
        id: readiness.supplier.id,
        name: readiness.supplier.name,
        siret: readiness.supplier.siret,
        address1: readiness.supplier.address1,
        address2: readiness.supplier.address2,
        postcode: readiness.supplier.postcode,
        town: readiness.supplier.town,
        countryCode: readiness.supplier.countryCode,
        contactName: readiness.supplier.primaryContact?.name ?? null,
        contactJobTitle:
          readiness.supplier.primaryContact?.jobTitle ?? null,
        contactEmail:
          readiness.supplier.primaryContact?.email ?? null,
      },
      banking: {
        accountHolderName: banking.accountHolderName,
        iban: banking.iban,
        bic: banking.bic,
        bankName: banking.bankName,
        verifiedAt: banking.bankingVerifiedAt,
        verifiedBy: banking.bankingVerifiedBy?.displayName ?? null,
      },
      assignment: {
        id: readiness.assignment.id,
        directPaymentStatus:
          readiness.assignment.directPaymentStatus,
        validFrom: readiness.assignment.validFrom,
        validUntil: readiness.assignment.validUntil,
      },
      invoices: devisDetails.flatMap(({ invoices }) =>
        invoices.map((invoice) => ({
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          invoiceDate: invoice.dateIssued,
          amountHt: invoice.amountHt,
          tvaAmount: invoice.tvaAmount,
          amountTtc: invoice.amountTtc,
        })),
      ),
      totals: {
        netToPayHt: certificat.netToPayHt,
        tvaAmount: certificat.tvaAmount,
        netToPayTtc: certificat.netToPayTtc,
        tvaRatePercent: certificat.tvaRatePercent ?? "0.00",
        tvaAutoliquidation: certificat.tvaAutoliquidation,
      },
      transferRef,
    };
  }

  const [companyLogoBase64, architectsLogoBase64] = await Promise.all([
    loadLogoAsBase64("company_logo"),
    loadLogoAsBase64("architects_order_logo"),
  ]);

  let html: string;
  let externalWorksOverview: ExternalCostOverview | null = null;
  if (certificateTrack === "supplier_direct_payment") {
    if (!supplierReadinessSnapshot) {
      throw new SupplierCertificateSourceError(
        "La préparation au paiement fournisseur est absente du rendu.",
      );
    }
    html = buildSupplierDirectPaymentHtml({
      certificat,
      project,
      devisDetails,
      companyLogoBase64,
      architectsLogoBase64,
      transferRef,
      readiness: supplierReadinessSnapshot,
    });
  } else {
    const contractorEntries: ContractorDevisEntry[] = await Promise.all(
      devisWithAllInvoices.map(async ({ devis: d, invoicesAll }) => ({
        devis: d,
        lot: d.lotId ? (await storage.getLot(d.lotId)) ?? null : null,
        invoices: invoicesAll,
      })),
    );
    const ctx = describePayment(certificat, contractor, devisDetails);
    const annexeData = await buildAnnexeData({
      certificat,
      project,
      contractor,
      entries: contractorEntries,
      subjectDevisIds: new Set(activeDevis.map((d) => d.id)),
      certifiedInvoiceIds: new Set(devisDetails.flatMap((dd) => dd.invoices.map((inv) => inv.id))),
      currentLabel: ctx.currentLabel,
      paymentSummary: ctx.paymentSummary,
    });
    externalWorksOverview = annexeData.projectSummary.externalOverview ?? null;

    // Task #485 — resolve the actual retention rate the same way the
    // deduction resolver does (marché rate, 5% default, bank guarantee ⇒ 0),
    // so the explanation text matches the applied deduction. The page only
    // calls a rate "recorded on the marché" when a marché exists.
    const marche = (await storage.getMarchesByProject(project.id)).find(
      (m) => m.contractorId === certificat.contractorId,
    );
    const hasBankGuarantee = marche?.hasBankGuarantee ?? false;
    const retenuePercent = hasBankGuarantee
      ? 0
      : marche?.retenueGarantiePercent != null
        ? parseFloat(marche.retenueGarantiePercent)
        : 5;

    // Retention held by THIS certificat = its cumulative retention less the
    // cumulative on the latest prior progress certificat (same ordering as
    // the deduction resolver; acompte and superseded rows never count).
    const contractorCerts = await storage.getCertificatsByProjectAndContractor(project.id, certificat.contractorId);
    const priorProgress = contractorCerts
      .filter((c) =>
        c.id !== certificat.id && c.id !== certificat.reissuedFromCertificatId &&
        c.status !== "superseded" && c.acompteDevisId == null &&
        (c.certificateTrack ?? "contractor_works") === "contractor_works" &&
        c.dateIssued != null && certificat.dateIssued != null &&
        (c.dateIssued < certificat.dateIssued || (c.dateIssued === certificat.dateIssued && c.id < certificat.id)))
      .sort((a, b) => (a.dateIssued === b.dateIssued ? a.id - b.id : (a.dateIssued ?? "") < (b.dateIssued ?? "") ? -1 : 1))
      .at(-1);
    const priorCumulativeRetenue = certificat.dateIssued == null
      ? null
      : roundCurrency(parseFloat(priorProgress?.retenueGarantie ?? "0"));

    html = buildCertificatHtml({
      hasMarche: marche != null,
      priorCumulativeRetenue,
      certificat,
      project,
      contractor,
      devisDetails,
      companyLogoBase64,
      architectsLogoBase64,
      annexeData,
      retenuePercent,
      hasBankGuarantee,
      isAcompte: certificat.acompteDevisId != null,
      transferRef,
      paidAcompteHt: paidAcompteHtFor(allDevis, contractorCerts),
    });
  }

  const dateStr = new Date().toISOString().split("T")[0].replace(/-/g, "");
  const projectCode = (project.code || "PROJ").replace(/[^a-zA-Z0-9]/g, "");
  const certificateRef = certificat.certificateRef.replace(/[^a-zA-Z0-9_-]/g, "");
  const docName =
    certificateTrack === "supplier_direct_payment"
      ? `CERT-PAIEMENT-DIRECT-FOURNISSEUR-${projectCode}-${certificateRef}-${dateStr}`
      : `CERT-${projectCode}-${certificateRef}-${dateStr}`;
  const fileName = `${docName}.pdf`;

  const pdfBuffer = await convertHtmlToPdf(html, docName);
  const sourceInvoiceIds = devisDetails.flatMap((dd) => dd.invoices.map((inv) => inv.id));
  // Captured from the exact invoice objects used to render the HTML, before
  // PDF conversion/upload. The seal transaction validates this snapshot so
  // bytes rendered from stale invoice economics can never be pinned.
  const sourceInvoiceSnapshot = devisDetails.flatMap((dd) =>
    dd.invoices.map((invoice) => ({
      invoiceId: invoice.id,
      projectId: invoice.projectId,
      contractorId: invoice.contractorId,
      amountHt: invoice.amountHt,
      tvaAmount: invoice.tvaAmount,
      amountTtc: invoice.amountTtc,
      status: invoice.status,
      datePaid: invoice.datePaid,
    })),
  );

  // Task #451 — previews are ephemeral: return the bytes and persist nothing.
  if (opts.mode !== "issue") {
    return {
      storageKey: null,
      externalWorksOverview,
      pdfBuffer,
      fileName,
      sourceInvoiceIds,
      sourceInvoiceSnapshot,
      transferRef,
      supplierPresentation,
    };
  }

  const storageKey = await uploadDocument(project.id, fileName, pdfBuffer, "application/pdf");

  // Task #451 (round 3) — the Drive mirror is NOT enqueued here. The Drive
  // queue dedupes on (doc_kind, doc_id) and keeps the first submitted key,
  // so a losing concurrent renderer could otherwise supply the Drive copy
  // while a different winner's bytes get pinned and emailed. The seal
  // service enqueues the mirror only after the seal winner is established,
  // using the winner's pinned key (see `driveSeed` below).
  // Seed from the certificat's own scope (an acompte is scoped to its Devis).
  const seedDevis = activeDevis.find((d) => d.lotId != null) ?? activeDevis[0];
  const driveSeed = {
    projectId: project.id,
    lotId: seedDevis?.lotId ?? null,
    displayName: `${docName}.pdf`,
    seedDevisCode: seedDevis?.devisCode ?? `cert-${certificat.certificateRef}`,
  };

  return {
    externalWorksOverview,
    storageKey,
    pdfBuffer,
    fileName,
    sourceInvoiceIds,
    sourceInvoiceSnapshot,
    transferRef,
    driveSeed,
    supplierPresentation,
  };
}

/**
 * Task #225 — Render the Coordonnées bancaires block printed on every
 * certificat de paiement. The contractor row is guaranteed to have an
 * IBAN by the time we reach the HTML builder (the gate in
 * generateCertificatPdf throws BankingDetailsMissingError otherwise),
 * so iban/bic are non-null here — but we still defensively check.
 * IBAN is grouped 4-by-4 for printed legibility per French banking norm.
 */
function formatIbanForPrint(iban: string): string {
  return iban.replace(/(.{4})/g, "$1 ").trim();
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Escape a string for safe interpolation into a CSS `content: "..."` value.
 * A literal `"` would break out of the quoted string; a literal `\` must
 * also be escaped so it cannot start a CSS escape sequence.
 */
function escapeCssString(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function renderSupplierBankingBlock(
  readiness: SupplierPaymentReadinessSnapshot,
  transferRef: string | null,
): string {
  const banking = readiness.supplier.banking;
  if (!banking?.iban || !banking.accountHolderName) {
    throw new SupplierCertificateSourceError(
      "Les coordonnées bancaires vérifiées du fournisseur sont absentes du snapshot de paiement.",
    );
  }
  const bicValue = banking.bic
    ? `<div class="banking-key-value">${escapeHtml(banking.bic)}</div>`
    : `<div class="banking-key-missing">NON COMMUNIQUÉ PAR L'ÉTABLISSEMENT</div>`;
  const transferRefHtml = transferRef
    ? `
    <div class="transfer-ref-box">
      <div class="transfer-ref-label">Référence obligatoire du virement</div>
      <div class="transfer-ref-value">${escapeHtml(transferRef)}</div>
    </div>`
    : "";
  const verification = [
    banking.bankName,
    banking.bankingVerifiedAt
      ? `vérifié le ${formatDateFr(banking.bankingVerifiedAt)}`
      : null,
    banking.bankingVerifiedBy?.displayName
      ? `par ${banking.bankingVerifiedBy.displayName}`
      : null,
  ].filter((value): value is string => Boolean(value));
  return `
  <div class="banking-card">
    <div class="banking-card-title">Instruction de paiement direct</div>
    <div class="banking-holder">${escapeHtml(banking.accountHolderName)}</div>
    ${verification.length > 0 ? `<div class="detail">${verification.map(escapeHtml).join(" — ")}</div>` : ""}
    <div class="banking-keys">
      <div class="banking-key banking-key-iban">
        <div class="banking-key-label">IBAN vérifié</div>
        <div class="banking-key-value">${escapeHtml(formatIbanForPrint(banking.iban))}</div>
      </div>
      <div class="banking-key banking-key-bic">
        <div class="banking-key-label">SWIFT / BIC</div>
        ${bicValue}
      </div>
    </div>${transferRefHtml}
  </div>`;
}

function buildSupplierDirectPaymentHtml(data: {
  certificat: Certificat;
  project: Project;
  devisDetails: DevisWithDetails[];
  companyLogoBase64: string | null;
  architectsLogoBase64: string | null;
  transferRef: string | null;
  readiness: SupplierPaymentReadinessSnapshot;
}): string {
  const {
    certificat,
    project,
    devisDetails,
    companyLogoBase64,
    architectsLogoBase64,
    transferRef,
    readiness,
  } = data;
  const supplier = readiness.supplier;
  const invoiceRows = devisDetails.flatMap(({ invoices }) =>
    invoices.map(
      (invoice) => `<tr>
        <td>${escapeHtml(invoice.invoiceNumber)}</td>
        <td>${invoice.dateIssued ? escapeHtml(formatDateFr(invoice.dateIssued)) : "Non communiquée"}</td>
        <td class="num">${formatCurrencyNoSymbol(invoice.amountHt)}</td>
        <td class="num">${formatCurrencyNoSymbol(invoice.tvaAmount)}</td>
        <td class="num">${formatCurrencyNoSymbol(invoice.amountTtc)}</td>
      </tr>`,
    ),
  );
  const tvaRate = certificat.tvaAutoliquidation
    ? "0 % — autoliquidation"
    : `${escapeHtml(certificat.tvaRatePercent ?? "0")} % effectif`;
  const supplierAddress = [
    supplier.address1,
    supplier.address2,
    [supplier.postcode, supplier.town].filter(Boolean).join(" "),
    supplier.countryCode,
  ]
    .filter(Boolean)
    .map((line) => escapeHtml(line as string))
    .join("<br>");
  const supplierContact = supplier.primaryContact
    ? [
        supplier.primaryContact.name,
        supplier.primaryContact.jobTitle,
        supplier.primaryContact.email,
      ].filter((value): value is string => Boolean(value))
    : [];
  const clientAddress = project.clientAddress
    ? `<div class="detail">${escapeHtml(project.clientAddress)}</div>`
    : "";
  const companyLogo = companyLogoBase64
    ? `<img src="${companyLogoBase64}" alt="Architects-France">`
    : `<div class="firm">ARCHITECTS-FRANCE</div>`;
  const orderLogo = architectsLogoBase64
    ? `<img src="${architectsLogoBase64}" alt="Ordre des Architectes">`
    : "";
  const banking = renderSupplierBankingBlock(readiness, transferRef);

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(certificat.certificateRef)} — Certificat de paiement fournisseur — paiement direct client</title>
<style>
  @page {
    size: A4;
    margin: 10mm;
    border: 0.65pt solid #0B2545;
    padding: 5mm;
    @bottom-left { content: "${escapeCssString(project.name)}"; font-size: 7pt; color: #7E7F83; }
    @bottom-center { content: "${formatDateFr(certificat.dateIssued)}"; font-size: 7pt; color: #7E7F83; }
    @bottom-right { content: "Page " counter(page) " / " counter(pages); font-size: 7pt; color: #7E7F83; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Arial, sans-serif; font-size: 9pt; color: #34312D; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; }
  .header img { max-height: 44px; max-width: 150px; }
  .firm { color: #0B2545; font-weight: 800; letter-spacing: .12em; }
  h1 { margin: 6mm 0 1mm; color: #0B2545; font-size: 18pt; }
  .reference { color: #7E7F83; margin-bottom: 5mm; }
  .parties { display: flex; gap: 4mm; margin-bottom: 5mm; }
  .party { width: 50%; background: #F8F9FA; border-left: 3pt solid #C1A27B; padding: 3mm; }
  .label { color: #7E7F83; font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; }
  .name { color: #0B2545; font-size: 11pt; font-weight: 700; margin: 1mm 0; }
  .detail { color: #4B5563; font-size: 8pt; line-height: 1.4; }
  h2 { margin: 5mm 0 2mm; color: #0B2545; font-size: 10pt; text-transform: uppercase; letter-spacing: .06em; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #0B2545; color: white; padding: 2.5mm; text-align: left; font-size: 7pt; text-transform: uppercase; }
  td { padding: 2.5mm; border-bottom: .5pt solid #E6E6E6; }
  .num { text-align: right; white-space: nowrap; }
  .totals { width: 52%; margin: 4mm 0 5mm auto; }
  .totals td:first-child { font-weight: 700; }
  .totals .grand td { background: #F3F6F9; color: #0B2545; font-size: 12pt; font-weight: 800; border-top: 2pt solid #C1A27B; }
  .banking-card { background: #F3F6F9; border: 1pt solid #0B2545; border-left: 3pt solid #C1A27B; padding: 3mm; page-break-inside: avoid; }
  .banking-card-title, .banking-key-label, .transfer-ref-label { color: #0B2545; font-size: 7pt; font-weight: 800; text-transform: uppercase; letter-spacing: .06em; }
  .banking-holder { margin: 1mm 0 2mm; }
  .banking-keys { display: flex; gap: 3mm; }
  .banking-key { background: white; border: .5pt solid #C9D3DD; padding: 2mm; }
  .banking-key-iban { width: 68%; }
  .banking-key-bic { flex: 1; }
  .banking-key-value { color: #B23A48; font-family: "Courier New", monospace; font-size: 11pt; font-weight: 700; white-space: nowrap; }
  .banking-key-missing { color: #7E7F83; font-size: 8pt; font-style: italic; }
  .transfer-ref-box { margin-top: 2mm; padding: 2mm; background: #EDF4FF; border-left: 3pt solid #1D4ED8; }
  .transfer-ref-value { color: #1E3A8A; font-family: "Courier New", monospace; font-size: 10pt; font-weight: 700; }
  .attestation { margin-top: 5mm; padding: 3mm; border: .75pt solid #C9D3DD; line-height: 1.5; }
</style>
</head>
<body>
  <div class="header">${companyLogo}${orderLogo}</div>
  <h1>Certificat de paiement fournisseur — paiement direct client</h1>
  <div class="reference">Référence <strong>${escapeHtml(certificat.certificateRef)}</strong> — ${formatDateFr(certificat.dateIssued)}</div>
  <div class="parties">
    <div class="party">
      <div class="label">Projet / maître d'ouvrage</div>
      <div class="name">${escapeHtml(project.name)}</div>
      <div class="detail">${escapeHtml(project.clientName)}</div>
      ${clientAddress}
    </div>
    <div class="party">
      <div class="label">Fournisseur bénéficiaire</div>
      <div class="name">${escapeHtml(supplier.name)}</div>
      <div class="detail">SIRET ${escapeHtml(supplier.siret ?? "non communiqué")}</div>
      <div class="detail">${supplierAddress || "Adresse non communiquée"}</div>
      ${supplierContact.length > 0 ? `<div class="detail">${supplierContact.map(escapeHtml).join(" — ")}</div>` : ""}
    </div>
  </div>
  <h2>Factures justificatives du paiement direct</h2>
  <table>
    <thead><tr><th>Facture fournisseur</th><th>Date</th><th class="num">HT</th><th class="num">TVA</th><th class="num">TTC</th></tr></thead>
    <tbody>${invoiceRows.join("")}</tbody>
  </table>
  <table class="totals">
    <tr><td>Total HT</td><td class="num">${formatCurrencyNoSymbol(certificat.netToPayHt)}</td></tr>
    <tr><td>TVA <span class="detail">(${tvaRate})</span></td><td class="num">${formatCurrencyNoSymbol(certificat.tvaAmount)}</td></tr>
    <tr class="grand"><td>Net à payer TTC</td><td class="num">${formatCurrencyNoSymbol(certificat.netToPayTtc)}</td></tr>
  </table>
  ${banking}
  <div class="attestation">
    Instruction au maître d'ouvrage : régler directement au fournisseur bénéficiaire les seules factures listées ci-dessus, pour un montant total de
    <strong>${formatCurrencyNoSymbol(certificat.netToPayTtc)} TTC</strong>, sur le compte vérifié indiqué et avec la référence de virement fournie.
  </div>
</body>
</html>`;
}

/** Labels shared by page 1 and the appendices for one certificat. */
function describePayment(
  certificat: Certificat,
  contractor: Contractor,
  devisDetails: DevisWithDetails[],
): { currentLabel: string; paymentSummary: string } {
  const codes = devisDetails.map((d) => d.devis.devisCode).join(" + ") || "\u2014";
  const isAcompte = certificat.acompteDevisId != null;
  const acompteDevis = devisDetails.find((d) => d.devis.id === certificat.acompteDevisId)?.devis;
  const percent = isAcompte && acompteDevis ? provenAcomptePercent(acompteDevis, parseFloat(certificat.netToPayHt)) : null;
  const pctText = percent != null ? `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(percent)}% ` : "";
  const currentLabel = isAcompte
    ? `${pctText}Acompte \u00B7 ${codes}`
    : `${certificat.isSolde ? "Final (solde) certificate" : "Progress certificate"} \u00B7 ${codes}`;
  const paymentSummary = `${formatCurrencyNoSymbol(certificat.netToPayTtc)} TTC to ${contractor.name}, for ${codes} only`;
  return { currentLabel, paymentSummary };
}

/** The devis acompte percentage, returned only when it reproduces the
 * certificat's net HT (to the cent) — otherwise no rate is claimed. */
function provenAcomptePercent(d: Devis, netHt: number): number | null {
  if (d.acomptePercent == null) return null;
  const p = parseFloat(d.acomptePercent);
  if (!Number.isFinite(p) || p <= 0) return null;
  return Math.abs(roundCurrency((parseFloat(d.amountHt) * p) / 100) - netHt) <= 0.01 ? p : null;
}

/** Same basis as the deduction resolver: paid (not invoice-applied) deposits
 * on this contractor's non-void Devis, at the amount their deposit
 * certificate actually paid when there is one. */
function paidAcompteHtFor(devisList: Devis[], contractorCerts: Certificat[]): number {
  return roundCurrency(devisList
    .filter((d) => d.status !== "void" && d.signOffStage !== "void" && d.acompteState === "paid")
    .reduce((sum, d) => {
      const depositCert = contractorCerts.find((c) => c.acompteDevisId === d.id && c.status !== "superseded");
      const paid = depositCert ? parseFloat(depositCert.netToPayHt ?? "0") : parseFloat(d.acompteAmountHt ?? "0");
      return sum + (paid || 0);
    }, 0));
}

/**
 * Client explanation of progressive deposit recovery. Shown only when this
 * certificat recovers (or has recovered) part of an opening deposit. The
 * figures line appears only when the persisted recovery reconciles with the
 * deposit paid, so the note can never contradict the payment table.
 * Exported for unit tests.
 */
export function buildDepositRecoveryView(args: { paidHt: number; periodHt: number; cumulativeHt: number }): DepositRecoveryView | null {
  const period = roundCurrency(Number.isFinite(args.periodHt) ? args.periodHt : 0);
  const cumulative = roundCurrency(Number.isFinite(args.cumulativeHt) ? args.cumulativeHt : 0);
  if (period <= 0 && cumulative <= 0) return null;
  const paid = roundCurrency(args.paidHt);
  const before = roundCurrency(cumulative - period);
  const reconciles = paid > 0 && before >= -0.005 && cumulative <= paid + 0.005;
  return reconciles
    ? { figures: { paidHt: paid, recoveredBeforeHt: Math.max(before, 0), thisCertificatHt: period, remainingHt: Math.max(roundCurrency(paid - cumulative), 0) } }
    : { figures: null };
}

function buildCertificatHtml(data: CertificatPdfData): string {
  const {
    certificat, project, contractor, devisDetails, companyLogoBase64, architectsLogoBase64,
    annexeData, retenuePercent, hasBankGuarantee, hasMarche, priorCumulativeRetenue, isAcompte, transferRef,
    paidAcompteHt,
  } = data;

  const netTtc = roundCurrency(parseFloat(certificat.netToPayTtc));
  const netHt = roundCurrency(parseFloat(certificat.netToPayHt));
  const tvaAmount = roundCurrency(parseFloat(certificat.tvaAmount));
  // Task #463/#479 — rate actually applied; documentary blended rates are
  // labelled "taux effectif"; autoliquidation carries the art. 283 mention.
  const tvaRatePercent = parseFloat(certificat.tvaRatePercent ?? "20");
  const tvaAutoliquidation = certificat.tvaAutoliquidation === true;
  const tvaRateLabel = tvaAutoliquidation
    ? "0&nbsp;% (autoliquidation)"
    : certificat.tvaRateSource === "documentary"
      ? `taux effectif ${escapeHtml(String(tvaRatePercent))}&nbsp;%`
      : `${escapeHtml(String(tvaRatePercent))}&nbsp;%`;

  const grossCumulativeHt = roundCurrency(
    parseFloat(certificat.totalWorksHt) + parseFloat(certificat.pvMvAdjustment ?? "0"),
  );
  const cumulativeRetenue = roundCurrency(parseFloat(certificat.retenueGarantie ?? "0"));
  const isSolde = certificat.isSolde === true;
  const retenueReleased = certificat.retenueReleased === true;

  // Footer / title lot: from the certificat's own scope, never another Devis.
  const primaryLot = devisDetails.find((d) => d.lot)?.lot;
  const compositeRef = `${primaryLot ? `LOT ${primaryLot.lotNumber}` : "LOT"} ${certificat.certificateRef}`;

  const retention: RetentionView = isAcompte
    ? { mode: "acompte", ratePercent: null, thisCertificat: 0, cumulative: 0, explainText: "" }
    : {
        mode: hasBankGuarantee ? "bank_guarantee" : hasMarche ? "marche" : "no_marche",
        ratePercent: hasBankGuarantee ? 0 : hasMarche ? retenuePercent : null,
        thisCertificat: priorCumulativeRetenue == null || retenueReleased
          ? null
          : roundCurrency(cumulativeRetenue - priorCumulativeRetenue),
        cumulative: cumulativeRetenue,
        explainText: escapeHtml(buildRetenueExplainText({
          retenuePercent, hasBankGuarantee, grossCumulativeHt, cumulativeRetenue, isSolde, retenueReleased,
        })),
      };

  const acompteDevis = isAcompte ? devisDetails.find((d) => d.devis.id === certificat.acompteDevisId)?.devis ?? null : null;
  const contractorAddress = [contractor.address, [contractor.postcode, contractor.town].filter(Boolean).join(" ")]
    .filter((s): s is string => Boolean(s)).join(" \u00B7 ");

  const page: PaymentPageModel = {
    certificateRef: certificat.certificateRef,
    dateIssued: formatDateFr(certificat.dateIssued),
    projectName: project.name,
    projectCode: project.code,
    clientName: project.clientName,
    clientAddress: project.clientAddress,
    contractorName: contractor.name,
    contractorAddress: contractorAddress || null,
    contractorSiret: contractor.siret,
    banking: {
      holder: contractor.accountHolderName || contractor.name,
      bankName: contractor.bankName,
      iban: contractor.iban ?? "",
      bic: contractor.bic,
    },
    companyLogo: companyLogoBase64,
    architectsLogo: architectsLogoBase64,
    isAcompte,
    isSolde,
    retenueReleased,
    retenueReleaseAmount: roundCurrency(parseFloat(certificat.retenueReleaseAmount ?? "0")),
    retenueReleaseDate: certificat.retenueReleaseDate ? formatDateFr(certificat.retenueReleaseDate) : null,
    retenueReleaseReason: certificat.retenueReleaseReason,
    netHt,
    tvaAmount,
    netTtc,
    tvaRateLabel,
    tvaAutoliquidation,
    amountInWords: numberToEnglishWords(netTtc),
    transferRef,
    scope: devisDetails.map((dd) => ({
      devisCode: dd.devis.devisCode,
      title: dd.devis.descriptionFr || dd.devis.descriptionUk || "\u2014",
      translation: dd.devis.descriptionFr && dd.devis.descriptionUk && dd.devis.descriptionUk !== dd.devis.descriptionFr
        ? dd.devis.descriptionUk : null,
      lotLabel: lotLabelOf(dd.lot),
      amountHt: roundCurrency(parseFloat(dd.devis.amountHt)),
      amountTtc: roundCurrency(parseFloat(dd.devis.amountTtc)),
      commitment: commitmentOf(dd.devis),
      invoiceNumbers: dd.invoices.map((inv) => inv.invoiceNumber),
    })),
    acompte: acompteDevis
      ? { percent: provenAcomptePercent(acompteDevis, netHt), devisHt: roundCurrency(parseFloat(acompteDevis.amountHt)) }
      : null,
    waterfall: {
      grossCumulativeHt,
      cumulativeProrata: roundCurrency(parseFloat(certificat.cumulativeProrataDeduction ?? "0")),
      periodAcompteRecoupment: roundCurrency(parseFloat(certificat.periodAcompteRecoupment ?? "0")),
      cumulativeAcompteRecoupment: roundCurrency(parseFloat(certificat.cumulativeAcompteRecoupment ?? "0")),
      previousPaymentsHt: roundCurrency(parseFloat(certificat.previousPayments ?? "0")),
    },
    depositRecovery: isAcompte ? null : buildDepositRecoveryView({
      paidHt: paidAcompteHt,
      periodHt: parseFloat(certificat.periodAcompteRecoupment ?? "0"),
      cumulativeHt: parseFloat(certificat.cumulativeAcompteRecoupment ?? "0"),
    }),
    retention,
  };

  const projectLabel = `${project.name} \u00B7 ${project.code}`;
  const lh = { certificateRef: certificat.certificateRef, dateIssued: page.dateIssued, projectCode: project.code, companyLogo: companyLogoBase64 };
  const appendices = annexeData
    ? renderAppendixA(annexeData.record, lh) + renderAppendixB(annexeData.projectSummary, {
        certificateRef: certificat.certificateRef,
        contractorName: contractor.name,
        paymentSummary: paymentSummaryText(page),
        projectLabel: project.name,
      }, lh)
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(compositeRef)} \u2014 Certificat de Paiement</title>
<style>${certificatCss({ projectLabel, certificateRef: certificat.certificateRef })}</style>
</head>
<body>
${renderPaymentPage(page)}
${appendices}
</body>
</html>`;
}


export async function buildCertificatPreviewHtml(opts?: { isAcompte?: boolean }): Promise<string> {
  const isAcompte = opts?.isAcompte ?? false;
  const [companyLogoBase64, architectsLogoBase64] = await Promise.all([
    loadLogoAsBase64("company_logo"),
    loadLogoAsBase64("architects_order_logo"),
  ]);

  const now = new Date();
  const sampleDate = new Date(now.getFullYear(), now.getMonth(), 15);

  const project: Project = {
    id: -1,
    name: "Villa Exemple",
    code: "VEX-2026",
    clientName: "M. et Mme EXEMPLE",
    clientAddress: "12 Avenue des Mimosas, 34480 Cabrerolles",
    siteAddress: "Chemin du Vignoble, 34480 Cabrerolles",
    status: "active",
    feePercentage: "10.00",
    feeType: "percentage",
    conceptionFee: null,
    planningFee: null,
    prorataPercentage: "0.00",
    hasMarche: false,
    archidocId: null,
    archidocClients: null,
    lastSyncedAt: null,
    archivedAt: null,
    clientContactName: null,
    clientContactEmail: null,
    driveFolderId: null,
    pennylaneCustomerId: null,
    createdAt: now,
    updatedAt: now,
  };

  const contractor: Contractor = {
    id: -1,
    name: "ENTREPRISE EXEMPLE BTP",
    siret: "12345678900012",
    address: "5 Rue du Commerce, 34000 Montpellier",
    email: "contact@exemple-btp.fr",
    phone: "04 67 00 00 00",
    notes: null,
    archidocId: null,
    archidocPartnerType: null,
    contactName: "Jean DUPONT",
    contactJobTitle: "Gérant",
    contactMobile: "06 12 34 56 78",
    town: "Montpellier",
    postcode: "34000",
    website: null,
    insuranceStatus: "valid",
    decennaleInsurer: null,
    decennalePolicyNumber: null,
    decennaleEndDate: null,
    rcProInsurer: null,
    rcProPolicyNumber: null,
    rcProEndDate: null,
    specialConditions: null,
    accountHolderName: "ENTREPRISE EXEMPLE BTP",
    iban: "FR7630006000011234567890189",
    bic: "BNPAFRPP",
    bankName: "BNP Paribas",
    ribDocumentUrl: null,
    ribDocumentName: null,
    bankingVerifiedAt: now,
    bankingVerifiedBy: "architrak-sample",
    bankingAiExtractedData: null,
    defaultTvaRatePercent: null,
    defaultTvaAutoliquidation: false,
    archidocOrphanedAt: null,
    createdAt: now,
  };

  const lot: Lot = {
    id: -1,
    projectId: -1,
    lotNumber: "03",
    descriptionFr: "Maçonnerie - Gros œuvre",
    descriptionUk: "Masonry - Structural works",
    driveFolderId: null,
    createdAt: now,
  };

  const devisRecord: Devis = {
    id: -1,
    projectId: -1,
    contractorId: -1,
    lotId: -1,
    marcheId: null,
    notes: null,
    archisignPinnedPdfStorageKey: null,
    signedPdfArchisignEnvelopeId: null,
    signedOffVia: null,
    manualSignoffAt: null,
    manualSignoffBy: null,
    manualSignoffNote: null,
    manualSignoffExternalRef: null,
    closureState: "open",
    closedAt: null,
    closedByUserId: null,
    closureMarcheId: null,
    closureProjectId: null,
    closureContractorId: null,
    closureReceptionDate: null,
    devisCode: "DEV-2026-014",
    devisNumber: "2026-014",
    ref2: null,
    descriptionFr: "Travaux de maçonnerie - extension",
    descriptionUk: "Masonry works - extension",
    amountHt: "24500.00",
    amountTtc: "29400.00",
    feePercentageOverride: null,
    invoicingMode: "mode_a",
    status: "approved",
    accountingState: "active",
    signOffStage: "client_signed_off",
    voidReason: null,
    dateSent: null,
    dateSigned: null,
    pvmvRef: null,
    pdfStorageKey: null,
    pdfFileName: null,
    validationWarnings: null,
    aiExtractedData: null,
    aiConfidence: null,
    acompteRequired: false,
    acomptePercent: null,
    acompteAmountHt: null,
    acompteTrigger: null,
    acompteState: "none",
    acompteInvoiceId: null,
    acomptePaidAt: null,
    acomptePaidVia: null,
    allowProgressBeforeAcompte: false,
    archidocDqeExportId: null,
    archisignEnvelopeId: null,
    archisignAccessUrl: null,
    archisignAccessUrlInvalidatedAt: null,
    archisignEnvelopeStatus: null,
    archisignEnvelopeExpiresAt: null,
    archisignOtpDestination: null,
    archisignSignerMessage: null,
    archisignSubjectDriftAt: null,
    archisignBodyDriftAt: null,
    identityVerification: null,
    signedPdfFetchUrlSnapshot: null,
    signedPdfStorageKey: null,
    signedPdfRetryAttempts: 0,
    signedPdfNextAttemptAt: null,
    signedPdfLastError: null,
    lotCatalogId: null,
    lotRefText: null,
    lotSequence: null,
    driveFileId: null,
    driveWebViewLink: null,
    driveUploadedAt: null,
    extractedIban: null,
    extractedBic: null,
    sourcePlanningRevisionId: null,
    sourceIntakeDocumentId: null,
    manualIntakeReviewRequired: false,
    manualIntakeReviewedAt: null,
    manualIntakeReviewedByUserId: null,
    createdAt: now,
    updatedAt: now,
  };

  const invoice: Invoice = {
    id: -1,
    devisId: -1,
    contractorId: -1,
    projectId: -1,
    sourceIntakeDocumentId: null,
    invoiceNumber: "FAC-2026-038",
    amountHt: "12000.00",
    tvaAmount: "2400.00",
    amountTtc: "14400.00",
    dateIssued: sampleDate.toISOString().slice(0, 10),
    dateSent: null,
    datePaid: null,
    status: "pending",
    pdfPath: null,
    notes: null,
    validationWarnings: null,
    aiExtractedData: null,
    aiConfidence: null,
    driveFileId: null,
    driveWebViewLink: null,
    driveUploadedAt: null,
    extractedIban: null,
    extractedBic: null,
    manualIntakeReviewRequired: false,
    manualIntakeReviewedAt: null,
    manualIntakeReviewedByUserId: null,
    createdAt: now,
  };

  const certificat: Certificat = {
    id: -1,
    projectId: -1,
    contractorId: -1,
    certificateTrack: "contractor_works",
    acompteDevisId: isAcompte ? -2 : null,
    // Task #566 — PV-gate override audit fields (unused by the sample).
    pvOverrideReason: null,
    pvOverrideByUserId: null,
    pvOverrideAt: null,
    manualExceptionReason: null,
    manualExceptionByUserId: null,
    manualExceptionAt: null,
    cumulativeAcompteRecoupment: "0.00",
    periodAcompteRecoupment: "0.00",
    tvaRateSource: "default",
    tvaEvidenceKind: "legacy",
    tvaEvidenceDevisId: null,
    certificateRef: "CP-2026-007",
    dateIssued: sampleDate.toISOString().slice(0, 10),
    totalWorksHt: "24500.00",
    pvMvAdjustment: "0.00",
    previousPayments: "12000.00",
    retenueGarantie: "0.00",
    cumulativeProrataDeduction: "0.00",
    periodProrataDeduction: "0.00",
    netToPayHt: "12500.00",
    tvaRatePercent: "20.00",
    tvaAutoliquidation: false,
    tvaAmount: "2500.00",
    netToPayTtc: "15000.00",
    isSolde: false,
    retenueReleased: false,
    retenueReleaseAmount: "0.00",
    retenueReleaseReason: null,
    retenueReleaseDate: null,
    status: "draft",
    notes: null,
    driveFileId: null,
    driveWebViewLink: null,
    driveUploadedAt: null,
    pdfStorageKey: null,
    pdfFileName: null,
    issuedAt: null,
    issuanceSnapshot: null,
    version: 1,
    reissuedFromCertificatId: null,
    paymentTransferRef: null,
    createdAt: now,
  };

  // Acompte sample: a 30% opening deposit on the signed sample Devis, before
  // any invoice — the same shape an issued acompte certificat has.
  const sampleCertificat: Certificat = isAcompte
    ? {
        ...certificat,
        acompteDevisId: devisRecord.id,
        totalWorksHt: "0.00",
        previousPayments: "0.00",
        netToPayHt: "7350.00",
        tvaAmount: "1470.00",
        netToPayTtc: "8820.00",
      }
    : { ...certificat, retenueGarantie: "1125.00", totalWorksHt: "22500.00", previousPayments: "9500.00", netToPayHt: "11875.00", tvaAmount: "2375.00", netToPayTtc: "14250.00" };
  const sampleDevis: Devis = isAcompte ? { ...devisRecord, acomptePercent: "30.00", acompteRequired: true } : devisRecord;
  const pendingDevis: Devis = {
    ...devisRecord,
    id: -3,
    devisCode: "DEV-2026-019",
    descriptionFr: "Murets de clôture",
    descriptionUk: "Boundary walls",
    amountHt: "6200.00",
    amountTtc: "7440.00",
    status: "pending",
    signOffStage: "sent_to_client",
  };

  const devisDetails: DevisWithDetails[] = isAcompte
    ? [{ devis: sampleDevis, lot, invoices: [], invoicedTtc: 0 }]
    : [{ devis: sampleDevis, lot, invoices: [invoice], invoicedTtc: 14400 }];
  const { currentLabel, paymentSummary } = describePayment(sampleCertificat, contractor, devisDetails);
  const previousDate = new Date(now.getFullYear(), now.getMonth() - 2, 10).toISOString().slice(0, 10);
  const previousCertificats = isAcompte
    ? []
    : [{ certificateRef: "CP-2026-005", dateIssued: formatDateFr(previousDate), amountHt: 9500, amountTtc: 11400 }];
  const currentHt = parseFloat(sampleCertificat.netToPayHt);
  const currentTtc = parseFloat(sampleCertificat.netToPayTtc);
  const authorisedHt = roundCurrency(previousCertificats.reduce((s, c) => s + c.amountHt, 0) + currentHt);
  const authorisedTtc = roundCurrency(previousCertificats.reduce((s, c) => s + c.amountTtc, 0) + currentTtc);

  const annexeData: AnnexeData = {
    record: {
      certificateRef: sampleCertificat.certificateRef,
      contractorName: contractor.name,
      paymentSummary,
      signed: [{
        devisCode: sampleDevis.devisCode,
        lotLabel: lotLabelOf(lot),
        description: sampleDevis.descriptionFr ?? "\u2014",
        avenants: [],
        adjustedHt: 24500,
        adjustedTtc: 29400,
        isSubject: true,
      }],
      signedTotalHt: 24500,
      signedTotalTtc: 29400,
      previousCertificats,
      current: {
        certificateRef: sampleCertificat.certificateRef,
        dateIssued: formatDateFr(sampleCertificat.dateIssued),
        label: currentLabel,
        amountHt: currentHt,
        amountTtc: currentTtc,
      },
      authorisedHt,
      authorisedTtc,
      remainingHt: roundCurrency(24500 - authorisedHt),
      invoiceRecords: [{
        devisCode: sampleDevis.devisCode,
        isSubject: true,
        preInvoiceAcompte: isAcompte,
        invoices: isAcompte ? [] : [{ invoiceNumber: invoice.invoiceNumber, dateIssued: formatDateFr(invoice.dateIssued), amountTtc: 14400, inThisCertificat: true }],
      }],
      pending: [{
        devisCode: pendingDevis.devisCode,
        lotLabel: lotLabelOf(lot),
        description: pendingDevis.descriptionUk ?? "\u2014",
        amountHt: 6200,
        amountTtc: 7440,
        invoicedTtc: 0,
      }],
    },
    projectSummary: {
      rows: [
        { devisCode: "DEV-2026-014", description: contractor.name, adjustedHt: 24500, certifiedHt: authorisedHt, resteARealiser: roundCurrency(24500 - authorisedHt) },
        { devisCode: "DEV-2026-021", description: "COUVERTURE DU SUD", adjustedHt: 18200, certifiedHt: 9100, resteARealiser: 9100 },
        { devisCode: "DEV-2026-025 + DEV-2026-026", description: "ÉLEC SERVICES", adjustedHt: 12800, certifiedHt: 0, resteARealiser: 12800 },
      ],
      totalContractedHt: 55500,
      totalContractedTtc: 66600,
      totalCertifiedHt: roundCurrency(authorisedHt + 9100),
      totalCertifiedTtc: roundCurrency(authorisedTtc + 10920),
      totalResteARealiser: roundCurrency(55500 - authorisedHt - 9100),
      totalResteARealiserTtc: roundCurrency(66600 - authorisedTtc - 10920),
      excludedRows: [{
        devisCode: `${contractor.name} \u00B7 ${pendingDevis.devisCode}`,
        commitmentStatus: "unsigned",
        adjustedHt: 6200,
        adjustedTtc: 7440,
        certifiedHt: 0,
        certifiedTtc: 0,
        hasFinancialEvidence: false,
      }],
      externalOverview: {
        entries: [{ id: -1, reference: "VEX.HIST.TERRASSEMENT", description: "Earthworks completed before ArchiTrak", amountHt: "8000.00", amountTtc: "9600.00", companyName: "TERRASSEMENTS OCCITANS", lot: null, completionDate: null }],
        totalExternalHt: 8000,
        totalExternalTtc: 9600,
        totalCombinedCostHt: 63500,
        totalCombinedCostTtc: 76200,
      },
    },
  };

  return buildCertificatHtml({
    certificat: sampleCertificat,
    project,
    contractor,
    devisDetails,
    companyLogoBase64,
    architectsLogoBase64,
    annexeData,
    retenuePercent: 5,
    hasBankGuarantee: false,
    hasMarche: true,
    priorCumulativeRetenue: isAcompte ? 0 : 500,
    isAcompte,
    // Task #627 — sample reference for the design preview.
    transferRef: isAcompte
      ? "VEX-2026 CP-2026-007 / DEV-2026-014"
      : "VEX-2026 CP-2026-007 / F-2026-138",
    paidAcompteHt: 0,
  });
}

export function buildCertificatEmailBody(data: { certificat: Certificat; project: Project; contractor: Contractor }): string {
  const { certificat, project, contractor } = data;
  if (certificat.certificateTrack === "supplier_direct_payment") {
    const issuance =
      certificat.issuanceSnapshot &&
      typeof certificat.issuanceSnapshot === "object"
        ? certificat.issuanceSnapshot as {
            supplierDirectPayment?: {
              readiness?: {
                supplier?: { name?: string };
              };
              sources?: {
                invoices?: Array<{ invoiceNumber?: string }>;
              };
              presentation?: SupplierDirectPaymentPresentation;
              paymentTransferRef?: string | null;
            };
          }
        : null;
    const presentation =
      issuance?.supplierDirectPayment?.presentation;
    const supplier =
      presentation?.supplier.name ??
      issuance?.supplierDirectPayment?.readiness?.supplier?.name;
    const invoiceNumbers =
      presentation?.invoices
        ?.map((invoice) => invoice.invoiceNumber)
        .filter((value): value is string => Boolean(value)) ??
      issuance?.supplierDirectPayment?.sources?.invoices
        ?.map((invoice) => invoice.invoiceNumber)
        .filter((value): value is string => Boolean(value)) ?? [];
    const transferRef =
      certificat.paymentTransferRef ??
      issuance?.supplierDirectPayment?.paymentTransferRef ??
      null;
    if (!supplier || invoiceNumbers.length === 0) {
      throw new Error(
        `Le snapshot d'émission fournisseur ${certificat.certificateRef} est incomplet.`,
      );
    }
    if (!presentation) {
      throw new Error(
        `La présentation figée du certificat fournisseur ${certificat.certificateRef} est absente.`,
      );
    }
    return `Dear Client,

Please find attached supplier direct-payment certificate no. ${certificat.certificateRef} for project "${presentation.project.name}" (${presentation.project.code ?? ""}).

This payment instruction is issued in favour of supplier ${supplier} and covers only supplier invoice${invoiceNumbers.length > 1 ? "s" : ""} ${invoiceNumbers.join(", ")}.

Amount payable HT: ${formatCurrency(certificat.netToPayHt)}
TVA: ${formatCurrency(certificat.tvaAmount)}
Amount payable TTC: ${formatCurrency(certificat.netToPayTtc)}
${transferRef ? `Bank transfer reference: ${transferRef}\n` : ""}
Please arrange direct payment using the verified bank details shown in the sealed certificate and attached supplier RIB.

Kind regards,
SAS Architects-France`;
  }
  return `Dear Client,

Please find attached Certificat de Paiement no. ${certificat.certificateRef} for project "${project.name}" (${project.code}).

This certificat covers the works carried out by the contractor ${contractor.name}.

Net amount payable TTC: ${formatCurrency(certificat.netToPayTtc)}

We kindly ask you to arrange payment at your earliest convenience.

Kind regards,
SAS Architects-France`;
}
