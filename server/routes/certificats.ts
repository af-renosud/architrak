import type { CertificatDeductionExplanation } from "@shared/certificat-preview";
import { reclassifyDepositPaidAsWorks } from "../services/acompte.service";
import { Router } from "express";
import { requireAuth } from "../auth/middleware";
import { getCertificateInvoiceDescription } from "../services/certificate-invoice-description.service";
import { z } from "zod";
import {
  allocateCertificateRef,
  storage,
  CertificatSourceConflictError,
  type ContractorTvaAuthoritySealGuard,
} from "../storage";
import {
  insertCertificatSchema,
  type Certificat,
  type InsertCertificat,
  type ServerInsertCertificat,
} from "@shared/schema";
import {
  generateCertificatPdf,
  BankingDetailsMissingError,
  BankingMismatchError,
  type SupplierDirectPaymentPresentation,
} from "../communications/certificat-generator";
import { sendCertificat, sendCommunication, CommunicationSendInProgressError } from "../communications/email-sender";
import { requireArchitectInvoiceConfirmation, ArchitectInvoiceError } from "../services/certificat-architect-invoice.service";
import { validateRequest } from "../middleware/validate";
import { rejectClientCertificateReference } from "../middleware/certificate-reference";
import { rejectClientCertificateTva } from "../middleware/certificate-tva";
import {
  resolveCertificatDeductions,
  resolveCertificatDeductionsWithExplanation,
  resolveCertificatTvaDecision,
  SoldeConflictError,
  ReleaseRequiresSoldeError,
  TvaEvidenceRequiredError,
  type ResolvedCertificatTvaDecision,
  type TvaRateSource,
} from "../services/certificat-deductions.service";
import { PvReceptionRequiredError, isPvReceptionApproved } from "../services/pv-reception.service";
import { getDocumentBuffer } from "../storage/object-storage";
import { reconcilePayments } from "../services/certificat-payments.service";
import { getDevisMoneyCoverage } from "../services/devis-money-coverage.service";
import { db } from "../db";
import {
  certificats as certificatsTable,
  certificatSources,
  contractors as contractorsTable,
  devis as devisTable,
  invoices as invoicesTable,
  marches as marchesTable,
  users,
} from "@shared/schema";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import {
  deriveCertificatFromInvoices,
  createCertificatFromInvoices,
  InvoiceStateChangedError,
  DerivationRefusedError,
  SupplierCertificateSourceError,
  shouldPreserveAppliedInvoiceBalance,
  latestPriorProgressCert,
} from "../services/certificat-from-invoices.service";
import {
  assertSupplierPaymentReadiness,
  SupplierPaymentReadinessError,
} from "../services/supplier-payment-readiness.service";
import type { CertificateTrack } from "@shared/supplier-payment-readiness";
import {
  assertSupplierCertificateDispatchValid,
  SupplierCertificateDispatchError,
} from "../services/supplier-certificate-dispatch.service";
import {
  isSupplierDirectPaymentAllowedForProject,
  SUPPLIER_DIRECT_PAYMENT_ROLLOUT_BLOCKED,
} from "../services/supplier-certificate-rollout.service";
import {
  deriveCertificatWorksAmounts,
  priorNetCertifiedThrough,
  type CertificatAmountBasis,
} from "@shared/financial-utils";

const router = Router();
const idParams = z.object({ id: z.coerce.number().int().positive() });
const projectIdParams = z.object({ projectId: z.coerce.number().int().positive() });
const certIdParams = z.object({ certId: z.coerce.number().int().positive() });
router.get("/api/certificats/:certId/late-invoices", requireAuth, validateRequest({ params: certIdParams }), async (req, res, next) => {
  try {
    const sources = await storage.getCertificatSources(Number(req.params.certId));
    const associations = sources.filter(s => s.lateAssociation);
    const actorIds = associations.map(s => Number(s.lateAssociation!.actor)).filter(Number.isSafeInteger);
    const actors = actorIds.length ? await db.select({ id: users.id, firstName: users.firstName, lastName: users.lastName })
      .from(users).where(inArray(users.id, actorIds)) : [];
    res.json(associations.map(s => {
      const association = s.lateAssociation!;
      const actor = actors.find(a => String(a.id) === association.actor);
      return { invoiceId: s.invoiceId, ...association,
        actor: actor ? [actor.firstName, actor.lastName].filter(Boolean).join(" ") || `User ${actor.id}` : `User ${association.actor}` };
    }));
  } catch (error) { next(error); }
});
router.get("/api/certificats/:certId/invoice-description", requireAuth, validateRequest({ params: certIdParams }), async (req, res, next) => {
  try {
    const result = await getCertificateInvoiceDescription(Number(req.params.certId));
    if (!result) return res.status(404).json({ message: "Certificate not found." });
    res.setHeader("Cache-Control", "private, no-store");
    res.json(result);
  } catch (error) { next(error); }
});
const sendCertParams = z.object({
  projectId: z.coerce.number().int().positive(),
  certId: z.coerce.number().int().positive(),
});
const certificateIssueDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return (
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    );
  }, "Invalid certificate issue date");

// Task #243 — `retenueOverride` / `prorataOverride` let an architect force a
// cumulative deduction for edge cases. They are NOT columns: the handler pulls
// them out and feeds them to the deduction resolver, never to storage.
// Drizzle/node-postgres may wrap query failures, leaving the PostgreSQL
// metadata (SQLSTATE `code`, `constraint`) on the error's `cause` chain.
// Walk the chain so unique-violation branching never misses a wrapped error.
function pgErrorInfo(err: unknown): { code?: string; constraint?: string } {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
    const { code, constraint } = current as { code?: string; constraint?: string };
    if (code) return { code, constraint };
    current = (current as { cause?: unknown }).cause;
  }
  return {};
}

function publicCertificatDto(cert: Certificat) {
  const { issuanceSnapshot: _privateIssuanceSnapshot, ...publicFields } =
    cert;
  const supplierPresentation =
    cert.certificateTrack === "supplier_direct_payment" &&
    cert.issuanceSnapshot &&
    typeof cert.issuanceSnapshot === "object"
      ? (
          cert.issuanceSnapshot as {
            supplierDirectPayment?: {
              presentation?: SupplierDirectPaymentPresentation | null;
            };
          }
        ).supplierDirectPayment?.presentation ?? null
      : null;
  const publicSupplierPresentation = supplierPresentation
    ? {
        ...supplierPresentation,
        // Banking values are rendered into the protected certificate PDF, but
        // never returned in browser-visible JSON.
        banking: undefined,
      }
    : null;
  return { ...publicFields, supplierPresentation: publicSupplierPresentation };
}

async function publicCertificatDetailDto(cert: Certificat) {
  const publicFields = publicCertificatDto(cert);
  if (
    cert.tvaEvidenceKind !== "signed_quotation" ||
    cert.tvaEvidenceDevisId == null
  ) {
    return { ...publicFields, tvaEvidenceDevisReference: null };
  }

  const evidenceDevis = await storage.getDevis(cert.tvaEvidenceDevisId);
  const sameProjectDevis =
    evidenceDevis?.projectId === cert.projectId ? evidenceDevis : null;

  return {
    ...publicFields,
    tvaEvidenceDevisReference: sameProjectDevis
      ? sameProjectDevis.devisNumber || sameProjectDevis.devisCode
      : null,
  };
}

async function getExistingCertificatTvaEvidence(
  certificatId: number,
  existing: Pick<
    Certificat,
    | "projectId"
    | "contractorId"
    | "tvaRatePercent"
    | "tvaRateSource"
    | "tvaEvidenceKind"
    | "tvaEvidenceDevisId"
  >,
) {
  const sources = await storage.getCertificatSources(certificatId);
  const invoiceIds = Array.from(
    new Set(
      sources
        .map((source) => source.invoiceId)
        .filter((invoiceId): invoiceId is number => invoiceId != null),
    ),
  );
  const sourceInvoices = await Promise.all(
    invoiceIds.map(async (invoiceId) => {
      const invoice = await storage.getInvoice(invoiceId);
      if (!invoice) {
        throw new Error(
          `Certificat ${certificatId} TVA source invoice ${invoiceId} not found`,
        );
      }
      return invoice;
    }),
  );
  const exactInvoices = sourceInvoices.map((invoice) => ({
    amountHt: invoice.amountHt,
    amountTtc: invoice.amountTtc,
  }));
  const hasExactInvoiceAuthority =
    existing.tvaEvidenceKind === "exact_invoices";
  let documentaryBasisDevis:
    | Pick<NonNullable<Awaited<ReturnType<typeof storage.getDevis>>>, "amountHt" | "amountTtc">
    | undefined;
  let sourceDevis:
    | NonNullable<Awaited<ReturnType<typeof storage.getDevis>>>
    | null = null;
  if (existing.tvaEvidenceDevisId != null) {
    sourceDevis =
      (await storage.getDevis(existing.tvaEvidenceDevisId)) ?? null;
    if (!sourceDevis) {
      throw new Error(
        `Certificat ${certificatId} TVA source devis ${existing.tvaEvidenceDevisId} not found`,
      );
    }
    if (
      sourceDevis.projectId !== existing.projectId ||
      sourceDevis.contractorId !== existing.contractorId
    ) {
      throw new Error(
        `Certificat ${certificatId} TVA source devis identity mismatch`,
      );
    }
    documentaryBasisDevis = {
      amountHt: sourceDevis.amountHt,
      amountTtc: sourceDevis.amountTtc,
    };
  }
  const preservesHistoricalDecision =
    (existing.tvaEvidenceKind === "signed_quotation" &&
      documentaryBasisDevis == null) ||
    existing.tvaEvidenceKind === "legacy";
  const legacySource: Exclude<TvaRateSource, "autoliquidation"> | null =
    preservesHistoricalDecision &&
    existing.tvaRateSource !== "autoliquidation"
      ? (existing.tvaRateSource as Exclude<
          TvaRateSource,
          "autoliquidation"
        >)
      : null;
  return {
    documentaryBasisInvoices: hasExactInvoiceAuthority
      ? exactInvoices
      : legacySource
        ? undefined
        : documentaryBasisDevis
          ? undefined
          : [],
    documentaryBasisDevis,
    sourceDevis,
    sourceInvoices,
    legacyTvaDecision: legacySource
      ? {
          ratePercent: existing.tvaRatePercent,
          source: legacySource,
        }
      : undefined,
  };
}

const deductionOverrideShape = {
  retenueOverride: z.string().optional(),
  prorataOverride: z.string().optional(),
  // Task #464 — explicit retenue de garantie release on the solde
  // certificat. NOT columns: the handler feeds `releaseRetenue` to the
  // resolver (which derives the released state + amount) and stamps the
  // audit reason/date itself. A release REQUIRES a reason.
  releaseRetenue: z.boolean().optional(),
  releaseReason: z.string().trim().min(1).max(500).optional(),
  // Task #464 — solde designation. Routed through the resolver (single
  // non-superseded solde per project+contractor), never written raw.
  isSolde: z.boolean().optional(),
  // Task #566 — audited override of the PV de réception gate (legacy
  // projects). Reason is architect-provided; who/when are server-stamped.
  pvOverrideReason: z.string().trim().min(1).max(500).optional(),
};

// Task #243 — these are SERVER-DERIVED money fields. The server is the sole
// authority: they are recomputed by `resolveCertificatDeductions` on every
// create/update and must NEVER be accepted from the client (a malicious or
// stale PATCH could otherwise move money directly). Omitting them from the
// request schemas makes Zod strip them before they reach storage.
const serverDerivedDeductionFields = {
  retenueGarantie: true,
  cumulativeProrataDeduction: true,
  periodProrataDeduction: true,
  // Task #462 — acompte recoupment amounts are computed from the devis'
  // paid-deposit state + the marché rule; never client-settable.
  cumulativeAcompteRecoupment: true,
  periodAcompteRecoupment: true,
  // Task #463 — the applied TVA rate + autoliquidation flag are resolved
  // from documentary/configuration evidence; the raw columns are never
  // client-settable.
  tvaRatePercent: true,
  tvaAutoliquidation: true,
  // Task #479 — the rate's provenance is derived alongside the rate itself.
  tvaRateSource: true,
  // Task #464 — solde/release state is server-derived: `isSolde` comes back
  // from the resolver (which enforces the single-solde rule) and the release
  // fields are derived from the validated `releaseRetenue`/`releaseReason`
  // request fields, never accepted as raw columns.
  isSolde: true,
  retenueReleased: true,
  retenueReleaseAmount: true,
  retenueReleaseReason: true,
  retenueReleaseDate: true,
  // Task #566 — PV-gate override audit trail: reason arrives through the
  // validated request field above, who/when are server-stamped. The raw
  // columns are never client-settable.
  pvOverrideReason: true,
  pvOverrideByUserId: true,
  pvOverrideAt: true,
  // Task #874 — manual-exception audit trail: the reason arrives through the
  // validated create field, who/when are server-stamped.
  manualExceptionReason: true,
  manualExceptionByUserId: true,
  manualExceptionAt: true,
  netToPayHt: true,
  tvaAmount: true,
  netToPayTtc: true,
} as const;

