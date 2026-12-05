/**
 * Task #215 — Acompte (deposit) workflow routes.
 *
 * Mounted under `/api/devis/:id/acompte/*`. The "spec" fields
 * (`acompteRequired`, `acomptePercent`, `acompteAmountHt`,
 * `allowProgressBeforeAcompte`) are edited via the existing
 * PATCH /api/devis/:id endpoint — those columns are part of the
 * insert/update schema. THIS router only owns the lifecycle
 * transitions (link facture d'acompte, mark paid).
 */
import { Router } from "express";
import { z } from "zod";
import { allocateCertificateRef, storage } from "../storage";
import { requireAuth } from "../auth/middleware";
import { validateRequest } from "../middleware/validate";
import { rejectClientCertificateReference } from "../middleware/certificate-reference";
import { rejectClientCertificateTva } from "../middleware/certificate-tva";
import { confirmNoInvoiceAcomptePayment, createInvoicedDepositCertificate, linkAcompteInvoiceTx, markAcompteInvoicePaidTx, resolveAcompteAmounts, resolveAutomaticAcompteCertificateAmountsTx } from "../services/acompte.service";
import { db } from "../db";
import { certificats, devis as devisTable } from "@shared/schema";
import { eq, sql } from "drizzle-orm";
import { TvaEvidenceRequiredError } from "../services/certificat-deductions.service";
import { verifyCheckedDepositVersionTx } from "../services/claim-workspace.service";

// Unwrap pg error info (drizzle wraps the driver error in `cause`).
function pgErrorInfo(err: unknown): { code?: string; constraint?: string } {
  let e = err as { code?: string; constraint?: string; cause?: unknown } | null;
  while (e && typeof e === "object" && !e.code && e.cause) e = e.cause as typeof e;
  return { code: e?.code, constraint: e?.constraint };
}

const router = Router();
const idParams = z.object({ id: z.coerce.number().int().positive() });
const linkBodySchema = z.object({ invoiceId: z.coerce.number().int().positive() }).strict();

router.post(
  "/api/devis/:id/acompte/link-invoice",
  requireAuth,
  validateRequest({ params: idParams, body: linkBodySchema }),
  async (req, res) => {
    const devisId = Number(req.params.id);
    const invoiceId = Number(req.body.invoiceId);
    const devis = await storage.getDevis(devisId);
    if (!devis) return res.status(404).json({ message: "Devis not found" });
    if (!devis.acompteRequired) {
      return res.status(409).json({ message: "Devis n'a pas d'acompte requis", code: "acompte_not_required" });
    }
    // Task #491 — mutual exclusion with the no-invoice path: once a live
    // acompte certificat exists, the deposit is authorised without an
    // invoice; linking a facture d'acompte on top would double-authorise.
    // The check, transition and write happen in ONE transaction under a
    // devis row lock (see linkAcompteInvoiceTx) — the same lock the
    // generate-certificat route takes, so the two paths are serialised.
    const invoice = await storage.getInvoice(invoiceId);
    if (!invoice) return res.status(404).json({ message: "Invoice not found" });
    if (invoice.devisId !== devisId) {
      return res.status(409).json({ message: "Invoice does not belong to this devis", code: "acompte_invoice_mismatch" });
    }
    const result = await linkAcompteInvoiceTx({ devisId, invoiceId });
    if (!result.ok) {
      if (result.code === "devis_not_found") return res.status(404).json({ message: "Devis not found" });
      if (result.code === "invoice_not_found") return res.status(404).json({ message: "Invoice not found" });
      if (result.code === "acompte_invoice_mismatch") return res.status(409).json({ message: "Invoice does not belong to this devis", code: result.code });
      if (result.code === "acompte_certificat_exists") {
        return res.status(409).json({
          message: `An acompte certificat (${result.certificateRef}) already covers this deposit — no facture d'acompte can be linked.`,
          code: "acompte_certificat_exists",
          certificatId: result.certificatId,
        });
      }
      return res.status(409).json({
        message: `Cannot link the facture d'acompte from state "${result.currentState}"`,
        code: "acompte_invalid_transition",
        currentState: result.currentState,
      });
    }
    res.json(result.devis);
  },
);

