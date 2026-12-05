/**
 * Read-only "To certify" projection (docs/payment-workflow-audit.md §4).
 *
 * Every open request for money — deposit, invoice, situation (as its own
 * invoice or with a separate invoice), supplier invoice — is projected into
 * exactly one PaymentClaim. Nothing is written; eligibility mirrors the
 * existing authorities:
 *   - deriveCertificatFromInvoices (server/services/certificat-from-invoices.service.ts)
 *   - resolveCertificateCreationOptions (client CertificateCreationRouter)
 *   - recordSituationAsInvoice (server/services/situation-invoice.service.ts)
 * If any of those rules change, change them here too; the parity tests in
 * server/services/__tests__/payment-claims.service.test.ts pin the cases.
 *
 * "Final" is not detectable from invoice data today (solde is chosen on the
 * certificate), so invoice/situation claims are typed "progress".
 */
import { and, inArray, isNull, ne, eq } from "drizzle-orm";
import { db } from "../db";
import {
  certificatSources,
  certificats,
  contractors,
  devis as devisTable,
  invoices as invoicesTable,
  projects,
  situations as situationsTable,
  type Contractor,
  type Devis,
  type Invoice,
  type Project,
  type Situation,
} from "@shared/schema";
import { invoiceRequestConflict } from "@shared/invoice-request-guard";
import { unappliedExtractedDeposit } from "@shared/deposit-terms";
import { checkInvoiceSetTvaCompatibility, computeSupplierDirectPaymentTotals } from "@shared/financial-utils";
import { isSupplierDirectPaymentAllowedForProject } from "./supplier-certificate-rollout.service";
import type {
  PaymentClaim,
  PaymentClaimGroup,
  PaymentClaimMissing,
  PaymentClaimMissingCode,
  PaymentClaimsResponse,
  PaymentClaimType,
} from "@shared/payment-claims";

export type ClaimProject = Pick<Project, "id" | "name" | "code">;
export type ClaimContractor = Pick<Contractor, "id" | "name" | "archidocPartnerType">;
export type ClaimDevis = Pick<
  Devis,
  | "id" | "projectId" | "contractorId" | "devisCode" | "devisNumber" | "amountHt" | "status"
  | "signOffStage" | "acompteRequired" | "acomptePercent" | "acompteAmountHt" | "acompteState"
  | "acompteInvoiceId" | "aiExtractedData"
>;
export type ClaimInvoice = Pick<
  Invoice,
  | "id" | "devisId" | "contractorId" | "projectId" | "invoiceNumber" | "amountHt" | "tvaAmount"
  | "amountTtc" | "dateIssued" | "datePaid" | "status" | "aiExtractedData" | "manualIntakeReviewRequired"
>;
export type ClaimSituation = Pick<
  Situation,
  | "id" | "devisId" | "invoiceId" | "situationNumber" | "dateIssued" | "cumulativeHt" | "previousHt"
  | "netHt" | "netToPayTtc" | "status"
>;

export interface PaymentClaimsInput {
  /** Non-archived projects in scope. Records of other projects are ignored. */
  projects: ClaimProject[];
  contractors: ClaimContractor[];
  devis: ClaimDevis[];
  invoices: ClaimInvoice[];
  situations: ClaimSituation[];
  /** Sources of non-superseded certificats. */
  liveSources: Array<{ invoiceId: number | null; situationId: number | null }>;
  /** devis ids with a non-superseded no-invoice deposit certificat. */
  liveDepositDevisIds: number[];
  /** Projects where supplier direct payment is switched on (rollout allowlist). */
  supplierAllowedProjectIds: number[];
}