// Task #457 — closed lifecycle vocabulary for client-settable statuses.
// `superseded` is terminal and written ONLY by the atomic reissue
// transaction, never accepted from a request body.
const clientSettableStatus = z.enum(["draft", "ready", "sent", "paid"]);
const clientCreatableStatus = z.enum(["draft", "ready", "paid"]);

// Task #464 — map the resolver's typed solde-precondition errors onto
// friendly HTTP responses (shared by create + PATCH).
function mapSoldeError(err: unknown): { status: number; body: Record<string, unknown> } | null {
  if (err instanceof PeriodChainOrderError) {
    return {
      status: err.code === "PERIOD_ENTRY_DATE_REQUIRED" ? 400 : 409,
      body: { code: err.code, message: err.message, certificateRef: err.certificateRef },
    };
  }
  if (err instanceof SoldeConflictError) {
    return { status: 409, body: { code: "SOLDE_ALREADY_EXISTS", message: err.message } };
  }
  if (err instanceof ReleaseRequiresSoldeError) {
    return { status: 422, body: { code: "RELEASE_REQUIRES_SOLDE", message: err.message } };
  }
  // Task #566 — final payment gated on the approved PV de réception.
  if (err instanceof PvReceptionRequiredError) {
    return {
      status: 422,
      body: { code: "PV_RECEPTION_REQUIRED", message: err.message, marcheId: err.marcheId, pvStatus: err.pvStatus },
    };
  }
  if (err instanceof TvaEvidenceRequiredError) {
    return {
      status: 422,
      body: { code: err.code, message: err.message },
    };
  }
  return null;
}

function supplierHandoffFailureBody(error: SupplierPaymentReadinessError) {
  const unavailable = error.blockers.includes("handoff_unavailable");
  return {
    code: unavailable
      ? "ARCHIDOC_TEMPORARILY_UNAVAILABLE"
      : "SUPPLIER_NOT_PAYMENT_READY",
    message: unavailable
      ? "ArchiDoc est temporairement indisponible. Aucun certificat n’a été généré avec des coordonnées bancaires non vérifiées."
      : "Les informations de paiement de ce fournisseur ne sont pas encore disponibles dans ArchiDoc. Vérifiez sa fiche fournisseur, puis réessayez.",
  };
}

const certificatAmount = z
  .string()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, "Le montant doit avoir au plus deux décimales.");
const signedCertificatAmount = z
  .string()
  .regex(/^-?\d{1,10}(\.\d{1,2})?$/, "Le montant doit avoir au plus deux décimales.");
const automaticWorksAmountShape = {
  totalWorksAmount: certificatAmount.optional(),
  totalWorksAmountBasis: z.enum(["ht", "ttc"]).optional(),
  // Task #874 — "period": the entered amount is THIS period's works; the
  // server adds it to the latest prior progress certificate's cumulative
  // (the same prior the invoice path uses). "cumulative" (default) keeps
  // the legacy total-works-to-date entry.
  totalWorksEntry: z.enum(["cumulative", "period"]).optional(),
};
const createCertificatBodySchema = insertCertificatSchema
  .omit({
    projectId: true,
    certificateRef: true,
    totalWorksHt: true,
    ...serverDerivedDeductionFields,
  })
  .extend({
    contractorId: z.number().int().positive("Sélectionnez une entreprise."),
    contextDevisId: z.number().int().positive().optional(),
    // Legacy API callers may still send totalWorksHt. New UIs send exactly one
    // entered amount plus its HT/TTC basis.
    totalWorksHt: certificatAmount.optional(),
    ...automaticWorksAmountShape,
    ...deductionOverrideShape,
    // Task #874 — a manual certificate (no invoice, no deposit) is an
    // exception and must be justified in writing.
    manualExceptionReason: z
      .string({ error: "Indiquez pourquoi ce certificat est créé sans facture." })
      .trim()
      .min(10, "Indiquez pourquoi ce certificat est créé sans facture (10 caractères minimum).")
      .max(1000),
    status: clientCreatableStatus.default("draft"),
  })
  .superRefine((value, ctx) => {
    // Task #874 — a period entry chains onto the prior certificat. Only the
    // quotation-context path reads that prior under the progress-chain lock
    // in the same transaction as the insert, so period entries require it.
    if (value.totalWorksEntry === "period" && value.contextDevisId == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["contextDevisId"],
        message:
          "Sélectionnez le devis signé pour saisir les travaux de la période.",
      });
    }
    const hasLegacyHt = value.totalWorksHt !== undefined;
    const hasAutomaticAmount =
      value.totalWorksAmount !== undefined ||
      value.totalWorksAmountBasis !== undefined;
    if (hasLegacyHt === hasAutomaticAmount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["totalWorksAmount"],
        message:
          "Saisissez un seul montant d’avancement avec sa base HT/TTC.",
      });
    }
    if (
      hasAutomaticAmount &&
      (value.totalWorksAmount === undefined ||
        value.totalWorksAmountBasis === undefined)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["totalWorksAmountBasis"],
        message: "La base HT/TTC du montant est requise.",
      });
    }
  });
const updateCertificatSchema = insertCertificatSchema
  .omit({ certificateRef: true, ...serverDerivedDeductionFields })
  .partial()
  .extend({ ...deductionOverrideShape, status: clientSettableStatus.optional() });

interface AutomaticWorksAmountRequest {
  totalWorksHt?: string;
  totalWorksAmount?: string;
  totalWorksAmountBasis?: CertificatAmountBasis;
}

type TotalWorksEntry = "cumulative" | "period";

/**
 * Task #874 — prior progress chain for a period-amount entry. Mirrors the
 * invoice path: cumulative works = prior.totalWorksHt + period; prior net
 * certified via priorNetCertifiedThrough (keeps recovered deposits counted).
 */
interface PriorProgressBasis {
  priorCumulativeHt: number;
  priorNetCertifiedHt: number;
  priorCertificateRef: string | null;
  priorDateIssued: string | null;
}

/**
 * The progress chain is ordered by issue date (undated rows sort first), so
 * a period entry only chains correctly when every prior is dated and the new
 * certificat is not backdated before the latest prior. Refuse otherwise
 * rather than silently skipping intervening work.
 */
class PeriodChainOrderError extends Error {
  constructor(
    readonly code:
      | "PERIOD_ENTRY_DATE_REQUIRED"
      | "PERIOD_ENTRY_UNDATED_PRIOR"
      | "PERIOD_ENTRY_BACKDATED",
    message: string,
    readonly certificateRef?: string,
  ) {
    super(message);
  }
}

async function resolvePriorProgressBasis(
  projectId: number,
  contractorId: number,
  newDateIssued?: string | null,
  opts: { requireDate?: boolean } = {},
): Promise<PriorProgressBasis> {
  await reclassifyDepositPaidAsWorks(projectId);
  const undated = (await storage.getCertificatsByProjectAndContractor(projectId, contractorId)).find(
    (c) =>
      c.status !== "superseded" &&
      c.acompteDevisId == null &&
      c.certificateTrack === "contractor_works" &&
      !c.dateIssued,
  );
  if (undated) {
    throw new PeriodChainOrderError(
      "PERIOD_ENTRY_UNDATED_PRIOR",
      `Le certificat ${undated.certificateRef} n’a pas de date d’émission : renseignez-la avant de saisir les travaux de la période.`,
      undated.certificateRef,
    );
  }
  if (opts.requireDate && !newDateIssued) {
    throw new PeriodChainOrderError(
      "PERIOD_ENTRY_DATE_REQUIRED",
      "Une date d’émission est requise pour saisir les travaux de la période.",
    );
  }
  const prior = await latestPriorProgressCert(projectId, contractorId);
  if (!prior) {
    return { priorCumulativeHt: 0, priorNetCertifiedHt: 0, priorCertificateRef: null, priorDateIssued: null };
  }
  if (newDateIssued && prior.dateIssued && newDateIssued < prior.dateIssued) {
    throw new PeriodChainOrderError(
      "PERIOD_ENTRY_BACKDATED",
      `La date d’émission ne peut pas précéder celle du certificat ${prior.certificateRef} (${prior.dateIssued}).`,
      prior.certificateRef,
    );
  }
  return {
    priorCumulativeHt: parseFloat(prior.totalWorksHt),
    priorNetCertifiedHt: priorNetCertifiedThrough(prior),
    priorCertificateRef: prior.certificateRef,
    priorDateIssued: prior.dateIssued ?? null,
  };
}

function resolveWorksAmounts(
  request: AutomaticWorksAmountRequest,
  tvaDecision: ResolvedCertificatTvaDecision,
  prior?: PriorProgressBasis | null,
) {
  const enteredAmount = parseFloat(
    request.totalWorksAmount ?? request.totalWorksHt ?? "0",
  );
  const enteredBasis: CertificatAmountBasis =
    request.totalWorksAmountBasis ?? "ht";
  const entered = deriveCertificatWorksAmounts(
    enteredAmount,
    enteredBasis,
    tvaDecision.ratePercent,
  );
  if (!prior) {
    return {
      enteredAmount: enteredAmount.toFixed(2),
      enteredBasis,
      ...entered,
      period: null,
    };
  }
  // Period entry: convert the period amount, then add it to the prior
  // cumulative in HT (the unit the waterfall is stored in).
  const cumulative = deriveCertificatWorksAmounts(
    Math.round((prior.priorCumulativeHt + entered.amountHt) * 100) / 100,
    "ht",
    tvaDecision.ratePercent,
  );
  return {
    enteredAmount: enteredAmount.toFixed(2),
    enteredBasis,
    ...cumulative,
    period: { amountHt: entered.amountHt, amountTtc: entered.amountTtc, ...prior },
  };
}

function worksPreviewDto(works: ReturnType<typeof resolveWorksAmounts>) {
  return {
    enteredAmount: works.enteredAmount,
    enteredBasis: works.enteredBasis,
    amountHt: works.amountHt.toFixed(2),
    amountTtc: works.amountTtc.toFixed(2),
    period: works.period
      ? {
          amountHt: works.period.amountHt.toFixed(2),
          amountTtc: works.period.amountTtc.toFixed(2),
          priorCumulativeHt: works.period.priorCumulativeHt.toFixed(2),
          priorNetCertifiedHt: works.period.priorNetCertifiedHt.toFixed(2),
          priorCertificateRef: works.period.priorCertificateRef,
        }
      : null,
  };
}

const manualPreviewBodySchema = z
  .object({
    contractorId: z.number().int().positive("Sélectionnez une entreprise."),
    contextDevisId: z.number().int().positive().optional(),
    totalWorksAmount: certificatAmount,
    totalWorksAmountBasis: z.enum(["ht", "ttc"]),
    totalWorksEntry: z.enum(["cumulative", "period"]).optional(),
    pvMvAdjustment: signedCertificatAmount.optional().default("0.00"),
    // Period entry defaults previous payments to the prior net certified;
    // cumulative entry keeps the legacy 0.00 default.
    previousPayments: certificatAmount.optional(),
    ...deductionOverrideShape,
  })
  .strict()
  .refine(
    (value) => value.totalWorksEntry !== "period" || value.contextDevisId != null,
    {
      path: ["contextDevisId"],
      message: "Sélectionnez le devis signé pour saisir les travaux de la période.",
    },
  );

// Cross-project list of sendable certificats lacking delivery evidence.
// Legacy status='sent' rows remain recoverable when no successful email exists.
router.get("/api/certificats/unsent", async (_req, res) => {
  const rows = await storage.getUnsentReadyCertificats();
  res.json(rows);
});

router.get("/api/projects/:projectId/certificats", async (req, res) => {
  const certs = await storage.getCertificatsByProject(Number(req.params.projectId));
  // Task #556 — enrich each certificat with its sent-email evidence so the UI
  // can display "Sent to <email> on <date>" without a separate request.
  const sentComms = await storage.getCertificatSentComms(certs.map((c) => c.id));
  const enriched = await Promise.all(certs.map(async (c) => {
    const sent = sentComms.get(c.id);
    const publicCert = await publicCertificatDetailDto(c);
    return sent
      ? { ...publicCert, sentAt: sent.sentAt.toISOString(), sentToEmail: sent.recipientEmail }
      : publicCert;
  }));
  res.json(enriched);
});

router.get("/api/projects/:projectId/certificats/next-ref", async (req, res) => {
  const nextRef = await storage.getNextCertificateRef(Number(req.params.projectId));
  res.json({ nextRef });
});