// Retained for request compatibility only. A supplied date is never payment
// evidence: invoice-linked payment comes exclusively from invoice.datePaid.
const markPaidBodySchema = z
  .object({
    datePaid: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

// Task #686: this intentionally does not share the broad mark-paid endpoint.
// The literal confirmation and source evidence make the exceptional
// no-supplier-invoice path explicit and auditable.
const confirmNoInvoiceBodySchema = z.object({
  confirmed: z.literal(true),
  sourceIntakeDocumentId: z.coerce.number().int().positive(),
  paymentReference: z.string().trim().min(1).max(500),
  paidAt: z.string().datetime({ offset: true }),
}).strict();

router.post(
  "/api/devis/:id/acompte/confirm-paid-no-invoice",
  requireAuth,
  rejectClientCertificateReference,
  rejectClientCertificateTva,
  validateRequest({ params: idParams, body: confirmNoInvoiceBodySchema }),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof confirmNoInvoiceBodySchema>;
      const result = await confirmNoInvoiceAcomptePayment({
        devisId: Number(req.params.id),
        sourceIntakeDocumentId: body.sourceIntakeDocumentId,
        paymentReference: body.paymentReference,
        paidAt: new Date(body.paidAt),
        confirmedByUserId: Number(req.session.userId),
      });
      if (result.outcome === "not_found") return res.status(404).json({ message: "Devis not found" });
      if (result.outcome === "invalid") return res.status(409).json({ message: result.message, code: result.code });
      return res.status(result.replayed ? 200 : 201).json({
        certificatId: result.certificatId,
        replayed: result.replayed,
      });
    } catch (err) {
      if (err instanceof TvaEvidenceRequiredError) {
        return res.status(422).json({ code: err.code, message: err.message });
      }
      next(err);
    }
  },
);

router.post(
  "/api/devis/:id/acompte/mark-paid",
  requireAuth,
  validateRequest({ params: idParams, body: markPaidBodySchema }),
  async (req, res) => {
    const result = await markAcompteInvoicePaidTx(Number(req.params.id));
    if (result.ok) return res.json(result.devis);
    if (result.code === "devis_not_found") return res.status(404).json({ message: "Devis not found" });
    return res.status(409).json({
      message: result.code === "acompte_invalid_transition"
        ? "Only a deposit with a linked deposit invoice can be marked paid."
        : "The linked deposit invoice is missing or belongs to another quotation.",
      code: result.code,
      currentState: result.currentState,
    });
  },
);

/**
 * Task #491 — one-click ACOMPTE (opening/deposit) certificat, no supplier
 * invoice. Preconditions: devis signed off by the client, acompte required
 * with a resolvable amount, lifecycle still 'pending' (an 'invoiced' devis
 * has a facture d'acompte and must use the invoice path), and no live
 * acompte certificat yet (DB partial unique index makes this race-free).
 *
 * The money is fixed here from the devis's own acompte spec — no retenue,
 * no prorata, no recoupment, no previous payments — and is never
 * re-resolved by the seal. TVA follows the devis's own HT→TTC ratio
 * (documentary evidence), matching what a facture d'acompte would state.
 */