const MESSAGES: Record<PaymentClaimMissingCode, string> = {
  INVOICE_TO_APPROVE: "Check and approve the invoice.",
  INVOICE_MANUAL_REVIEW: "This invoice needs its manual review before approval.",
  INVOICE_REQUEST_CONFLICT: "The deposit wording on this invoice must be resolved.",
  NO_CLAIM_AMOUNT: "Nothing new is claimed for this period.",
  SITUATION_TO_CONFIRM: "Review and confirm the situation lines.",
  SITUATION_INVOICE_CHOICE: "Choose: the situation is the invoice, or link the separate invoice.",
  SUPPLIER_SITUATION_NOT_ALLOWED: "Supplier direct payment accepts plain invoices only.",
  SUPPLIER_ROLLOUT_BLOCKED: "Supplier direct payment is not switched on for this project yet.",
  SUPPLIER_AMOUNTS_INVALID: "The invoice HT, TVA and TTC amounts do not add up.",
  DEPOSIT_AMOUNT_MISSING: "Set the deposit amount or percentage on the Devis.",
  DEPOSIT_INVOICE_TO_APPROVE: "Check and approve the deposit invoice.",
  DEPOSIT_INVOICE_UNUSABLE: "The linked deposit invoice cannot be certified (void, rejected or paid).",
  DEPOSIT_NOT_SET_UP: "The Devis asks for a deposit that has not been set up yet.",
};

function miss(code: PaymentClaimMissingCode): PaymentClaimMissing {
  return { code, message: MESSAGES[code] };
}