router.post(
  "/api/projects/:projectId/certificats/manual-preview",
  rejectClientCertificateTva,
  validateRequest({ params: projectIdParams, body: manualPreviewBodySchema }),
  async (req, res) => {
    const projectId = Number(req.params.projectId);
    const {
      contractorId,
      contextDevisId,
      totalWorksAmount,
      totalWorksAmountBasis,
      totalWorksEntry,
      pvMvAdjustment,
      previousPayments: requestedPreviousPayments,
      retenueOverride,
      prorataOverride,
      releaseRetenue,
      isSolde,
      pvOverrideReason,
    } = req.body;

    const contractor = await storage.getContractor(contractorId);
    if (!contractor) {
      return res.status(404).json({
        code: "CONTRACTOR_NOT_FOUND",
        message: "Sélectionnez une entreprise valide avant de créer le certificat.",
      });
    }
    if (contractor.archidocPartnerType === "supplier") {
      return res.status(409).json({
        code: "SUPPLIER_CERTIFICATE_REQUIRES_INVOICE_SOURCES",
        message:
          "Un paiement direct fournisseur doit être créé depuis une ou plusieurs factures approuvées.",
      });
    }

    let documentaryBasisDevis:
      | Pick<NonNullable<Awaited<ReturnType<typeof storage.getDevis>>>, "amountHt" | "amountTtc">
      | undefined;
    if (contextDevisId != null) {
      const contextDevis = await storage.getDevis(contextDevisId);
      if (!contextDevis || contextDevis.projectId !== projectId) {
        return res.status(404).json({
          code: "DEVIS_NOT_FOUND",
          message: "Le devis sélectionné est introuvable dans ce projet.",
        });
      }
      if (contextDevis.contractorId !== contractorId) {
        return res.status(409).json({
          code: "DEVIS_CONTRACTOR_MISMATCH",
          message: "L’entreprise sélectionnée ne correspond plus au devis.",
        });
      }
      if (
        contextDevis.status === "void" ||
        contextDevis.signOffStage !== "client_signed_off"
      ) {
        return res.status(409).json({
          code: "DEVIS_NOT_SIGNED_OFF",
          message:
            "Le devis doit être signé par le client avant de calculer le certificat.",
        });
      }
      documentaryBasisDevis = {
        amountHt: contextDevis.amountHt,
        amountTtc: contextDevis.amountTtc,
      };
    }

    try {
      const tvaDecision = await resolveCertificatTvaDecision({
        projectId,
        contractorId,
        documentaryBasisDevis,
        documentaryBasisInvoices:
          contextDevisId == null ? [] : undefined,
      });
      const prior =
        totalWorksEntry === "period"
          ? await resolvePriorProgressBasis(projectId, contractorId)
          : null;
      const works = resolveWorksAmounts(
        { totalWorksAmount, totalWorksAmountBasis },
        tvaDecision,
        prior,
      );
      const previousPayments =
        requestedPreviousPayments ??
        (prior ? prior.priorNetCertifiedHt.toFixed(2) : "0.00");
      const { deductions, explanation } =
        await resolveCertificatDeductionsWithExplanation({
          projectId,
          contractorId,
          totalWorksHt: works.amountHt.toFixed(2),
          pvMvAdjustment,
          previousPayments,
          retenueOverride,
          prorataOverride,
          isSolde,
          releaseRetenue,
          pvOverride: pvOverrideReason != null,
          documentaryBasisDevis,
          documentaryBasisInvoices:
            contextDevisId == null ? [] : undefined,
          resolvedTvaDecision: tvaDecision,
        });
      return res.json({
        works: worksPreviewDto(works),
        deductions,
        explanation,
        tva: {
          ratePercent: tvaDecision.ratePercent.toFixed(2),
          autoliquidation: tvaDecision.autoliquidation,
          source: tvaDecision.source,
          evidenceKind:
            contextDevisId != null
              ? "signed_quotation"
              : "configuration",
        },
      });
    } catch (err) {
      const mapped = mapSoldeError(err);
      if (mapped) return res.status(mapped.status).json(mapped.body);
      throw err;
    }
  },
);

router.post(
  "/api/projects/:projectId/certificats",
  rejectClientCertificateReference,
  rejectClientCertificateTva,
  validateRequest({ params: projectIdParams, body: createCertificatBodySchema }),
  async (req, res) => {
    const projectId = Number(req.params.projectId);
    const {
      contextDevisId,
      totalWorksHt,
      totalWorksAmount,
      totalWorksAmountBasis,
      totalWorksEntry,
      retenueOverride,
      prorataOverride,
      releaseRetenue,
      releaseReason,
      isSolde,
      pvOverrideReason,
      manualExceptionReason,
      ...body
    } = req.body as Omit<
      InsertCertificat,
      "projectId" | "certificateRef" | "totalWorksHt"
    > & {
        contextDevisId?: number;
        totalWorksHt?: string;
        totalWorksAmount?: string;
        totalWorksAmountBasis?: CertificatAmountBasis;
        totalWorksEntry?: TotalWorksEntry;
        retenueOverride?: string;
        prorataOverride?: string;
        releaseRetenue?: boolean;
        releaseReason?: string;
        isSolde?: boolean;
        pvOverrideReason?: string;
        manualExceptionReason: string;
      };
    const manualExceptionAudit = {
      manualExceptionReason,
      manualExceptionByUserId: req.session?.userId ?? null,
      manualExceptionAt: new Date(),
    };

    // Task #464 — a release without a reason has no audit trail.
    if (releaseRetenue === true && !releaseReason) {
      return res.status(400).json({
        code: "RELEASE_REASON_REQUIRED",
        message: "Une raison est requise pour libérer la retenue de garantie.",
      });
    }

    // Friendly identity refusal before contextual mismatch checks. The
    // transaction still reloads and locks the quotation's actual contractor
    // before the write, so this read is not trusted as final authority.
    const requestedPartner = await storage.getContractor(body.contractorId);
    if (!requestedPartner) {
      return res.status(404).json({
        code: "CONTRACTOR_NOT_FOUND",
        message: "Sélectionnez une entreprise valide avant de créer le certificat.",
      });
    }

    // When the operator entered through a quotation, the server—not the
    // disabled Select—owns the quotation/contractor/source decision. The
    // transaction shares the progress-chain advisory lock used by
    // invoice-backed creation, then locks the quotation and all of its
    // invoices before deciding whether a manual fallback is still legal.
    if (contextDevisId != null) {
      const initialDevis = await storage.getDevis(contextDevisId);
      if (!initialDevis || initialDevis.projectId !== projectId) {
        return res.status(404).json({
          code: "DEVIS_NOT_FOUND",
          message: "Le devis sélectionné est introuvable dans ce projet.",
        });
      }

      try {
        const result = await db.transaction(async (tx) => {
            const nextRef = await allocateCertificateRef(tx, projectId);
            await tx.execute(
              sql`select pg_advisory_xact_lock(${projectId}, ${initialDevis.contractorId})`,
            );

            const [lockedDevis] = await tx
              .select()
              .from(devisTable)
              .where(eq(devisTable.id, contextDevisId))
              .for("update");
            if (
              !lockedDevis ||
              lockedDevis.projectId !== projectId ||
              lockedDevis.contractorId !== initialDevis.contractorId
            ) {
              return { kind: "context_changed" as const };
            }
            if (
              lockedDevis.status === "void" ||
              lockedDevis.signOffStage !== "client_signed_off"
            ) {
              return { kind: "devis_not_signed" as const };
            }
            if (body.contractorId !== lockedDevis.contractorId) {
              return { kind: "contractor_mismatch" as const };
            }

            const [lockedPartner] = await tx
              .select()
              .from(contractorsTable)
              .where(eq(contractorsTable.id, lockedDevis.contractorId))
              .for("update");
            if (!lockedPartner) {
              return { kind: "contractor_not_found" as const };
            }
            if (lockedPartner.archidocPartnerType === "supplier") {
              return { kind: "supplier_manual_forbidden" as const };
            }
            const [lockedMarche] = await tx
              .select()
              .from(marchesTable)
              .where(
                and(
                  eq(marchesTable.projectId, projectId),
                  eq(marchesTable.contractorId, lockedDevis.contractorId),
                ),
              )
              .orderBy(marchesTable.id)
              .limit(1)
              .for("update");

            // Lock all rows, including pending/paid ones, so a concurrent
            // status transition cannot cross the source-required decision.
            const lockedInvoices = await tx
              .select({
                id: invoicesTable.id,
                status: invoicesTable.status,
                datePaid: invoicesTable.datePaid,
              })
              .from(invoicesTable)
              .where(eq(invoicesTable.devisId, contextDevisId))
              .orderBy(invoicesTable.id)
              .for("update");
            const approvedUnpaidIds = lockedInvoices
              .filter(
                (invoice) =>
                  invoice.id !== lockedDevis.acompteInvoiceId &&
                  invoice.status === "approved" &&
                  invoice.datePaid == null,
              )
              .map((invoice) => invoice.id);

            if (approvedUnpaidIds.length > 0) {
              const liveLinks = await tx
                .select({ invoiceId: certificatSources.invoiceId })
                .from(certificatSources)
                .innerJoin(
                  certificatsTable,
                  eq(certificatSources.certificatId, certificatsTable.id),
                )
                .where(
                  and(
                    inArray(certificatSources.invoiceId, approvedUnpaidIds),
                    ne(certificatsTable.status, "superseded"),
                  ),
                );
              const liveLinkedIds = new Set(
                liveLinks
                  .map((link) => link.invoiceId)
                  .filter((invoiceId): invoiceId is number => invoiceId != null),
              );
              const sourceRequiredIds = approvedUnpaidIds.filter(
                (invoiceId) => !liveLinkedIds.has(invoiceId),
              );
              if (sourceRequiredIds.length > 0) {
                return {
                  kind: "invoice_sources_required" as const,
                  invoiceIds: sourceRequiredIds,
                };
              }
            }

            const documentaryBasisDevis = {
              amountHt: lockedDevis.amountHt,
              amountTtc: lockedDevis.amountTtc,
            };
            const tvaDecision = await resolveCertificatTvaDecision({
              projectId,
              contractorId: lockedDevis.contractorId,
              documentaryBasisDevis,
              lockedTvaContext: {
                marche: lockedMarche ?? null,
                contractor: lockedPartner,
              },
            });
            // Read under the progress-chain advisory lock taken above.
            const prior =
              totalWorksEntry === "period"
                ? await resolvePriorProgressBasis(projectId, lockedDevis.contractorId, body.dateIssued, { requireDate: true })
                : null;
            const works = resolveWorksAmounts(
              {
                totalWorksHt,
                totalWorksAmount,
                totalWorksAmountBasis,
              },
              tvaDecision,
              prior,
            );
            const previousPayments =
              body.previousPayments ??
              (prior ? prior.priorNetCertifiedHt.toFixed(2) : undefined);
            const deductions = await resolveCertificatDeductions({
              projectId,
              contractorId: lockedDevis.contractorId,
              totalWorksHt: works.amountHt.toFixed(2),
              pvMvAdjustment: body.pvMvAdjustment,
              previousPayments,
              retenueOverride,
              prorataOverride,
              isSolde,
              releaseRetenue,
              pvOverride: pvOverrideReason != null,
              documentaryBasisDevis,
              resolvedTvaDecision: tvaDecision,
            });
            const pvAudit = deductions.isSolde && pvOverrideReason
              ? {
                  pvOverrideReason,
                  pvOverrideByUserId: req.session.userId ?? null,
                  pvOverrideAt: new Date(),
                }
              : {
                  pvOverrideReason: null,
                  pvOverrideByUserId: null,
                  pvOverrideAt: null,
                };
            const releaseAudit = deductions.retenueReleased
              ? {
                  retenueReleaseReason: releaseReason ?? null,
                  retenueReleaseDate: new Date().toISOString().split("T")[0],
                }
              : {
                  retenueReleaseReason: null,
                  retenueReleaseDate: null,
                };
            const [cert] = await tx
              .insert(certificatsTable)
              .values({
                ...body,
                ...(previousPayments !== undefined ? { previousPayments } : {}),
                contractorId: lockedDevis.contractorId,
                totalWorksHt: works.amountHt.toFixed(2),
                ...deductions,
                 tvaEvidenceKind: "signed_quotation",
                 tvaEvidenceDevisId: lockedDevis.id,
                ...releaseAudit,
                ...pvAudit,
                ...manualExceptionAudit,
                projectId,
                certificateRef: nextRef,
              })
              .returning();
            return { kind: "created" as const, cert };
          });

        if (result.kind === "context_changed") {
          return res.status(409).json({
            code: "DEVIS_CONTEXT_CHANGED",
            message: "Le contexte du devis a changé. Actualisez le projet puis réessayez.",
          });
        }
        if (result.kind === "devis_not_signed") {
          return res.status(409).json({
            code: "DEVIS_NOT_SIGNED_OFF",
            message: "Le devis doit être signé par le client avant de créer un certificat.",
          });
        }
        if (result.kind === "contractor_mismatch") {
          return res.status(409).json({
            code: "DEVIS_CONTRACTOR_MISMATCH",
            message: "L’entreprise sélectionnée ne correspond plus au devis.",
          });
        }
        if (result.kind === "contractor_not_found") {
          return res.status(404).json({
            code: "CONTRACTOR_NOT_FOUND",
            message: "Sélectionnez une entreprise valide avant de créer le certificat.",
          });
        }
        if (result.kind === "supplier_manual_forbidden") {
          return res.status(409).json({
            code: "SUPPLIER_CERTIFICATE_REQUIRES_INVOICE_SOURCES",
            message:
              "Un paiement direct fournisseur doit être créé depuis une ou plusieurs factures approuvées. La création manuelle sans sources est interdite.",
          });
        }
        if (result.kind === "invoice_sources_required") {
          return res.status(409).json({
            code: "ELIGIBLE_INVOICE_SOURCES_REQUIRED",
            message:
              "Des factures approuvées et impayées sont disponibles pour ce devis. Créez le certificat depuis ces factures.",
            invoiceIds: result.invoiceIds,
          });
        }
        return res.status(201).json(publicCertificatDto(result.cert));
      } catch (err) {
        const mapped = mapSoldeError(err);
        if (mapped) return res.status(mapped.status).json(mapped.body);
        const { code, constraint } = pgErrorInfo(err);
        if (code === "23505" && constraint === "certificats_solde_unique") {
          return res.status(409).json({
            code: "SOLDE_ALREADY_EXISTS",
            message:
              "Un certificat de solde existe déjà pour cette entreprise — un seul certificat de solde par marché.",
          });
        }
        throw err;
      }
    }

    // Task #243 — the server is authoritative for deduction money math.
    // Recompute Retenue de Garantie + Compte Prorata cumulatively from the
    // contract, overriding whatever the FE sent for the derived fields.
    try {
      const partner = requestedPartner;
      if (partner.archidocPartnerType === "supplier") {
        return res.status(409).json({
          code: "SUPPLIER_CERTIFICATE_REQUIRES_INVOICE_SOURCES",
          message:
            "Un paiement direct fournisseur doit être créé depuis une ou plusieurs factures approuvées. La création manuelle sans sources est interdite.",
        });
      }
      const marche =
        (await storage.getMarchesByProject(projectId))
          .filter((row) => row.contractorId === body.contractorId)
          .sort((a, b) => a.id - b.id)[0] ?? null;
        const tvaDecision = await resolveCertificatTvaDecision({
          projectId,
          contractorId: body.contractorId,
          // The contextless fallback is configuration-only. Existing
          // contractor invoices are not an exact, lockable source set.
          documentaryBasisInvoices: [],
          lockedTvaContext: {
            contractor: partner,
            marche,
          },
        });
        // Period entries are refused here by the request schema: chaining
        // onto a prior is only safe under the quotation-context lock above.
        const works = resolveWorksAmounts(
          { totalWorksHt, totalWorksAmount, totalWorksAmountBasis },
          tvaDecision,
          null,
        );
        const deductions = await resolveCertificatDeductions({
          projectId,
          contractorId: body.contractorId,
          totalWorksHt: works.amountHt.toFixed(2),
          pvMvAdjustment: body.pvMvAdjustment,
          previousPayments: body.previousPayments,
          retenueOverride,
          prorataOverride,
          isSolde,
          releaseRetenue,
          pvOverride: pvOverrideReason != null,
          resolvedTvaDecision: tvaDecision,
        });
        const pvAudit = deductions.isSolde && pvOverrideReason
          ? { pvOverrideReason, pvOverrideByUserId: req.session.userId ?? null, pvOverrideAt: new Date() }
          : { pvOverrideReason: null, pvOverrideByUserId: null, pvOverrideAt: null };
        const releaseAudit = deductions.retenueReleased
          ? { retenueReleaseReason: releaseReason ?? null, retenueReleaseDate: new Date().toISOString().split("T")[0] }
          : { retenueReleaseReason: null, retenueReleaseDate: null };
        const created = await storage.createCertificat({
          ...body,
          ...(body.previousPayments !== undefined ? { previousPayments: body.previousPayments } : {}),
          totalWorksHt: works.amountHt.toFixed(2),
          ...deductions,
          tvaEvidenceKind: "configuration",
          ...releaseAudit,
          ...pvAudit,
          ...manualExceptionAudit,
          projectId,
        }, {
          decision: {
            ratePercent: tvaDecision.ratePercent.toFixed(2),
            autoliquidation: tvaDecision.autoliquidation,
            source: tvaDecision.source,
          },
          contractor: {
            id: partner.id,
            defaultTvaRatePercent: partner.defaultTvaRatePercent ?? null,
            defaultTvaAutoliquidation:
              partner.defaultTvaAutoliquidation ?? false,
          },
          marche: marche
            ? {
                id: marche.id,
                tvaRatePercent: marche.tvaRatePercent,
                tvaAutoliquidation: marche.tvaAutoliquidation,
              }
            : null,
          invoices: [],
        });
      return res.status(201).json(publicCertificatDto(created));
    } catch (err) {
      if (
        (err as { code?: string }).code ===
        "CERTIFICATE_TVA_AUTHORITY_CHANGED"
      ) {
        return res.status(409).json({
          code: (err as { code: string }).code,
          message: (err as Error).message,
        });
      }
      const mapped = mapSoldeError(err);
      if (mapped) return res.status(mapped.status).json(mapped.body);
      const { code, constraint } = pgErrorInfo(err);
      if (code === "23505" && constraint === "certificats_solde_unique") {
        return res.status(409).json({
          code: "SOLDE_ALREADY_EXISTS",
          message: "Un certificat de solde existe déjà pour cette entreprise — un seul certificat de solde par marché.",
        });
      }
      throw err;
    }
  },
);