router.post(
  "/api/devis/:id/acompte/generate-certificat",
  requireAuth,
  rejectClientCertificateReference,
  rejectClientCertificateTva,
  validateRequest({
    params: idParams,
    // claimVersion: sent by the claim workspace — the Devis deposit version
    // the architect recorded "Claim checked" against. Legacy callers omit it.
    body: z.object({ claimVersion: z.string().regex(/^[0-9a-f]{64}$/).optional() }).strict().optional(),
  }),
  async (req, res) => {
    const devisId = Number(req.params.id);
    const claimVersion: string | undefined = req.body?.claimVersion;
    const devis = await storage.getDevis(devisId);
    if (!devis) return res.status(404).json({ message: "Devis not found" });
    if (!devis.acompteRequired) {
      return res.status(409).json({ message: "Devis n'a pas d'acompte requis", code: "acompte_not_required" });
    }
    if (devis.status === "void" || devis.signOffStage === "void") {
      return res.status(409).json({ message: "Devis is void", code: "acompte_devis_void" });
    }
    if (devis.signOffStage !== "client_signed_off") {
      return res.status(409).json({
        message: "The devis must be signed by the client before generating the acompte certificat.",
        code: "acompte_devis_not_signed",
      });
    }
    if (devis.acompteState === "invoiced") {
      // A claimVersion is only ever sent for a no-invoice deposit check. If
      // an invoice has been linked since, the architect never reviewed its
      // figures: refuse rather than certify amounts they did not check.
      if (claimVersion !== undefined) {
        return res.status(409).json({
          message: "The deposit changed since you checked it, or it has not been checked. Refresh, check the amount again, then prepare the certificate.",
          code: "claim_check_stale",
        });
      }
      // The linked facture d'acompte is the evidence: certify its figures.
      try {
        const result = await createInvoicedDepositCertificate(devisId);
        if (result.ok) return res.status(201).json(result.certificat);
        const messages: Record<typeof result.code, string> = {
          devis_not_found: "Devis not found",
          acompte_invalid_transition: "The deposit changed while creating the certificate — refresh and retry.",
          acompte_devis_not_signed: "The devis must be signed by the client before certifying the deposit.",
          acompte_invoice_missing: "The linked deposit invoice could not be found.",
          acompte_invoice_mismatch: "The linked deposit invoice belongs to another quotation or contractor.",
          acompte_invoice_not_approved: "Approve the deposit invoice before certifying it.",
          acompte_certificat_exists: `A deposit certificate already exists for this devis${result.certificateRef ? ` (${result.certificateRef})` : ""}.`,
          acompte_invoice_already_certified: `The deposit invoice is already certified${result.certificateRef ? ` by ${result.certificateRef}` : ""}.`,
        };
        return res
          .status(result.code === "devis_not_found" ? 404 : 409)
          .json({ message: messages[result.code], code: result.code, certificateRef: result.certificateRef });
      } catch (err) {
        const { code, constraint } = pgErrorInfo(err);
        if (code === "23505" && constraint === "certificats_acompte_devis_unique") {
          return res.status(409).json({
            message: "A deposit certificate already exists for this devis.",
            code: "acompte_certificat_exists",
          });
        }
        throw err;
      }
    }
    if (devis.acompteState !== "pending") {
      return res.status(409).json({
        message: `Cannot generate an acompte certificat from state "${devis.acompteState}".`,
        code: "acompte_invalid_transition",
        currentState: devis.acompteState,
      });
    }
    // Pre-lock sanity check only (friendly error before allocating a ref);
    // the authoritative amounts are re-derived from the LOCKED row inside
    // the transaction so a concurrent spec edit can't issue a stale amount.
    if (!resolveAcompteAmounts(devis)) {
      return res.status(409).json({
        message: "No acompte amount configured on the devis (set a % or an HT amount first).",
        code: "acompte_amount_missing",
      });
    }
    const existingCerts = await storage.getCertificatsByProjectAndContractor(devis.projectId, devis.contractorId);
    const existingAcompte = existingCerts.find((c) => c.acompteDevisId === devisId && c.status !== "superseded");
    if (existingAcompte) {
      return res.status(409).json({
        message: `An acompte certificat already exists for this devis (${existingAcompte.certificateRef}).`,
        code: "acompte_certificat_exists",
        certificateRef: existingAcompte.certificateRef,
        certificatId: existingAcompte.id,
      });
    }

    try {
      // One transaction, devis row locked FOR UPDATE: the state re-check,
      // the certificat INSERT and the resolved-amount persistence commit
      // together, so a concurrent link-invoice / mark-paid / second click
      // can neither slip between the guard and the insert nor leave a
      // live deposit certificat whose amount the recoupment engine
      // (which sums paid devis' acompteAmountHt) cannot see.
      const cert = await db.transaction(async (tx) => {
          const nextRef = await allocateCertificateRef(tx, devis.projectId);
          const [locked] = await tx
            .select()
            .from(devisTable)
            .where(eq(devisTable.id, devisId))
            .for("update");
          // Re-validate EVERY eligibility condition from the locked row —
          // a concurrent edit may have cleared acompteRequired, voided the
          // devis, or moved the lifecycle on since the pre-lock read.
          if (
            !locked ||
            !locked.acompteRequired ||
            locked.status === "void" ||
            locked.signOffStage === "void" ||
            locked.acompteState !== "pending" ||
            locked.signOffStage !== "client_signed_off" ||
            // nextRef was allocated for the pre-lock project — a concurrent
            // reassignment would mis-sequence the certificate reference.
            locked.projectId !== devis.projectId ||
            locked.contractorId !== devis.contractorId
          ) {
            const e = new Error("acompte_state_changed");
            (e as Error & { acompteStateChanged?: boolean }).acompteStateChanged = true;
            throw e;
          }
          // Workspace callers certify exactly the checked figures.
          if (claimVersion !== undefined && !(await verifyCheckedDepositVersionTx(tx, locked, claimVersion))) {
            const e = new Error("claim_check_stale");
            (e as Error & { claimCheckStale?: boolean }).claimCheckStale = true;
            throw e;
          }
          // Authoritative money: derived from the LOCKED row, not the
          // pre-lock read — a concurrent spec edit is either committed
          // before our lock (we see it) or blocked until we commit.
          const amounts = await resolveAutomaticAcompteCertificateAmountsTx(tx, locked);
          if (!amounts) {
            const e = new Error("acompte_amount_missing");
            (e as Error & { acompteAmountMissing?: boolean }).acompteAmountMissing = true;
            throw e;
          }
          const [created] = await tx
            .insert(certificats)
            .values({
              // All identity fields from the LOCKED row, never the pre-lock read.
              projectId: locked.projectId,
              contractorId: locked.contractorId,
              certificateRef: nextRef,
              dateIssued: new Date().toISOString().split("T")[0],
              totalWorksHt: amounts.amountHt.toFixed(2),
              pvMvAdjustment: "0.00",
              previousPayments: "0.00",
              retenueGarantie: "0.00",
              cumulativeProrataDeduction: "0.00",
              periodProrataDeduction: "0.00",
              cumulativeAcompteRecoupment: "0.00",
              periodAcompteRecoupment: "0.00",
              tvaRatePercent: amounts.tvaDecision.ratePercent.toFixed(2),
              tvaAutoliquidation: amounts.tvaDecision.autoliquidation,
              tvaRateSource: amounts.tvaDecision.source,
              tvaEvidenceKind:
                amounts.tvaDecision.source === "documentary"
                  ? "signed_quotation"
                  : "configuration",
              netToPayHt: amounts.amountHt.toFixed(2),
              tvaAmount: amounts.tvaAmount.toFixed(2),
              netToPayTtc: amounts.amountTtc.toFixed(2),
              notes: `Acompte (opening/deposit) on devis ${locked.devisCode} — no supplier invoice; recovered progressively from the following progress certificats.`,
              acompteDevisId: devisId,
            })
            .returning();
          // Percent-only spec: persist the resolved HT amount atomically.
          if (locked.acompteAmountHt == null || !(parseFloat(locked.acompteAmountHt) > 0)) {
            await tx
              .update(devisTable)
              .set({ acompteAmountHt: amounts.amountHt.toFixed(2), updatedAt: sql`now()` })
              .where(eq(devisTable.id, devisId));
          }
          return created;
      });
      return res.status(201).json(cert);
    } catch (err) {
      if ((err as { acompteStateChanged?: boolean }).acompteStateChanged) {
        return res.status(409).json({
          message: "The devis changed while generating the acompte certificat — refresh and retry.",
          code: "acompte_state_changed",
        });
      }
      if ((err as { claimCheckStale?: boolean }).claimCheckStale) {
        return res.status(409).json({
          message: "The deposit changed since you checked it, or it has not been checked. Refresh, check the amount again, then prepare the certificate.",
          code: "claim_check_stale",
        });
      }
      if ((err as { acompteAmountMissing?: boolean }).acompteAmountMissing) {
        return res.status(409).json({
          message: "No acompte amount configured on the devis (set a % or an HT amount first).",
          code: "acompte_amount_missing",
        });
      }
      if (err instanceof TvaEvidenceRequiredError) {
        return res.status(422).json({ code: err.code, message: err.message });
      }
      const { code, constraint } = pgErrorInfo(err);
      if (code === "23505" && constraint === "certificats_acompte_devis_unique") {
        return res.status(409).json({
          message: "An acompte certificat already exists for this devis.",
          code: "acompte_certificat_exists",
        });
      }
      throw err;
    }
  },
);

export default router;