function money(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

function isVoidDevis(d: ClaimDevis): boolean {
  return d.status === "void" || d.signOffStage === "void";
}

function documentType(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const value = (data as Record<string, unknown>).documentType;
  return typeof value === "string" ? value : null;
}

const OPEN_INVOICE_STATUSES = new Set(["draft", "pending", "approved"]);

function devisLabel(d: ClaimDevis): string {
  return d.devisNumber ? `${d.devisCode} · ${d.devisNumber}` : d.devisCode;
}

function invoiceHref(projectId: number, invoiceId: number): string {
  return `/projets/${projectId}?tab=payments&view=factures&invoice=${invoiceId}`;
}

function devisHref(projectId: number, devisId: number): string {
  return `/projets/${projectId}?tab=quotations&view=devis&devis=${devisId}`;
}

function depositAmountHt(d: ClaimDevis): number | null {
  if (d.acompteAmountHt != null && Number(d.acompteAmountHt) > 0) return Number(d.acompteAmountHt);
  const pct = d.acomptePercent != null ? Number(d.acomptePercent) : null;
  if (pct != null && pct > 0 && Number(d.amountHt) > 0) return Math.round(Number(d.amountHt) * pct) / 100;
  return null;
}

/** Pure projection: one claim per open request for money; certified ones are omitted. */
export function projectPaymentClaims(input: PaymentClaimsInput): PaymentClaimsResponse {
  const projectById = new Map(input.projects.map((p) => [p.id, p]));
  const contractorById = new Map(input.contractors.map((c) => [c.id, c]));
  const devisById = new Map(input.devis.map((d) => [d.id, d]));
  const invoiceById = new Map(input.invoices.map((i) => [i.id, i]));
  const certifiedInvoiceIds = new Set(input.liveSources.flatMap((s) => (s.invoiceId != null ? [s.invoiceId] : [])));
  const certifiedSituationIds = new Set(input.liveSources.flatMap((s) => (s.situationId != null ? [s.situationId] : [])));
  const liveDepositDevis = new Set(input.liveDepositDevisIds);
  const situationByInvoice = new Map<number, ClaimSituation>();
  for (const s of input.situations) if (s.invoiceId != null) situationByInvoice.set(s.invoiceId, s);

  const supplierAllowed = new Set(input.supplierAllowedProjectIds);
  const claims: PaymentClaim[] = [];
  // Documentary HT/TTC of each invoice claim: TVA compatibility is judged on
  // the invoice's own pair, exactly as the certificate derivation does.
  const invoiceAmounts = new Map<string, { amountHt: string; amountTtc: string }>();

  // Invoice claims belong to the invoice's own contractor (a quotation may be
  // reassigned without its invoices), exactly as the certificate derivation groups them.
  function base(d: ClaimDevis, contractorId: number = d.contractorId) {
    const project = projectById.get(d.projectId);
    const contractor = contractorById.get(contractorId);
    if (!project) return null;
    return {
      projectId: project.id,
      projectName: project.name,
      projectCode: project.code,
      contractorId,
      contractorName: contractor?.name ?? "Unknown contractor",
      devisId: d.id,
      devisLabel: devisLabel(d),
      isSupplier: contractor?.archidocPartnerType === "supplier",
    };
  }

  // Deposits — mirrors resolveCertificateCreationOptions.
  for (const d of input.devis) {
    const b = base(d);
    if (!b || isVoidDevis(d) || liveDepositDevis.has(d.id)) continue;
    const signed = d.signOffStage === "client_signed_off";
    if (!signed) continue;
    const { isSupplier: _supplier, ...common } = b;
    void _supplier;
    const amount = depositAmountHt(d);
    if (d.acompteState === "pending") {
      const missing = amount == null ? [miss("DEPOSIT_AMOUNT_MISSING")] : [];
      claims.push({
        ...common, key: `deposit:${d.id}`, source: "deposit", sourceId: d.id, type: "deposit",
        status: missing.length ? "to_check" : "checked",
        documentLabel: "Deposit (no invoice)", dateIssued: null,
        amountHt: amount != null ? money(amount) : null, amountTtc: null,
        missing, href: devisHref(b.projectId, d.id),
      });
      continue;
    }
    if (d.acompteState === "invoiced" && d.acompteInvoiceId != null) {
      const inv = invoiceById.get(d.acompteInvoiceId);
      if (inv && certifiedInvoiceIds.has(inv.id)) continue;
      const missing: PaymentClaimMissing[] = [];
      if (!inv || !OPEN_INVOICE_STATUSES.has(inv.status) || inv.datePaid != null) {
        missing.push(miss("DEPOSIT_INVOICE_UNUSABLE"));
      } else {
        if (inv.status !== "approved") missing.push(miss("DEPOSIT_INVOICE_TO_APPROVE"));
        if (inv.manualIntakeReviewRequired && inv.status !== "approved") missing.push(miss("INVOICE_MANUAL_REVIEW"));
        if (invoiceRequestConflict(inv)) missing.push(miss("INVOICE_REQUEST_CONFLICT"));
      }
      claims.push({
        ...common, key: `deposit:${d.id}`, source: "deposit", sourceId: d.id, type: "deposit",
        status: missing.length ? "to_check" : "checked",
        documentLabel: inv ? `Deposit invoice ${inv.invoiceNumber}` : "Deposit invoice",
        dateIssued: inv?.dateIssued ?? null,
        amountHt: inv ? money(Number(inv.amountHt)) : amount != null ? money(amount) : null,
        amountTtc: inv ? money(Number(inv.amountTtc)) : null,
        missing,
        href: inv ? invoiceHref(b.projectId, inv.id) : devisHref(b.projectId, d.id),
      });
      continue;
    }
    if ((d.acompteState === "none" || d.acompteState == null) && unappliedExtractedDeposit(d)) {
      const unapplied = unappliedExtractedDeposit(d);
      claims.push({
        ...common, key: `deposit:${d.id}`, source: "deposit", sourceId: d.id, type: "deposit",
        status: "to_check", documentLabel: "Deposit asked in the Devis", dateIssued: null,
        amountHt: unapplied?.amountHt != null ? money(unapplied.amountHt) : null, amountTtc: null,
        missing: [miss("DEPOSIT_NOT_SET_UP")], href: devisHref(b.projectId, d.id),
      });
    }
  }

  // Invoices (including situation-linked ones) — mirrors deriveCertificatFromInvoices.
  for (const inv of input.invoices) {
    const d = devisById.get(inv.devisId);
    if (!d || isVoidDevis(d)) continue;
    const b = base(d, inv.contractorId);
    if (!b) continue;
    if (d.acompteInvoiceId === inv.id) continue; // handled as the deposit claim
    if (!OPEN_INVOICE_STATUSES.has(inv.status) || inv.datePaid != null) continue;
    if (certifiedInvoiceIds.has(inv.id)) continue;
    const situation = situationByInvoice.get(inv.id) ?? null;
    if (situation && certifiedSituationIds.has(situation.id)) continue;
    const { isSupplier, ...common } = b;
    const missing: PaymentClaimMissing[] = [];
    if (inv.status !== "approved") {
      missing.push(miss("INVOICE_TO_APPROVE"));
      if (inv.manualIntakeReviewRequired) missing.push(miss("INVOICE_MANUAL_REVIEW"));
    }
    if (invoiceRequestConflict(inv)) missing.push(miss("INVOICE_REQUEST_CONFLICT"));
    const periodHt = situation
      ? Math.round((parseFloat(situation.cumulativeHt) - parseFloat(situation.previousHt ?? "0")) * 100) / 100
      : Math.round(parseFloat(inv.amountHt) * 100) / 100;
    if (!isSupplier && (!Number.isFinite(periodHt) || periodHt <= 0)) missing.push(miss("NO_CLAIM_AMOUNT"));
    if (isSupplier) {
      if (!supplierAllowed.has(b.projectId)) missing.push(miss("SUPPLIER_ROLLOUT_BLOCKED"));
      if (situation) missing.push(miss("SUPPLIER_SITUATION_NOT_ALLOWED"));
      if (!computeSupplierDirectPaymentTotals([inv]).ok) missing.push(miss("SUPPLIER_AMOUNTS_INVALID"));
    }
    const type: PaymentClaimType = isSupplier
      ? "supplier"
      : documentType(inv.aiExtractedData) === "acompte" ? "deposit" : "progress";
    invoiceAmounts.set(`invoice:${inv.id}`, { amountHt: inv.amountHt, amountTtc: inv.amountTtc });
    claims.push({
      ...common, key: `invoice:${inv.id}`, source: "invoice", sourceId: inv.id, type,
      status: missing.length ? "to_check" : "checked",
      documentLabel: situation
        ? `Situation n°${situation.situationNumber} · invoice ${inv.invoiceNumber}`
        : `Invoice ${inv.invoiceNumber}`,
      dateIssued: inv.dateIssued ?? situation?.dateIssued ?? null,
      amountHt: Number.isFinite(periodHt) ? money(periodHt) : null,
      amountTtc: money(Number(inv.amountTtc)),
      missing, href: invoiceHref(b.projectId, inv.id),
    });
  }

  // Situations still waiting for confirmation or an invoice choice.
  for (const s of input.situations) {
    if (s.invoiceId != null && invoiceById.has(s.invoiceId)) continue; // represented by its invoice
    if (s.invoiceId != null) continue; // invoice outside scope (void/archived) — not certifiable here
    if (certifiedSituationIds.has(s.id)) continue;
    const d = devisById.get(s.devisId);
    if (!d || isVoidDevis(d)) continue;
    const b = base(d);
    if (!b) continue;
    if (!(parseFloat(s.netHt) > 0)) continue; // nothing new claimed this period
    const { isSupplier, ...common } = b;
    const missing = [miss(s.status === "confirmed" ? "SITUATION_INVOICE_CHOICE" : "SITUATION_TO_CONFIRM")];
    if (isSupplier) missing.push(miss("SUPPLIER_SITUATION_NOT_ALLOWED"));
    const periodHt = Math.round((parseFloat(s.cumulativeHt) - parseFloat(s.previousHt ?? "0")) * 100) / 100;
    claims.push({
      ...common, key: `situation:${s.id}`, source: "situation", sourceId: s.id,
      type: isSupplier ? "supplier" : "progress", status: "to_check",
      documentLabel: `Situation n°${s.situationNumber}`, dateIssued: s.dateIssued ?? null,
      amountHt: money(periodHt), amountTtc: money(Number(s.netToPayTtc)),
      missing, href: devisHref(b.projectId, d.id),
    });
  }

  return groupClaims(claims, invoiceAmounts);
}

function groupClaims(
  claims: PaymentClaim[],
  invoiceAmounts: ReadonlyMap<string, { amountHt: string; amountTtc: string }>,
): PaymentClaimsResponse {
  const groups = new Map<string, PaymentClaimGroup>();
  for (const c of claims) {
    const key = `${c.projectId}:${c.contractorId}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        key, projectId: c.projectId, projectName: c.projectName, projectCode: c.projectCode,
        contractorId: c.contractorId, contractorName: c.contractorName,
        claims: [], certifiableTogether: [], notes: [],
      };
      groups.set(key, g);
    }
    g.claims.push(c);
  }
  const statusOrder = { to_check: 0, checked: 1, certified: 2 } as const;
  for (const g of Array.from(groups.values())) {
    g.claims.sort((a, b) =>
      statusOrder[a.status] - statusOrder[b.status] ||
      (a.dateIssued ?? "").localeCompare(b.dateIssued ?? "") ||
      a.key.localeCompare(b.key));
    // Deposits always get their own certificate; the rest share one by default.
    const together = g.claims.filter(
      (c) => c.status === "checked" && c.source === "invoice" && c.type !== "deposit",
    );
    if (g.claims.some((c) => c.type === "supplier" && c.status === "checked")) {
      g.notes.push("Supplier bank details are verified against ArchiDoc when the certificate is created.");
    }
    if (together.length > 1) {
      const tva = checkInvoiceSetTvaCompatibility(
        together.map((c) => invoiceAmounts.get(c.key) ?? { amountHt: "0", amountTtc: "0" }),
      );
      if (!tva.ok) {
        g.notes.push("These invoices carry different TVA rates, so they need separate certificates.");
        continue;
      }
    }
    g.certifiableTogether = together.map((c) => c.key);
  }
  const sorted = Array.from(groups.values()).sort((a, b) =>
    a.projectName.localeCompare(b.projectName) || a.contractorName.localeCompare(b.contractorName));
  return {
    groups: sorted,
    totals: {
      toCheck: claims.filter((c) => c.status === "to_check").length,
      checked: claims.filter((c) => c.status === "checked").length,
    },
  };
}

/** Load everything needed for the projection, for one project or all live projects. */
export async function listPaymentClaims(opts: { projectId?: number } = {}): Promise<PaymentClaimsResponse> {
  const projectRows = await db
    .select({ id: projects.id, name: projects.name, code: projects.code, archidocId: projects.archidocId })
    .from(projects)
    .where(opts.projectId != null
      ? and(isNull(projects.archivedAt), eq(projects.id, opts.projectId))
      : isNull(projects.archivedAt));
  const projectIds = projectRows.map((p) => p.id);
  if (projectIds.length === 0) return { groups: [], totals: { toCheck: 0, checked: 0 } };

  const devisRows = await db.select().from(devisTable).where(inArray(devisTable.projectId, projectIds));
  const devisIds = devisRows.map((d) => d.id);
  const [invoiceRows, situationRows, liveCerts] = await Promise.all([
    db.select().from(invoicesTable).where(inArray(invoicesTable.projectId, projectIds)),
    devisIds.length ? db.select().from(situationsTable).where(inArray(situationsTable.devisId, devisIds)) : Promise.resolve([]),
    db.select({ id: certificats.id, acompteDevisId: certificats.acompteDevisId })
      .from(certificats)
      .where(and(inArray(certificats.projectId, projectIds), ne(certificats.status, "superseded"))),
  ]);
  const liveCertIds = liveCerts.map((c) => c.id);
  const liveSources = liveCertIds.length
    ? await db.select({ invoiceId: certificatSources.invoiceId, situationId: certificatSources.situationId })
      .from(certificatSources).where(inArray(certificatSources.certificatId, liveCertIds))
    : [];
  const contractorIds = Array.from(new Set([
    ...devisRows.map((d) => d.contractorId),
    ...invoiceRows.map((i) => i.contractorId),
  ]));
  const contractorRows = contractorIds.length
    ? await db.select({ id: contractors.id, name: contractors.name, archidocPartnerType: contractors.archidocPartnerType })
      .from(contractors).where(inArray(contractors.id, contractorIds))
    : [];

  return projectPaymentClaims({
    projects: projectRows.map(({ id, name, code }) => ({ id, name, code })),
    supplierAllowedProjectIds: projectRows
      .filter((p) => p.archidocId != null && isSupplierDirectPaymentAllowedForProject(p.archidocId))
      .map((p) => p.id),
    contractors: contractorRows,
    devis: devisRows,
    invoices: invoiceRows,
    situations: situationRows,
    liveSources,
    liveDepositDevisIds: liveCerts.flatMap((c) => (c.acompteDevisId != null ? [c.acompteDevisId] : [])),
  });
}