// Task #457 — one-click reissue of a sealed certificat. Clones the sealed
// row into a NEW draft (next certificateRef, financial inputs pre-filled,
// deductions recomputed excluding the superseded original), marks the old
// certificat `superseded`, and records the lineage in
// `reissuedFromCertificatId`. The partial unique index on that column makes
// double-reissue race-free: a concurrent second click loses at INSERT time.
router.post(
  "/api/certificats/:id/reissue",
  rejectClientCertificateReference,
  rejectClientCertificateTva,
  validateRequest({ params: idParams }),
  async (req, res) => {
    const id = Number(req.params.id);
    const existing = await storage.getCertificat(id);
    if (!existing) return res.status(404).json({ message: "Certificat not found" });
    if (!existing.pdfStorageKey) {
      return res.status(409).json({
        code: "CERTIFICAT_NOT_SEALED",
        message: `Certificat ${existing.certificateRef} is still a draft — edit it directly instead of reissuing.`,
      });
    }
    const [priorReissue] = await storage.getCertificatReissues([id]);
    if (priorReissue) {
      return res.status(409).json({
        code: "CERTIFICAT_ALREADY_REISSUED",
        message: `Certificat ${existing.certificateRef} was already reissued as ${priorReissue.certificateRef}.`,
        reissueCertificatId: priorReissue.id,
      });
    }

    // Recompute the server-authoritative deductions from the cloned inputs,
    // EXCLUDING the superseded original from the prior set: the reissue
    // replaces it, so its cumulative figures must not feed the new draft.
    // Task #464 — the clone carries the original's solde designation and
    // release state (the reissue flow is precisely how a sealed release
    // decision gets corrected: the clone is a draft again). Excluding the
    // original from the prior set keeps the single-solde check happy.
    // Task #491 — ACOMPTE certificats sit outside the progress waterfall:
    // their money is fixed from the devis's acompte spec (zero deductions)
    // and must never be re-resolved through the cumulative engine. The
    // clone carries the original's figures and its acompteDevisId link so
    // the partial unique index (non-superseded only) keeps one live
    // acompte certificat per devis — the original is superseded in the
    // same transaction, so the insert never trips it.
    const isAcompteCert = existing.acompteDevisId != null;
    let supplierDerivation:
      | Extract<
          Awaited<ReturnType<typeof deriveCertificatFromInvoices>>,
          { ok: true }
        >["derivation"]
      | null = null;
    if (existing.certificateTrack === "supplier_direct_payment") {
      const sourceRows = await storage.getCertificatSources(existing.id);
      const sourceInvoiceIds = Array.from(
        new Set(
          sourceRows
            .map((source) => source.invoiceId)
            .filter((invoiceId): invoiceId is number => invoiceId != null),
        ),
      );
      if (
        sourceInvoiceIds.length === 0 ||
        sourceRows.some(
          (source) => source.situationId != null || source.invoiceId == null,
        )
      ) {
        return res.status(409).json({
          code: "SUPPLIER_CERTIFICATE_SOURCE_SET_INVALID",
          message:
            "Le certificat fournisseur ne possède pas un ensemble de sources facture-only valide et ne peut pas être réémis.",
        });
      }
      const result = await deriveCertificatFromInvoices(sourceInvoiceIds, {
        allowCertificatId: existing.id,
      });
      if (!result.ok) {
        return res.status(result.refusal.status).json(result.refusal.body);
      }
      if (result.derivation.certificateTrack !== "supplier_direct_payment") {
        return res.status(409).json({
          code: "SUPPLIER_CERTIFICATE_PARTNER_CHANGED",
          message:
            "L'intervenant n'est plus classé comme fournisseur dans ArchiDoc. La réémission est bloquée.",
        });
      }
      supplierDerivation = result.derivation;
    }
    const isFixedCert =
      isAcompteCert ||
      existing.certificateTrack === "supplier_direct_payment";
    const tvaEvidence = isFixedCert
      ? null
      : await getExistingCertificatTvaEvidence(existing.id, existing);
    let reissueTvaAuthorityGuard:
      | ContractorTvaAuthoritySealGuard
      | undefined;
    let reissueTvaDecision: ResolvedCertificatTvaDecision | undefined;
    if (!isFixedCert && tvaEvidence) {
      const contractor = await storage.getContractor(existing.contractorId);
      if (!contractor) {
        return res.status(409).json({
          code: "CERTIFICATE_CONTEXT_CHANGED",
          message:
            "L’entreprise du certificat a disparu pendant la réémission.",
        });
      }
      if (
        tvaEvidence.sourceInvoices.some(
          (invoice) =>
            invoice.projectId !== existing.projectId ||
            invoice.contractorId !== existing.contractorId,
        )
      ) {
        return res.status(409).json({
          code: "CERTIFICATE_SOURCE_IDENTITY_MISMATCH",
          message:
            "Les factures sources ne correspondent plus au certificat.",
        });
      }
      const marche =
        (await storage.getMarchesByProject(existing.projectId))
          .filter((row) => row.contractorId === existing.contractorId)
          .sort((a, b) => a.id - b.id)[0] ?? null;
      reissueTvaDecision = await resolveCertificatTvaDecision({
        projectId: existing.projectId,
        contractorId: existing.contractorId,
        documentaryBasisInvoices:
          tvaEvidence.documentaryBasisInvoices,
        documentaryBasisDevis: tvaEvidence.documentaryBasisDevis,
        legacyTvaDecision: tvaEvidence.legacyTvaDecision,
        lockedTvaContext: {
          contractor,
          marche,
        },
      });
      reissueTvaAuthorityGuard = {
        decision: {
          ratePercent: existing.tvaRatePercent,
          autoliquidation: existing.tvaAutoliquidation,
          source: existing.tvaRateSource,
        },
        contractor: {
          id: contractor.id,
          defaultTvaRatePercent: contractor.defaultTvaRatePercent,
          defaultTvaAutoliquidation:
            contractor.defaultTvaAutoliquidation,
        },
        marche: marche
          ? {
              id: marche.id,
              tvaRatePercent: marche.tvaRatePercent,
              tvaAutoliquidation: marche.tvaAutoliquidation,
            }
          : null,
        devis: tvaEvidence.sourceDevis
          ? {
              id: tvaEvidence.sourceDevis.id,
              projectId: tvaEvidence.sourceDevis.projectId,
              contractorId: tvaEvidence.sourceDevis.contractorId,
              amountHt: tvaEvidence.sourceDevis.amountHt,
              amountTtc: tvaEvidence.sourceDevis.amountTtc,
            }
          : null,
        invoices: tvaEvidence.sourceInvoices.map((invoice) => ({
          invoiceId: invoice.id,
          projectId: invoice.projectId,
          contractorId: invoice.contractorId,
          amountHt: invoice.amountHt,
          tvaAmount: invoice.tvaAmount,
          amountTtc: invoice.amountTtc,
          status: invoice.status,
          datePaid: invoice.datePaid,
        })),
      };
    }
    const deductions = isFixedCert
      ? {
          retenueGarantie: "0.00",
          cumulativeProrataDeduction: "0.00",
          periodProrataDeduction: "0.00",
          cumulativeAcompteRecoupment: "0.00",
          periodAcompteRecoupment: "0.00",
          tvaRatePercent:
            supplierDerivation?.supplierDirectPayment?.tvaRatePercent ??
            existing.tvaRatePercent,
          tvaAutoliquidation:
            existing.certificateTrack === "supplier_direct_payment"
              ? false
              : existing.tvaAutoliquidation,
          tvaRateSource:
            existing.certificateTrack === "supplier_direct_payment"
              ? ("documentary" as const)
              : existing.tvaRateSource,
          netToPayHt:
            supplierDerivation?.supplierDirectPayment?.netToPayHt ??
            existing.netToPayHt,
          tvaAmount:
            supplierDerivation?.supplierDirectPayment?.tvaAmount ??
            existing.tvaAmount,
          netToPayTtc:
            supplierDerivation?.supplierDirectPayment?.netToPayTtc ??
            existing.netToPayTtc,
          isSolde:
            existing.certificateTrack === "supplier_direct_payment"
              ? false
              : existing.isSolde,
          retenueReleased: false,
          retenueReleaseAmount: "0.00",
        }
      : await resolveCertificatDeductions({
          projectId: existing.projectId,
          contractorId: existing.contractorId,
          totalWorksHt: existing.totalWorksHt,
          pvMvAdjustment: existing.pvMvAdjustment,
          previousPayments: existing.previousPayments,
          retenueOverride: await shouldPreserveAppliedInvoiceBalance(existing.id)
            ? existing.retenueGarantie
            : undefined,
          isSolde: existing.isSolde,
          releaseRetenue: existing.retenueReleased,
          // Task #566 — the clone inherits the original's recorded PV-gate
          // override so a legitimate legacy reissue is not re-blocked.
          pvOverride: existing.pvOverrideReason != null,
          excludeCertificatId: id,
          documentaryBasisInvoices:
            tvaEvidence?.documentaryBasisInvoices,
          documentaryBasisDevis: tvaEvidence?.documentaryBasisDevis,
          legacyTvaDecision: tvaEvidence?.legacyTvaDecision,
          resolvedTvaDecision: reissueTvaDecision,
        });

    try {
      // Atomic paired transition: insert the draft AND mark the original
      // superseded in one transaction (storage.reissueCertificat) — a
      // failure on either write rolls back both, so the chain can never
      // hold a committed replacement next to a still-active original.
      const draft = await storage.reissueCertificat(id, {
          projectId: existing.projectId,
          contractorId: existing.contractorId,
          certificateTrack: existing.certificateTrack,
          tvaEvidenceKind: existing.tvaEvidenceKind,
          tvaEvidenceDevisId: existing.tvaEvidenceDevisId,
          dateIssued: null,
          totalWorksHt:
            supplierDerivation?.totalWorksHt ?? existing.totalWorksHt,
          pvMvAdjustment:
            existing.certificateTrack === "supplier_direct_payment"
              ? "0.00"
              : existing.pvMvAdjustment,
          previousPayments:
            existing.certificateTrack === "supplier_direct_payment"
              ? "0.00"
              : existing.previousPayments,
          ...deductions,
          retenueReleaseReason: existing.retenueReleaseReason,
          retenueReleaseDate: existing.retenueReleaseDate,
          // Task #566 — carry the PV-gate override audit onto the clone.
          pvOverrideReason: existing.pvOverrideReason,
          pvOverrideByUserId: existing.pvOverrideByUserId,
          pvOverrideAt: existing.pvOverrideAt,
          // Task #874 — a reissued manual exception keeps its justification.
          manualExceptionReason: existing.manualExceptionReason,
          manualExceptionByUserId: existing.manualExceptionByUserId,
          manualExceptionAt: existing.manualExceptionAt,
          status: "draft",
          notes: `Reissue of ${existing.certificateRef}${existing.notes ? ` — ${existing.notes}` : ""}`,
          reissuedFromCertificatId: id,
          // Task #491 — preserve the acompte link so the clone stays outside
          // the waterfall (and the one-live-acompte-per-devis index holds).
          acompteDevisId: existing.acompteDevisId,
        } as Omit<ServerInsertCertificat, "certificateRef"> & {
          reissuedFromCertificatId: number;
        }, {
          expectedVersion: existing.version,
          contractorTvaAuthorityGuard: reissueTvaAuthorityGuard,
        });
      return res.status(201).json(draft);
    } catch (err) {
      if (
        (err as { code?: string }).code ===
        "CERTIFICAT_REISSUE_INPUT_CHANGED"
      ) {
        const [winner] = await storage.getCertificatReissues([id]);
        if (winner) {
          return res.status(409).json({
            code: "CERTIFICAT_ALREADY_REISSUED",
            message: `Certificat ${existing.certificateRef} was already reissued as ${winner.certificateRef}.`,
            reissueCertificatId: winner.id,
          });
        }
        return res.status(409).json({
          code: (err as { code: string }).code,
          message: (err as Error).message,
        });
      }
      const { code, constraint } = pgErrorInfo(err);
      if (code === "23505" && constraint === "certificats_reissued_from_unique") {
        const [winner] = await storage.getCertificatReissues([id]);
        return res.status(409).json({
          code: "CERTIFICAT_ALREADY_REISSUED",
          message: `Certificat ${existing.certificateRef} was already reissued${winner ? ` as ${winner.certificateRef}` : ""}.`,
          reissueCertificatId: winner?.id,
        });
      }
      throw err;
    }
  },
);

router.get("/api/certificats/:id", async (req, res) => {
  const cert = await storage.getCertificat(Number(req.params.id));
  if (!cert) return res.status(404).json({ message: "Certificat not found" });
  const publicCert = await publicCertificatDetailDto(cert);
  // Task #556 — include sent-email evidence on single-cert detail too.
  const sentComms = await storage.getCertificatSentComms([cert.id]);
  const sent = sentComms.get(cert.id);
  if (sent) {
    return res.json({ ...publicCert, sentAt: sent.sentAt.toISOString(), sentToEmail: sent.recipientEmail });
  }
  res.json(publicCert);
});

router.patch(
  "/api/certificats/:id",
  rejectClientCertificateReference,
  rejectClientCertificateTva,
  validateRequest({ params: idParams, body: updateCertificatSchema }),
  async (req, res) => {
    const id = Number(req.params.id);
    const { retenueOverride, prorataOverride, releaseRetenue, releaseReason, isSolde, pvOverrideReason, ...body } = req.body as
      Partial<InsertCertificat> & {
        retenueOverride?: string;
        prorataOverride?: string;
        releaseRetenue?: boolean;
        releaseReason?: string;
        isSolde?: boolean;
        pvOverrideReason?: string;
      };

    const existing = await storage.getCertificat(id);
    if (!existing) return res.status(404).json({ message: "Certificat not found" });

    if (existing.certificateTrack === "supplier_direct_payment") {
      const allowedOnSupplier = new Set(["status", "notes"]);
      const blocked = Object.keys(body).filter(
        (key) => !allowedOnSupplier.has(key),
      );
      if (
        blocked.length > 0 ||
        retenueOverride !== undefined ||
        prorataOverride !== undefined ||
        releaseRetenue !== undefined ||
        releaseReason !== undefined ||
        isSolde !== undefined ||
        pvOverrideReason !== undefined
      ) {
        return res.status(409).json({
          code: "SUPPLIER_CERTIFICATE_FIXED",
          message:
            "Les montants et les sources d'un paiement direct fournisseur sont dérivés des factures approuvées et ne peuvent pas être modifiés manuellement. Utilisez la réémission pour corriger le document.",
          blockedFields: blocked,
        });
      }
    }

    if (body.contractorId != null && body.contractorId !== existing.contractorId) {
      return res.status(409).json({
        code: "CERTIFICATE_IDENTITY_IMMUTABLE",
        message:
          "L’entreprise d’un certificat de paiement ne peut pas être modifiée. Créez un nouveau certificat avec le bon contexte.",
      });
    }

    // Task #457 — `superseded` is TERMINAL and server-set only (written
    // exclusively by the atomic reissue transaction). A superseded certificat
    // must never be reactivated — its replacement already exists — and no
    // PATCH may move a certificat into or out of that state directly.
    if ("status" in body && existing.status === "superseded") {
      return res.status(409).json({
        code: "CERTIFICAT_SUPERSEDED",
        message: `Certificat ${existing.certificateRef} was superseded by a reissue and can no longer change status.`,
      });
    }

    // "Sent" is delivery evidence, not an operator-entered workflow state.
    // The dispatch transaction owns this transition after Gmail succeeds.
    if (body.status === "sent" && existing.status !== "sent") {
      return res.status(409).json({
        code: "CERTIFICAT_SENT_BY_EMAIL_ONLY",
        message:
          "A certificat is marked sent only after its email is delivered. Use “Send to client” instead.",
      });
    }

    // Task #465 — a sealed certificat is a payment instruction: its `paid`
    // status must be BACKED by the payment ledger. Manual status flips to
    // paid are refused unless the cumulative logged payments cover the TTC
    // total (the ledger's auto-flip is the normal path). Unsealed drafts and
    // already-paid rows (grandfathered status-only paids) are unaffected.
    if (body.status === "paid" && existing.pdfStorageKey && existing.status !== "paid") {
      const payments = await storage.getCertificatPayments(id);
      const paymentState = reconcilePayments(existing, payments);
      if (!paymentState.fullyPaid) {
        return res.status(409).json({
          code: "PAYMENTS_INCOMPLETE",
          message: `Certificat ${existing.certificateRef} ne peut pas être marqué payé : ${paymentState.paidToDate.toFixed(2)} € enregistrés sur ${parseFloat(existing.netToPayTtc).toFixed(2)} € TTC. Enregistrez les paiements reçus — le statut basculera automatiquement.`,
          paidToDate: paymentState.paidToDate,
          outstanding: paymentState.outstanding,
        });
      }
    }

    // Task #451 — issuance seal. Once a certificat carries a pinned PDF it is
    // an issued payment instruction: financial/source fields are locked and
    // corrections require a reissue (a new certificat). Only lifecycle fields
    // (status, notes) remain patchable. Belt-and-braces: `delete` the seal
    // columns from the body even though the Zod schema already omits them.
    delete (body as Record<string, unknown>).pdfStorageKey;
    delete (body as Record<string, unknown>).pdfFileName;
    delete (body as Record<string, unknown>).issuedAt;
    delete (body as Record<string, unknown>).issuanceSnapshot;
    // Task #457 — reissue lineage is server-set only, never patchable.
    delete (body as Record<string, unknown>).reissuedFromCertificatId;
    if (existing.pdfStorageKey) {
      const allowedOnSealed = new Set(["status", "notes"]);
      const blocked = Object.keys(body).filter((k) => !allowedOnSealed.has(k));
      // Task #464 — the solde designation and the retenue release state are
      // frozen by the seal too; changing them post-issuance requires reissue.
      if (
        blocked.length > 0 ||
        retenueOverride !== undefined ||
        prorataOverride !== undefined ||
        releaseRetenue !== undefined ||
        releaseReason !== undefined ||
        isSolde !== undefined ||
        pvOverrideReason !== undefined
      ) {
        return res.status(409).json({
          code: "CERTIFICAT_SEALED",
          message: `Certificat ${existing.certificateRef} has been issued and is sealed. Corrections require issuing a new certificat.`,
          blockedFields: blocked,
        });
      }
    }

    // Task #491 — an ACOMPTE certificat's money is fixed from the signed
    // devis's deposit spec (zero deductions, outside the waterfall) and the
    // seal deliberately never re-resolves it. Letting the generic PATCH
    // touch its financial inputs would route them through the waterfall
    // resolver and seal the corrupted figures. Only lifecycle fields
    // (status, notes) are patchable; corrections go through reissue.
    if (existing.acompteDevisId != null) {
      const allowedOnAcompte = new Set(["status", "notes"]);
      const blocked = Object.keys(body).filter((k) => !allowedOnAcompte.has(k));
      if (
        blocked.length > 0 ||
        retenueOverride !== undefined ||
        prorataOverride !== undefined ||
        releaseRetenue !== undefined ||
        releaseReason !== undefined ||
        isSolde !== undefined ||
        pvOverrideReason !== undefined
      ) {
        return res.status(409).json({
          code: "CERTIFICAT_ACOMPTE_FIXED",
          message: `Certificat ${existing.certificateRef} is an acompte certificat: its amounts are fixed from the signed devis's deposit. Corrections require a reissue.`,
          blockedFields: blocked,
        });
      }
    }

    // Task #243 — recompute deductions whenever a financial input changes or an
    // explicit override is supplied. Status-only patches skip the recompute.
    const touchesFinancials =
      "totalWorksHt" in body ||
      "pvMvAdjustment" in body ||
      "previousPayments" in body ||
      "contractorId" in body ||
      retenueOverride !== undefined ||
      prorataOverride !== undefined ||
      // Task #464 — solde/release changes move money (the release line) and
      // must run through the resolver's precondition checks.
      releaseRetenue !== undefined ||
      isSolde !== undefined ||
      // Task #566 — a new PV-gate override must run through the resolver so
      // the gate re-evaluates with it.
      pvOverrideReason !== undefined;

    // Task #464 — effective solde/release state after this PATCH: an
    // explicit request field wins, otherwise the stored state is preserved
    // through recomputes. Turning the solde flag off implicitly cancels any
    // release (release only exists on the solde certificat).
    const effectiveIsSolde = isSolde ?? existing.isSolde;
    const effectiveRelease = effectiveIsSolde ? (releaseRetenue ?? existing.retenueReleased) : false;
    // Task #566 — PV-gate override effective after this PATCH: a request
    // reason wins, otherwise the recorded one persists; dropping the solde
    // flag clears it (the gate only exists on the solde certificat).
    const effectivePvOverrideReason = effectiveIsSolde ? (pvOverrideReason ?? existing.pvOverrideReason) : null;
    if (releaseRetenue === true && !(releaseReason ?? existing.retenueReleaseReason)) {
      return res.status(400).json({
        code: "RELEASE_REASON_REQUIRED",
        message: "Une raison est requise pour libérer la retenue de garantie.",
      });
    }

    if (touchesFinancials) {
      try {
        const outcome = await db.transaction(async (tx) => {
          await tx.execute(
            sql`select pg_advisory_xact_lock(${existing.projectId}, ${existing.contractorId})`,
          );
          const [locked] = await tx
            .select()
            .from(certificatsTable)
            .where(eq(certificatsTable.id, id))
            .for("update");
          if (!locked) return { kind: "not_found" as const };
          if (locked.pdfStorageKey) return { kind: "sealed" as const, cert: locked };
          if (
            locked.projectId !== existing.projectId ||
            locked.contractorId !== existing.contractorId
          ) {
            return { kind: "edit_conflict" as const };
          }
          if (
            body.contractorId != null &&
            body.contractorId !== locked.contractorId
          ) {
            return { kind: "identity_immutable" as const };
          }
          if (
            locked.acompteDevisId != null ||
            locked.certificateTrack === "supplier_direct_payment"
          ) {
            return { kind: "fixed" as const, cert: locked };
          }

          const lockedSources = await tx
            .select({ invoice: invoicesTable })
            .from(certificatSources)
            .innerJoin(
              invoicesTable,
              eq(certificatSources.invoiceId, invoicesTable.id),
            )
            .where(eq(certificatSources.certificatId, id))
            .orderBy(invoicesTable.id)
            .for("update");
          if (
            lockedSources.some(
              ({ invoice }) =>
                invoice.projectId !== locked.projectId ||
                invoice.contractorId !== locked.contractorId,
            )
          ) {
            return { kind: "source_identity_mismatch" as const };
          }
          const [lockedContractor] = await tx
            .select()
            .from(contractorsTable)
            .where(eq(contractorsTable.id, locked.contractorId))
            .for("update");
          const [lockedMarche] = await tx
            .select()
            .from(marchesTable)
            .where(
              and(
                eq(marchesTable.projectId, locked.projectId),
                eq(marchesTable.contractorId, locked.contractorId),
              ),
            )
            .orderBy(marchesTable.id)
            .limit(1)
            .for("update");
          const exactInvoices = lockedSources.map(({ invoice }) => ({
            amountHt: invoice.amountHt,
            amountTtc: invoice.amountTtc,
          }));
          const hasExactInvoiceAuthority =
            locked.tvaEvidenceKind === "exact_invoices";
          let documentaryBasisDevis:
            | { amountHt: string; amountTtc: string }
            | undefined;
          if (locked.tvaEvidenceDevisId != null) {
            const [lockedDevis] = await tx
              .select()
              .from(devisTable)
              .where(eq(devisTable.id, locked.tvaEvidenceDevisId))
              .for("update");
            if (
              !lockedDevis ||
              lockedDevis.projectId !== locked.projectId ||
              lockedDevis.contractorId !== locked.contractorId
            ) {
              return { kind: "source_identity_mismatch" as const };
            }
            documentaryBasisDevis = {
              amountHt: lockedDevis.amountHt,
              amountTtc: lockedDevis.amountTtc,
            };
          }
          const preservesHistoricalDecision =
            (locked.tvaEvidenceKind === "signed_quotation" &&
              documentaryBasisDevis == null) ||
            locked.tvaEvidenceKind === "legacy";
          const legacySource =
            preservesHistoricalDecision &&
            locked.tvaRateSource !== "autoliquidation"
              ? (locked.tvaRateSource as Exclude<
                  TvaRateSource,
                  "autoliquidation"
                >)
              : null;
          const documentaryBasisInvoices = hasExactInvoiceAuthority
            ? exactInvoices
            : preservesHistoricalDecision &&
                locked.tvaRateSource !== "autoliquidation"
              ? undefined
              : documentaryBasisDevis
                ? undefined
                : [];
          const tvaDecision = await resolveCertificatTvaDecision({
            projectId: locked.projectId,
            contractorId: locked.contractorId,
            documentaryBasisInvoices,
            documentaryBasisDevis,
            legacyTvaDecision: legacySource
              ? {
                  ratePercent: locked.tvaRatePercent,
                  source: legacySource,
                }
              : undefined,
            lockedTvaContext: {
              contractor: lockedContractor ?? null,
              marche: lockedMarche ?? null,
            },
          });
          const lockedIsSolde = isSolde ?? locked.isSolde;
          const lockedRelease = lockedIsSolde
            ? releaseRetenue ?? locked.retenueReleased
            : false;
          const lockedPvOverrideReason = lockedIsSolde
            ? pvOverrideReason ?? locked.pvOverrideReason
            : null;
          const preserveAppliedBalance =
            retenueOverride === undefined &&
            await shouldPreserveAppliedInvoiceBalance(locked.id);
          const deductions = await resolveCertificatDeductions({
            projectId: locked.projectId,
            contractorId: locked.contractorId,
            totalWorksHt: body.totalWorksHt ?? locked.totalWorksHt,
            pvMvAdjustment:
              body.pvMvAdjustment ?? locked.pvMvAdjustment,
            previousPayments:
              body.previousPayments ?? locked.previousPayments,
            retenueOverride: preserveAppliedBalance
              ? locked.retenueGarantie
              : retenueOverride,
            prorataOverride,
            isSolde: lockedIsSolde,
            releaseRetenue: lockedRelease,
            pvOverride: lockedPvOverrideReason != null,
            excludeCertificatId: id,
            documentaryBasisInvoices,
            documentaryBasisDevis,
            legacyTvaDecision: legacySource
              ? {
                  ratePercent: locked.tvaRatePercent,
                  source: legacySource,
                }
              : undefined,
            resolvedTvaDecision: tvaDecision,
          });
          const releaseAudit = deductions.retenueReleased
            ? {
                retenueReleaseReason:
                  releaseReason ?? locked.retenueReleaseReason,
                retenueReleaseDate: locked.retenueReleased
                  ? locked.retenueReleaseDate
                  : new Date().toISOString().split("T")[0],
              }
            : {
                retenueReleaseReason: null,
                retenueReleaseDate: null,
              };
          const pvAudit = !deductions.isSolde
            ? {
                pvOverrideReason: null,
                pvOverrideByUserId: null,
                pvOverrideAt: null,
              }
            : pvOverrideReason != null &&
                pvOverrideReason !== locked.pvOverrideReason
              ? {
                  pvOverrideReason,
                  pvOverrideByUserId: req.session.userId ?? null,
                  pvOverrideAt: new Date(),
                }
              : {};
          const [updated] = await tx
            .update(certificatsTable)
            .set({
              ...body,
              ...deductions,
              ...releaseAudit,
              ...pvAudit,
              version: sql`${certificatsTable.version} + 1`,
            })
            .where(
              and(
                eq(certificatsTable.id, id),
                eq(certificatsTable.version, locked.version),
                sql`${certificatsTable.pdfStorageKey} is null`,
              ),
            )
            .returning();
          return updated
            ? { kind: "updated" as const, cert: updated }
            : { kind: "edit_conflict" as const };
        });
        if (outcome.kind === "not_found") {
          return res.status(404).json({ message: "Certificat not found" });
        }
        if (outcome.kind === "sealed") {
          return res.status(409).json({
            code: "CERTIFICAT_SEALED",
            message: `Certificat ${outcome.cert.certificateRef} has been issued and is sealed. Corrections require issuing a new certificat.`,
          });
        }
        if (outcome.kind === "identity_immutable") {
          return res.status(409).json({
            code: "CERTIFICATE_IDENTITY_IMMUTABLE",
            message:
              "L’entreprise d’un certificat de paiement ne peut pas être modifiée.",
          });
        }
        if (outcome.kind === "fixed") {
          return res.status(409).json({
            code:
              outcome.cert.acompteDevisId != null
                ? "CERTIFICAT_ACOMPTE_FIXED"
                : "SUPPLIER_CERTIFICATE_FIXED",
            message:
              "Les montants de ce certificat sont fixes et doivent être corrigés par réémission.",
          });
        }
        if (outcome.kind === "source_identity_mismatch") {
          return res.status(409).json({
            code: "CERTIFICATE_SOURCE_IDENTITY_MISMATCH",
            message:
              "Les factures sources ne correspondent plus au projet et à l’entreprise du certificat.",
          });
        }
        if (outcome.kind === "edit_conflict") {
          return res.status(409).json({
            code: "CERTIFICAT_EDIT_CONFLICT",
            message:
              "Le certificat a été modifié pendant votre enregistrement. Actualisez les montants puis réessayez.",
          });
        }
        return res.json(publicCertificatDto(outcome.cert));
      } catch (err) {
        const mapped = mapSoldeError(err);
        if (mapped) return res.status(mapped.status).json(mapped.body);
        const { code, constraint } = pgErrorInfo(err);
        if (code === "23505" && constraint === "certificats_solde_unique") {
          return res.status(409).json({
            code: "SOLDE_ALREADY_EXISTS",
            message:
              "Un certificat de solde existe déjà pour cette entreprise — un seul certificat de solde par marché.",
          });
        }
        throw err;
      }
    }

    // Task #451 — status/notes-only patches remain allowed on sealed rows;
    // anything touching financial/source inputs goes through the GUARDED
    // update (WHERE pdf_storage_key IS NULL) so a PATCH authorized against
    // an unsealed row can never commit after a concurrent seal.
    const patch: Partial<InsertCertificat> = body;
    const onlyLifecycleFields = Object.keys(patch).every((k) => k === "status" || k === "notes");
    if (
      onlyLifecycleFields &&
      retenueOverride === undefined &&
      prorataOverride === undefined &&
      releaseRetenue === undefined &&
      isSolde === undefined &&
      pvOverrideReason === undefined
    ) {
      const cert = await storage.updateCertificat(id, patch);
      if (!cert) return res.status(404).json({ message: "Certificat not found" });
      return res.json(publicCertificatDto(cert));
    }
    let cert;
    try {
      cert = await storage.updateCertificatUnsealed(id, patch, existing.version);
    } catch (err) {
      // Task #464 — single-solde race: two concurrent PATCHes can both pass
      // the resolver's friendly check; the partial unique index elects the
      // winner and the loser gets a friendly 409 instead of a 500.
      const { code, constraint } = pgErrorInfo(err);
      if (code === "23505" && constraint === "certificats_solde_unique") {
        return res.status(409).json({
          code: "SOLDE_ALREADY_EXISTS",
          message: "Un certificat de solde existe déjà pour cette entreprise — un seul certificat de solde par marché.",
        });
      }
      throw err;
    }
    if (!cert) {
      const current = await storage.getCertificat(id);
      if (!current) return res.status(404).json({ message: "Certificat not found" });
      if (!current.pdfStorageKey && current.version !== existing.version) {
        return res.status(409).json({
          code: "CERTIFICAT_EDIT_CONFLICT",
          message:
            "Le certificat a été modifié pendant votre enregistrement. Actualisez les montants puis réessayez.",
        });
      }
      // Row exists but the seal guard missed: sealed between our read and the write.
      return res.status(409).json({
        code: "CERTIFICAT_SEALED",
        message: `Certificat ${current.certificateRef} has been issued and is sealed. Corrections require issuing a new certificat.`,
        blockedFields: Object.keys(body).filter((k) => k !== "status" && k !== "notes"),
      });
    }
    res.json(publicCertificatDto(cert));
  },
);

router.post(
  "/api/certificats/:certId/preview",
  validateRequest({ params: certIdParams }),
  async (req, res) => {
    try {
      const certId = Number(req.params.certId);
      const cert = await storage.getCertificat(certId);
      if (!cert) return res.status(404).json({ message: "Certificat not found" });
      // Task #451 — sealed certificats always preview the pinned issued
      // bytes; drafts render ephemerally (nothing persisted).
      if (cert.pdfStorageKey) {
        const pinned = await getDocumentBuffer(cert.pdfStorageKey);
        const fallbackFileName =
          cert.certificateTrack === "supplier_direct_payment"
            ? `Certificat_Paiement_Direct_Fournisseur_${cert.certificateRef}.pdf`
            : `Certificat_${cert.certificateRef}.pdf`;
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename="${cert.pdfFileName || fallbackFileName}"`);
        return res.send(pinned);
      }
      if (cert.certificateTrack === "supplier_direct_payment") {
        const project = await storage.getProject(cert.projectId);
        if (
          !project?.archidocId ||
          !isSupplierDirectPaymentAllowedForProject(project.archidocId)
        ) {
          return res.status(409).json({
            code: SUPPLIER_DIRECT_PAYMENT_ROLLOUT_BLOCKED,
            message:
              "Le paiement direct fournisseur n'est pas encore activé pour ce projet. Aucun nouvel aperçu de certificat fournisseur ne peut être généré.",
          });
        }
      }
      const { pdfBuffer } = await generateCertificatPdf(certId, { mode: "preview" });
      const previewFileName =
        cert.certificateTrack === "supplier_direct_payment"
          ? `Certificat_Paiement_Direct_Fournisseur_${cert.certificateRef}.pdf`
          : `Certificat_${cert.certificateRef}.pdf`;
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${previewFileName}"`);
      res.send(pdfBuffer);
    } catch (err: unknown) {
      // Task #225 — surface the banking-gate blocker as 422 with the
      // French user message; the certificat preview UI shows it verbatim.
      if (err instanceof BankingDetailsMissingError) {
        return res.status(422).json({
          code: err.code,
          message: err.userMessageFr,
          contractorId: err.contractorId,
          contractorName: err.contractorName,
        });
      }
      if (err instanceof BankingMismatchError) {
        return res.status(422).json({
          code: err.code,
          message: err.userMessageFr,
          contractorId: err.contractorId,
          contractorName: err.contractorName,
          archidocIban: err.archidocIban,
          mismatches: err.mismatches,
        });
      }
      if (err instanceof SupplierPaymentReadinessError) {
        return res.status(409).json(supplierHandoffFailureBody(err));
      }
      if (err instanceof SupplierCertificateSourceError) {
        return res.status(409).json({
          code: err.code,
          message: err.message,
        });
      }
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ message: `Preview generation failed: ${message}` });
    }
  },
);

// Task #451 — download the pinned (sealed) certificat PDF. 404s on drafts:
// there is deliberately no durable PDF before issuance.
router.get(
  "/api/certificats/:id/pdf",
  validateRequest({ params: idParams }),
  async (req, res) => {
    try {
      const cert = await storage.getCertificat(Number(req.params.id));
      if (!cert) return res.status(404).json({ message: "Certificat not found" });
      if (!cert.pdfStorageKey) {
        return res.status(404).json({ code: "CERTIFICAT_NOT_SEALED", message: "Certificat has not been issued yet — no pinned PDF exists" });
      }
      const pinned = await getDocumentBuffer(cert.pdfStorageKey);
      const fallbackFileName =
        cert.certificateTrack === "supplier_direct_payment"
          ? `Certificat_Paiement_Direct_Fournisseur_${cert.certificateRef}.pdf`
          : `Certificat_${cert.certificateRef}.pdf`;
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${cert.pdfFileName || fallbackFileName}"`);
      res.setHeader("Content-Length", String(pinned.length));
      res.send(pinned);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ message: `Certificat PDF fetch failed: ${message}` });
    }
  },
);

// Task #451 — sources this certificat certifies (junction rows).
router.get(
  "/api/certificats/:id/sources",
  validateRequest({ params: idParams }),
  async (req, res) => {
    const cert = await storage.getCertificat(Number(req.params.id));
    if (!cert) return res.status(404).json({ message: "Certificat not found" });
    const sources = await storage.getCertificatSources(cert.id);
    const frozenSupplierInvoices =
      cert.certificateTrack === "supplier_direct_payment" &&
      cert.issuanceSnapshot &&
      typeof cert.issuanceSnapshot === "object"
        ? (
            cert.issuanceSnapshot as {
              supplierDirectPayment?: {
                sources?: {
                  invoices?: Array<{
                    invoiceId: number;
                    invoiceNumber: string;
                    invoiceDate: string | null;
                    amountHt: string;
                    tvaAmount: string;
                    amountTtc: string;
                  }>;
                };
              };
            }
          ).supplierDirectPayment?.sources?.invoices ?? []
        : [];
    const frozenByInvoiceId = new Map(
      frozenSupplierInvoices.map((invoice) => [invoice.invoiceId, invoice]),
    );
    const enriched = await Promise.all(
      sources.map(async (source) => {
        if (source.invoiceId == null) return { ...source, invoice: null };
        const frozen = frozenByInvoiceId.get(source.invoiceId);
        if (frozen) {
          return {
            ...source,
            invoice: {
              id: frozen.invoiceId,
              invoiceNumber: frozen.invoiceNumber,
              dateIssued: frozen.invoiceDate,
              amountHt: frozen.amountHt,
              tvaAmount: frozen.tvaAmount,
              amountTtc: frozen.amountTtc,
            },
          };
        }
        const invoice = await storage.getInvoice(source.invoiceId);
        return {
          ...source,
          invoice: invoice
            ? {
                id: invoice.id,
                invoiceNumber: invoice.invoiceNumber,
                dateIssued: invoice.dateIssued,
                amountHt: invoice.amountHt,
                tvaAmount: invoice.tvaAmount,
                amountTtc: invoice.amountTtc,
              }
            : null,
        };
      }),
    );
    res.json(enriched);
  },
);

// ─── Task #496 — one-click certificat from a contractor invoice ────────────
//
// The certificat is, in practice, the payment authorization for the
// contractor's facture. Instead of re-typing the cumulative figures in the
// manual dialog, the operator launches creation FROM the invoice: the server
// derives every input (cumulative works from the invoice's claim, previous
// payments from the prior certificat chain), resolves all deductions, and the
// FE shows them read-only for verification. The invoice→certificat link is
// recorded in `certificat_sources` at creation (the seal's own linking pass
// uses onConflictDoNothing, so no duplicate rows).

// Derivation + creation now live in the shared multi-facture service
// (server/services/certificat-from-invoices.service.ts); the single-invoice
// endpoints below are thin wrappers over the N-invoice versions.

/**
 * Final-certificate (solde) options for invoice-backed creation. Forwarded
 * unchanged to the deduction resolver, which owns the single-solde rule,
 * the retenue release amount and the PV de réception gate.
 */
interface FromInvoicesSoldeOptions {
  isSolde?: boolean;
  releaseRetenue?: boolean;
  releaseReason?: string;
  pvOverrideReason?: string;
}

async function buildPreviewPayload(
  invoiceIds: number[],
  res: import("express").Response,
  requestedIssueDate?: string,
  solde: FromInvoicesSoldeOptions = {},
) {
  const issueDate =
    requestedIssueDate ?? new Date().toISOString().split("T")[0];
  const result = await deriveCertificatFromInvoices(invoiceIds, { issueDate });
  if (!result.ok) return res.status(result.refusal.status).json(result.refusal.body);
  const d = result.derivation;
  const supplierReadiness =
    d.certificateTrack === "supplier_direct_payment"
      ? d.supplierDirectPayment.readiness
      : null;
  let deductions;
  let acompteRecovery: CertificatDeductionExplanation["acompteRecovery"] | null = null;
  if (d.certificateTrack === "supplier_direct_payment") {
    deductions = {
      retenueGarantie: "0.00",
      cumulativeProrataDeduction: "0.00",
      periodProrataDeduction: "0.00",
      cumulativeAcompteRecoupment: "0.00",
      periodAcompteRecoupment: "0.00",
      tvaRatePercent: d.supplierDirectPayment.tvaRatePercent,
      tvaAutoliquidation: false,
      tvaRateSource: "documentary",
      netToPayHt: d.supplierDirectPayment.netToPayHt,
      tvaAmount: d.supplierDirectPayment.tvaAmount,
      netToPayTtc: d.supplierDirectPayment.netToPayTtc,
      isSolde: false,
      retenueReleased: false,
      retenueReleaseAmount: "0.00",
    };
  } else {
    try {
      const resolved = await resolveCertificatDeductionsWithExplanation({
        projectId: d.projectId,
        contractorId: d.contractorId,
        totalWorksHt: d.totalWorksHt,
        pvMvAdjustment: "0.00",
        previousPayments: d.previousPayments,
        retenueOverride: d.preserveAppliedInvoiceBalance ? "0.00" : undefined,
        documentaryBasisInvoices: d.invoices.map((r) => ({
          amountHt: r.amountHt,
          amountTtc: r.amountTtc,
        })),
        isSolde: solde.isSolde,
        releaseRetenue: solde.releaseRetenue,
        pvOverride: solde.pvOverrideReason != null,
      });
      deductions = resolved.deductions;
      acompteRecovery = resolved.explanation.acompteRecovery ?? null;
    } catch (err) {
      const mapped = mapSoldeError(err);
      if (mapped) return res.status(mapped.status).json(mapped.body);
      throw err;
    }
  }
  const nextRef = await storage.getNextCertificateRef(d.projectId);
  // Backwards-compatible single-invoice fields alongside the multi shape.
  const firstRow = d.invoices[0];
  const publicDerivation =
    d.certificateTrack === "supplier_direct_payment"
      ? {
          ...d,
          supplierDirectPayment: {
            tvaRatePercent: d.supplierDirectPayment.tvaRatePercent,
            tvaAmount: d.supplierDirectPayment.tvaAmount,
            netToPayHt: d.supplierDirectPayment.netToPayHt,
            netToPayTtc: d.supplierDirectPayment.netToPayTtc,
          },
        }
      : d;
  return res.json({
    derivation: {
      ...publicDerivation,
      devisId: firstRow.devisId,
      mode: firstRow.mode,
    },
    deductions,
    acompteRecovery,
    supplierReadiness: supplierReadiness
      ? {
          supplierName: supplierReadiness.supplier.name,
          siret: supplierReadiness.supplier.siret,
          contactName:
            supplierReadiness.supplier.primaryContact?.name ?? null,
          contactEmail:
            supplierReadiness.supplier.primaryContact?.email ?? null,
          assignmentStatus:
            supplierReadiness.assignment.directPaymentStatus,
          assignmentValidFrom: supplierReadiness.assignment.validFrom,
          assignmentValidUntil: supplierReadiness.assignment.validUntil,
        }
      : null,
    issueDate,
    nextRef,
  });
}

async function handleCreateFromInvoices(
  invoiceIds: number[],
  res: import("express").Response,
  requestedIssueDate?: string,
  solde?: FromInvoicesSoldeOptions & { userId: number | null },
) {
  const issueDate =
    requestedIssueDate ?? new Date().toISOString().split("T")[0];
  const preview = await deriveCertificatFromInvoices(invoiceIds, { issueDate });
  if (!preview.ok) {
    return res
      .status(preview.refusal.status)
      .json(preview.refusal.body);
  }
  const identity: {
    projectId: number;
    contractorId: number;
    certificateTrack: CertificateTrack;
    issueDate: string;
  } = {
    projectId: preview.derivation.projectId,
    contractorId: preview.derivation.contractorId,
    certificateTrack: preview.derivation.certificateTrack,
    issueDate,
  };
  // Task #612 — mirror the same IBAN gate the preview handler relies on via
  // generateCertificatPdf. A cert created without an IBAN can never be
  // previewed or issued; block here with the same 422 code so the FE can
  // show the banking-missing message immediately, before any DB writes.
  const contractor = await storage.getContractor(identity.contractorId);
  if (
    identity.certificateTrack === "contractor_works" &&
    !contractor?.iban
  ) {
    return res.status(422).json({
      code: "BANKING_DETAILS_MISSING",
      message: `Coordonnées bancaires manquantes — à compléter dans Archi Doc`,
    });
  }

  try {
    const cert = await createCertificatFromInvoices(invoiceIds, { ...identity, solde });
    return res.status(201).json(publicCertificatDto(cert));
  } catch (err) {
    const { code, constraint } = pgErrorInfo(err);
    if (code === "23505" && constraint === "certificats_solde_unique") {
      return res.status(409).json({
        code: "SOLDE_ALREADY_EXISTS",
        message:
          "Un certificat de solde existe déjà pour cette entreprise — un seul certificat de solde par marché.",
      });
    }
    if (err instanceof InvoiceStateChangedError) {
      return res.status(409).json({ code: "INVOICE_STATE_CHANGED", message: "Une facture a changé pendant la création — actualisez et réessayez." });
    }
    if (err instanceof DerivationRefusedError) {
      return res.status(err.refusal.status).json(err.refusal.body);
    }
    const mapped = mapSoldeError(err);
    if (mapped) return res.status(mapped.status).json(mapped.body);
    throw err;
  }
}

// Read-only derivation preview powering the confirmation dialog.
router.get(
  "/api/invoices/:id/certificat-preview",
  validateRequest({ params: idParams }),
  async (req, res) => {
    await buildPreviewPayload([Number(req.params.id)], res);
  },
);

// One-click creation. Server-authoritative end to end: the request body is
// empty — every figure is derived here, never accepted from the client.
router.post(
  "/api/invoices/:id/create-certificat",
  rejectClientCertificateReference,
  rejectClientCertificateTva,
  validateRequest({
    params: idParams,
    body: z.object({ issueDate: certificateIssueDate.optional() }).strict().optional(),
  }),
  async (req, res) => {
    const invoiceId = Number(req.params.id);
    // Identity read only — everything financial is (re-)derived under the
    // chain lock inside the service transaction.
    const invoiceRef = await storage.getInvoice(invoiceId);
    if (!invoiceRef) return res.status(404).json({ code: "INVOICE_NOT_FOUND", message: "Facture introuvable." });
    await handleCreateFromInvoices([invoiceId], res, req.body?.issueDate);
  },
);

// ─── Multi-facture certificats — grouped creation from a selection ─────────
const fromInvoicesBody = z.object({
  invoiceIds: z.array(z.number().int().positive()).min(1).max(50),
  issueDate: certificateIssueDate.optional(),
  // Final certificate (solde) from the claim workspace. Same validated
  // request fields as the manual route; the resolver decides the money.
  isSolde: deductionOverrideShape.isSolde,
  releaseRetenue: deductionOverrideShape.releaseRetenue,
  releaseReason: deductionOverrideShape.releaseReason,
  pvOverrideReason: deductionOverrideShape.pvOverrideReason,
}).superRefine((value, ctx) => {
  if (value.releaseRetenue === true && !value.releaseReason) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["releaseReason"], message: "Une raison est requise pour libérer la retenue de garantie." });
  }
  if ((value.releaseRetenue || value.pvOverrideReason) && value.isSolde !== true) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["isSolde"], message: "La libération de retenue et la dérogation PV concernent uniquement le certificat de solde." });
  }
});

function soldeOptionsOf(body: z.infer<typeof fromInvoicesBody>): FromInvoicesSoldeOptions {
  return body.isSolde === true
    ? { isSolde: true, releaseRetenue: body.releaseRetenue, releaseReason: body.releaseReason, pvOverrideReason: body.pvOverrideReason }
    : {};
}

/** Load the selection, enforce URL-project ownership, return shared identity. */
async function checkSelectionProject(invoiceIds: number[], projectId: number, res: import("express").Response) {
  const uniqueIds = Array.from(new Set(invoiceIds));
  for (const id of uniqueIds) {
    const inv = await storage.getInvoice(id);
    if (!inv) {
      res.status(404).json({ code: "INVOICE_NOT_FOUND", message: "Facture introuvable." });
      return null;
    }
    if (inv.projectId !== projectId) {
      res.status(409).json({ code: "INVOICE_WRONG_PROJECT", message: "Une des factures sélectionnées n'appartient pas à ce projet." });
      return null;
    }
  }
  const first = await storage.getInvoice(uniqueIds[0]);
  return { uniqueIds };
}

router.post(
  "/api/projects/:projectId/certificats/from-invoices/preview",
  rejectClientCertificateTva,
  validateRequest({ params: projectIdParams, body: fromInvoicesBody }),
  async (req, res) => {
    const checked = await checkSelectionProject(req.body.invoiceIds, Number(req.params.projectId), res);
    if (!checked) return;
    await buildPreviewPayload(checked.uniqueIds, res, req.body.issueDate, soldeOptionsOf(req.body));
  },
);

router.post(
  "/api/projects/:projectId/certificats/from-invoices",
  rejectClientCertificateReference,
  rejectClientCertificateTva,
  validateRequest({ params: projectIdParams, body: fromInvoicesBody }),
  async (req, res) => {
    const checked = await checkSelectionProject(req.body.invoiceIds, Number(req.params.projectId), res);
    if (!checked) return;
    await handleCreateFromInvoices(
      checked.uniqueIds,
      res,
      req.body.issueDate,
      { ...soldeOptionsOf(req.body), userId: req.session?.userId ?? null },
    );
  },
);

// Task #496 — per-project invoice→certificat links (live certs only), powering
// the "Certifié" badge on invoice cards.
router.get(
  "/api/projects/:projectId/certificat-invoice-links",
  validateRequest({ params: projectIdParams }),
  async (req, res) => {
    const projectId = Number(req.params.projectId);
    const rows = await db
      .select({
        invoiceId: certificatSources.invoiceId,
        certificatId: certificatsTable.id,
        certificateRef: certificatsTable.certificateRef,
        certStatus: certificatsTable.status,
      })
      .from(certificatSources)
      .innerJoin(certificatsTable, eq(certificatSources.certificatId, certificatsTable.id))
      .where(eq(certificatsTable.projectId, projectId));
    res.json(rows.filter((r) => r.invoiceId != null && r.certStatus !== "superseded"));
  },
);

// Per-quotation certificate coverage for the quotation's money section.
router.get(
  "/api/devis/:id/certificat-coverage",
  validateRequest({ params: idParams }),
  async (req, res) => {
    res.json(await getDevisMoneyCoverage(Number(req.params.id)));
  },
);

router.post(
  "/api/projects/:projectId/certificats/:certId/send",
  validateRequest({ params: sendCertParams }),
  async (req, res) => {
    try {
      const certId = Number(req.params.certId);
      const projectId = Number(req.params.projectId);

      const cert = await storage.getCertificat(certId);
      if (!cert) return res.status(404).json({ message: "Certificat not found" });
      if (cert.projectId !== projectId) return res.status(400).json({ message: "Certificat does not belong to this project" });
      // Task #539 — archived projects must not emit payment instructions.
      // The UI disables Send on archived projects; enforce it server-side
      // too so no other surface (e.g. the dashboard alert) can bypass it.
      const project = await storage.getProject(projectId);
      if (project?.archivedAt) {
        return res.status(409).json({
          code: "PROJECT_ARCHIVED",
          message: "This project is archived — unarchive it before sending a certificat.",
        });
      }
      // Task #457 — a superseded certificat was replaced by a reissue; its
      // pinned PDF is corrected history and must never be (re)sent.
      if (cert.status === "superseded") {
        return res.status(409).json({
          code: "CERTIFICAT_SUPERSEDED",
          message: `Certificat ${cert.certificateRef} was superseded by a reissue and cannot be sent. Send the replacement instead.`,
        });
      }
      if (cert.certificateTrack === "supplier_direct_payment") {
        await assertSupplierCertificateDispatchValid(cert);
      }
      // Task #566 — final-payment gate at the last exit: a solde certificat
      // (already-sealed rows included, which skip the seal's resolver
      // recompute) must not go out without an approved PV de réception or a
      // recorded, audited override.
      if (cert.isSolde && cert.pvOverrideReason == null) {
        const projectMarches = await storage.getMarchesByProject(projectId);
        const marche = projectMarches.find((m) => m.contractorId === cert.contractorId);
        if (!isPvReceptionApproved(marche)) {
          return res.status(422).json({
            code: "PV_RECEPTION_REQUIRED",
            message:
              "Ce certificat de solde ne peut pas être envoyé : le PV de réception du marché n'est pas approuvé. Approuvez le PV (ou enregistrez une dérogation motivée sur le certificat) avant l'envoi.",
            marcheId: marche?.id ?? null,
            pvStatus: marche?.pvReceptionStatus ?? null,
          });
        }
      }

      if (cert.certificateTrack === "contractor_works") {
        const devisList = await storage.getDevisByProject(projectId);
        const contractorDevis = devisList.filter((d) => d.contractorId === cert.contractorId && d.status !== "void");
        const missingFields: string[] = [];
        for (const d of contractorDevis) {
          if (!d.lotId) missingFields.push(`Devis "${d.devisCode}" is missing lot assignment`);
          if (!d.descriptionUk || d.descriptionUk.trim() === "") missingFields.push(`Devis "${d.devisCode}" is missing English works description`);
        }
        if (missingFields.length > 0) {
          return res.status(400).json({
            message: "Cannot send certificat: some devis are missing required fields",
            errors: missingFields,
          });
        }
      }

      // Task #543 — one-click send: queue AND dispatch. sendCertificat()
      // only creates/requeues the communication rows; without the dispatch
      // below they sat "queued" forever until the user found them in the
      // Communications hub. sendCommunication() marks the row sent (and
      // chains the contractor notice) or flips it to a visible, retryable
      // FAILED row before rethrowing — never a silent queued row.
      const confirmed = req.body?.confirmWithoutArchitectInvoice === true;
      await requireArchitectInvoiceConfirmation(certId, confirmed);
      const commId = await sendCertificat(certId, { confirmWithoutArchitectInvoice: confirmed, userId: req.session.userId });
      try {
        await sendCommunication(commId, { sentByUserId: req.session.userId ?? null });
      } catch (sendErr: unknown) {
        // Concurrent request already holds the dispatch claim — no duplicate
        // email went out; report it without flagging a failure.
        if (sendErr instanceof CommunicationSendInProgressError) {
          const comm = await storage.getProjectCommunication(commId);
          return res.status(409).json({
            code: "CERTIFICAT_SEND_IN_PROGRESS",
            message: "This certificat is already being sent — check the Communications tab in a moment.",
            communication: comm,
          });
        }
        const message = sendErr instanceof Error ? sendErr.message : String(sendErr);
        const failedComm = await storage.getProjectCommunication(commId);
        // Idempotent double-click: the other request finished first and the
        // email is out — that is success, not an error.
        if (failedComm?.status === "sent") {
          return res.json(failedComm);
        }
        return res.status(502).json({
          code: "CERTIFICAT_SEND_FAILED",
          message: `Certificat email could not be sent: ${message}. The communication is marked failed — fix the issue and retry from the Communications tab.`,
          communication: failedComm,
        });
      }
      const comm = await storage.getProjectCommunication(commId);
      res.json(comm);
    } catch (err: unknown) {
      // Task #225 — same banking-gate translation as /preview.
      if (err instanceof BankingDetailsMissingError) {
        return res.status(422).json({
          code: err.code,
          message: err.userMessageFr,
          contractorId: err.contractorId,
          contractorName: err.contractorName,
        });
      }
      if (err instanceof BankingMismatchError) {
        return res.status(422).json({
          code: err.code,
          message: err.userMessageFr,
          contractorId: err.contractorId,
          contractorName: err.contractorName,
          archidocIban: err.archidocIban,
          mismatches: err.mismatches,
        });
      }
      if (err instanceof SupplierPaymentReadinessError) {
        return res.status(409).json(supplierHandoffFailureBody(err));
      }
      if (err instanceof SupplierCertificateSourceError) {
        return res.status(409).json({
          code: err.code,
          message: err.message,
        });
      }
      if (err instanceof SupplierCertificateDispatchError) {
        return res.status(409).json({
          code: err.code,
          message: err.message,
        });
      }
      // Task #605 — a source in the rendered annexe is already certified by
      // another live certificat: the seal refused (nothing was issued).
      if (err instanceof CertificatSourceConflictError) {
        return res.status(409).json({
          code: "CERTIFICAT_SOURCE_CONFLICT",
          message: err.message,
          conflictingInvoiceIds: err.conflictingInvoiceIds,
          claimingCertificateRefs: err.claimingCertificateRefs,
        });
      }
      if (err instanceof ArchitectInvoiceError) {
        return res.status(err.status).json({ code: err.code, message: err.message });
      }
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ message: `Failed to send certificat: ${message}` });
    }
  },
);

export default router;
