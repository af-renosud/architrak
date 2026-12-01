import express, { Router } from "express";
import { z } from "zod";
import { storage } from "../storage";
import { assignDevisToCatalogLot } from "../services/devis-lot-assignment.service";
import { contextGenerationStatus, startContextGeneration, generateEmptyLineContext } from "../services/quotation-context-generation";
import { ContextResearchError } from "../services/quotation-context-research";
import { requireAuth } from "../auth/middleware";
import {
  insertDevisSchema,
  insertDevisLineItemSchema,
  insertAvenantSchema,
  type InsertDevis,
  type InsertDevisLineItem,
  type InsertAvenant,
} from "@shared/schema";
import { upload } from "../middleware/upload";
import { processDevisUpload } from "../services/devis-upload.service";
import { enqueueReconciliation } from "../services/reconciliation/reconciliation-queue.service";
import { rescrapeDevis } from "../services/devis-rescrape.service";
import { startQuotationRescrape } from "../services/quotation-rescrape-jobs";
import { quotationActionDecision } from "../services/quotation-approval-guard";
import { commitQuotationApprovalStage } from "../services/quotation-stage-commit";
import { translationCoverageBlocker } from "../services/quotation-translation-coverage";
import { commitTranslationApproval } from "../services/translation-approval-commit";
import { quotationReviewReadiness } from "../services/quotation-review-readiness";
import { loadQuotationDecisionSnapshot } from "../services/quotation-decision-snapshot";
import { evaluateQuotationDecision } from "../services/quotation-decision";
import { quotationWorkingVersion } from "../services/quotation-working-version";
import { duplicateCorrection, getDuplicateCorrectionHistory, CorrectionError } from "../services/duplicate-extraction";
import { extractionRowCorrection } from "../services/extraction-row-correction";
import { extractionCorrectionSchema } from "../../shared/extraction-row-correction";
import { reopenDevisDraft } from "../services/draft-reopen.service";
import { confirmDevisAndMirror, assignTagsForInsertedItems, DevisConfirmGuardError } from "../services/benchmark-ingest.service";
import { PdfPasswordProtectedError } from "../gmail/document-parser";
import { DEVIS_UPLOAD_ERROR_CODES } from "../../shared/devis-upload-errors";
import { getDocumentStream } from "../storage/object-storage";
import { signedPdfFileName } from "../services/devis-signed-pdf.service";
import { validateExtraction, type ValidationWarning } from "../services/extraction-validator";
import { checkLotReferencesAgainstCatalog } from "../services/lot-reference-validator";
import type { ParsedDocument } from "../gmail/document-parser";
import { roundCurrency } from "../../shared/financial-utils";
import { evaluateInsuranceGate } from "../services/insurance-verdict";
import { getProjectDevisReadiness } from "../services/devis-readiness";
import { requiresStageReopenConfirmation } from "@shared/devis-stage-recovery";
import { evaluateManualStageTransition } from "../services/devis-stage-guard.service";
import {
  reconcileAdvisories,
  getAdvisoriesForDevis,
  acknowledgeAdvisoryForSubject,
} from "../services/advisory-reconciler";
import { validateRequest } from "../middleware/validate";
import { translateDevis, retranslateSingleLine, triggerDevisTranslation } from "../services/devis-translation";
import {
  generateCostAnalysisDraft,
  saveCostAnalysisText,
  confirmCostAnalysis,
  removeCostAnalysis,
  isCostAnalysisQuotationChanged,
} from "../services/devis-cost-analysis";
import { GeminiTimeoutError } from "../services/gemini";
import { normalizeDevisText, normalizeLineItemText, toSentenceCase } from "../lib/sentence-case";
import {
  composeDevisCode,
  findNextLotSequence,
  isLotSequenceTaken,
  validateDevisCodeParts,
  type DevisCodeParts,
} from "../lib/devis-code";
import {
  generateDevisTranslationPdf,
  generateCombinedPdf,
  getValidatedCachedPdfKey,
} from "../communications/devis-translation-generator";
import {
  devisTranslationLineSchema,
  devisTranslationHeaderSchema,
} from "@shared/schema";
import {
  getLineContextsForDevis,
  saveLineContext,
  uploadLineContextAsset,
  getOwnedContextAsset,
  deleteContextAssetObjects,
  LineContextError,
} from "../services/devis-line-context";
import { CONTEXT_ASSET_MAX_BYTES } from "@shared/context-doc";
import { hasArchitectCorrection, hasQuotationSourceBaseline } from "../services/architect-quotation-correction";
import { getReplacementHistory, getReplacementOptions, replaceQuotation, replaceQuotationSchema, ReplacementError } from "../services/quotation-replacement.service";
import { getCarryForwardPreview, recoverCarryForward } from "../services/quotation-carry-forward";
import { carryForwardSchema } from "@shared/quotation-carry-forward";

const router = Router();

/**
 * Render a numeric `totalHt` (stored as a Drizzle numeric → string like
 * "18500.00") in fr-FR thousands/decimal form ("18 500,00") for embedding in
 * the auto-suggested line-item check question. Falls back to the raw value if
 * parsing fails so we never throw inside the line-item PATCH handler.
 */
function formatLineTotalForSuggestion(totalHt: string | null): string {
  if (!totalHt) return "—";
  const n = Number(totalHt);
  if (!Number.isFinite(n)) return totalHt;
  return new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

const idParams = z.object({ id: z.coerce.number().int().positive() });
const projectIdParams = z.object({ projectId: z.coerce.number().int().positive() });
const devisIdParams = z.object({ devisId: z.coerce.number().int().positive() });
const advisoryAckParams = z.object({
  id: z.coerce.number().int().positive(),
  advisoryId: z.coerce.number().int().positive(),
});

const createDevisBodySchema = insertDevisSchema.omit({ projectId: true });
// PATCH /api/devis/:id accepts the structured lot-code parts as a virtual
// `lotCode` field alongside any of the underlying columns. The handler
// validates uniqueness, composes `devisCode`, and persists the three
// structured columns; raw `lotCatalogId` / `lotRefText` / `lotSequence`
// in the body are ignored when `lotCode` is supplied.
const lotCodePatchSchema = z
  .object({
    lotCatalogId: z.number().int().positive().nullable().optional(),
    lotRefText: z.string().trim().min(1),
    lotSequence: z.number().int().min(1),
    lotDescription: z.string().trim().min(1),
  })
  .optional();
const updateDevisSchema = insertDevisSchema.partial().extend({
  lotCode: lotCodePatchSchema,
});
const createLineItemBodySchema = insertDevisLineItemSchema.omit({ devisId: true });
const updateLineItemSchema = insertDevisLineItemSchema.partial();
const createAvenantBodySchema = insertAvenantSchema.omit({ devisId: true });
const updateAvenantSchema = insertAvenantSchema.partial();

const lotCodePartsSchema = z
  .object({
    lotCatalogId: z.number().int().positive().nullable().optional(),
    lotRefText: z.string().trim().min(1),
    lotSequence: z.number().int().min(1),
    lotDescription: z.string().trim().min(1),
  })
  .optional();

const devisConfirmSchema = z.object({
  amountHt: z.coerce.number().nonnegative().optional(),
  amountTtc: z.coerce.number().nonnegative().optional(),
  devisCode: z.string().min(1).optional(),
  devisNumber: z.string().optional(),
  descriptionFr: z.string().optional(),
  dateSent: z.string().optional(),
  // Per-devis architect-commission override. null = inherit project rate,
  // 0..100 = explicit per-devis rate (use 0 for any work the firm doesn't
  // charge a commission on — e.g. professional services, in-kind, etc.).
  feePercentageOverride: z.union([z.coerce.number().min(0).max(100), z.null()]).optional(),
  lotCode: lotCodePartsSchema,
  manualReviewConfirmed: z.literal(true).optional(),
  sourceTotalsReason: z.string().trim().min(1).max(2000).optional(),
}).strict();
type DevisConfirmInput = z.infer<typeof devisConfirmSchema>;

router.get("/api/projects/:projectId/devis", async (req, res) => {
  const devisList = await storage.getDevisByProject(Number(req.params.projectId));
  res.json(devisList);
});

// Task #374 — ONE batch readiness call per list render (never per-card).
// Powers the Review · Translation · Ready · Signature strip on collapsed
// devis rows. Insurance here is mirror-only (cheap); the live Archidoc
// verdict stays authoritative at send time.
router.get("/api/projects/:projectId/devis-readiness", async (req, res) => {
  const projectId = Number(req.params.projectId);
  if (!Number.isInteger(projectId) || projectId <= 0) {
    return res.status(400).json({ message: "Invalid project id" });
  }
  res.json(await getProjectDevisReadiness(projectId));
});

const nextLotNumberQuerySchema = z.object({
  lotRef: z.string().trim().min(1, "lotRef is required"),
  excludeDevisId: z.coerce.number().int().positive().optional(),
});

router.get(
  "/api/projects/:projectId/devis/next-lot-number",
  validateRequest({ params: projectIdParams, query: nextLotNumberQuerySchema }),
  async (req, res) => {
    const projectId = Number(req.params.projectId);
    const lotRef = String(req.query.lotRef);
    const excludeDevisId = req.query.excludeDevisId
      ? Number(req.query.excludeDevisId)
      : undefined;
    const next = await findNextLotSequence(projectId, lotRef, { excludeDevisId });
    // Response key is `nextLotSequence` to match the client contract and
    // signal "the next free number for this (project, lotRef)" — distinct
    // from the row's persisted `lotSequence`.
    res.json({ lotRef, nextLotSequence: next });
  },
);

/**
 * Validate the structured lot-code parts and produce the DB updates that
 * persist them (lotCatalogId, lotRefText, lotSequence) plus the composed
 * `devisCode`. Returns either an error response payload or the updates
 * to merge into the storage.updateDevis call.
 *
 * Uniqueness is checked against the project (case-insensitive on lotRef);
 * on collision the response includes a fresh `nextLotSequence` suggestion
 * so the form can re-populate immediately without a second round-trip.
 */
type LotCodeUpdatesResult =
  | { ok: true; updates: Record<string, unknown>; composedCode: string }
  | { ok: false; status: number; body: Record<string, unknown> };

async function buildLotCodeUpdates(
  projectId: number,
  lotCode: NonNullable<z.infer<typeof lotCodePartsSchema>>,
  opts: { excludeDevisId?: number },
): Promise<LotCodeUpdatesResult> {
  const parts: DevisCodeParts = {
    lotRef: lotCode.lotRefText,
    lotSequence: lotCode.lotSequence,
    description: lotCode.lotDescription,
  };
  const errors = validateDevisCodeParts(parts);
  if (errors.length > 0) {
    return {
      ok: false,
      status: 400,
      body: { message: errors[0].message, code: "devis_code_invalid", errors },
    };
  }
  if (lotCode.lotCatalogId != null) {
    const entry = await storage.getLotCatalogEntry(lotCode.lotCatalogId);
    if (!entry) {
      return {
        ok: false,
        status: 404,
        body: { message: "Lot catalog entry not found", code: "lot_catalog_not_found" },
      };
    }
    if (entry.code.toLowerCase() !== lotCode.lotRefText.trim().toLowerCase()) {
      return {
        ok: false,
        status: 400,
        body: {
          message: "Lot reference does not match the selected catalog entry",
          code: "devis_code_catalog_mismatch",
        },
      };
    }
  }
  const taken = await isLotSequenceTaken(
    projectId,
    lotCode.lotRefText,
    lotCode.lotSequence,
    { excludeDevisId: opts.excludeDevisId },
  );
  if (taken) {
    const next = await findNextLotSequence(projectId, lotCode.lotRefText, {
      excludeDevisId: opts.excludeDevisId,
    });
    return {
      ok: false,
      status: 409,
      body: {
        message: `Devis number ${lotCode.lotSequence} already exists for lot "${lotCode.lotRefText}". The next available number is ${next}.`,
        code: "devis_lot_sequence_taken",
        nextLotSequence: next,
      },
    };
  }
  const composedCode = composeDevisCode(parts);
  return {
    ok: true,
    composedCode,
    updates: {
      lotCatalogId: lotCode.lotCatalogId ?? null,
      lotRefText: lotCode.lotRefText.trim().toUpperCase(),
      lotSequence: lotCode.lotSequence,
      devisCode: composedCode,
    },
  };
}

router.post(
  "/api/projects/:projectId/devis",
  validateRequest({ params: projectIdParams, body: createDevisBodySchema }),
  async (req, res) => {
    // Seal accountingState: a freshly created devis must start `provisional` and
    // can only move through the audited reconciliation/resolution state machine.
    // The explicit `accountingState` below is the LAST key, so it overrides any
    // client-supplied value in the spread (mirrors the PATCH seal).
    const projectId = Number(req.params.projectId);
    const d = await storage.createDevis({
      ...normalizeDevisText({ ...req.body }),
      projectId,
      accountingState: "provisional",
    });
    void enqueueReconciliation(projectId);
    res.status(201).json(d);
  },
);

router.post(
  "/api/projects/:projectId/devis/upload",
  upload.single("file"),
  validateRequest({ params: projectIdParams }),
  async (req, res) => {
    try {
      const projectId = Number(req.params.projectId);
      const file = req.file;
      if (!file) return res.status(400).json({ message: "No file provided", code: DEVIS_UPLOAD_ERROR_CODES.NO_FILE_PROVIDED });

      const result = await processDevisUpload(projectId, file);
      if (result.success) {
        // Task #232 — a freshly ingested devis lands `provisional`. Kick the
        // per-project reconciliation pass so it gets its first deterministic
        // promotion (→ active when no unresolved overlap) or supersession.
        // Idempotent + coalescing + never moves money inline. Fire-and-forget;
        // failures self-retry via the sweeper. Mirrors the intake-queue path.
        void enqueueReconciliation(projectId);
      }
      res.status(result.status).json(result.data);
    } catch (err: unknown) {
      if (err instanceof PdfPasswordProtectedError) {
        return res.status(422).json({ message: err.message, code: DEVIS_UPLOAD_ERROR_CODES.PDF_PASSWORD_PROTECTED });
      }
      const message = err instanceof Error ? err.message : String(err);
      // assertPdfMagic and similar guards attach a numeric `.status` (e.g. 415)
      // on the thrown Error. Preserve it so the client sees the right HTTP
      // status and stable code instead of a collapsed 500.
      const statusFromErr =
        err && typeof err === "object" && typeof (err as { status?: unknown }).status === "number"
          ? (err as { status: number }).status
          : null;
      if (statusFromErr === 415) {
        return res.status(415).json({ message, code: DEVIS_UPLOAD_ERROR_CODES.PDF_INVALID_MAGIC });
      }
      console.error("[Devis Upload] Error:", message);
      res
        .status(statusFromErr ?? 500)
        .json({ message: `Upload/parse failed: ${message}`, code: DEVIS_UPLOAD_ERROR_CODES.DEVIS_UPLOAD_FAILED });
    }
  },
);

router.get("/api/projects/:projectId/devis-replacements", requireAuth,
  validateRequest({ params: projectIdParams }), async (req, res) => {
    try { res.json(await getReplacementHistory(Number(req.params.projectId))); }
    catch { res.status(500).json({ message: "Could not load replacement history." }); }
  });
router.get("/api/devis/:id/replacement-options", requireAuth,
  validateRequest({ params: idParams }), async (req, res) => {
    try { res.json(await getReplacementOptions(Number(req.params.id))); }
    catch (err) {
      res.status(err instanceof ReplacementError ? err.status : 500)
        .json({ message: err instanceof ReplacementError ? err.message : "Could not load replacement options." });
    }
  });
router.get("/api/devis/:id/carry-forward", requireAuth,
  validateRequest({ params: idParams, query: z.object({ targetId: z.coerce.number().int().positive() }) }), async (req, res) => {
    try { res.json(await getCarryForwardPreview(Number(req.params.id), Number(req.query.targetId))); }
    catch (error) {
      res.status(error instanceof ReplacementError ? error.status : 500)
        .json({ message: error instanceof ReplacementError ? error.message : "Could not load previous work. Nothing has been changed." });
    }
  });
router.post("/api/devis/:id/carry-forward", requireAuth,
  validateRequest({ params: idParams, body: z.object({ targetId: z.number().int().positive(), selection: carryForwardSchema }).strict() }), async (req, res) => {
    try {
      if (!req.session?.userId) return res.status(401).json({ message: "Sign in to retain previous work." });
      res.json(await recoverCarryForward(Number(req.params.id), req.body.targetId, req.body.selection, req.session.userId));
    } catch (error) {
      res.status(error instanceof ReplacementError ? error.status : 500)
        .json({ message: error instanceof ReplacementError ? error.message : "Could not retain previous work. No partial copy was saved." });
    }
  });
router.post("/api/devis/:id/mark-replaced", requireAuth,
  validateRequest({ params: idParams, body: replaceQuotationSchema }), async (req, res) => {
  try {
    if (!req.session?.userId) return res.status(401).json({ message: "Sign in to record a replacement." });
    const result = await replaceQuotation(Number(req.params.id), req.body, req.session.userId);
    void enqueueReconciliation(result.projectId);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof ReplacementError) return res.status(err.status).json({ message: err.message, code: err.code });
    res.status(500).json({ message: "Could not record the replacement. No partial replacement was saved." });
  }
});

router.get("/api/devis/:id", async (req, res) => {
  const d = await storage.getDevis(Number(req.params.id));
  if (!d) return res.status(404).json({ message: "Devis not found" });
  res.json(d);
});

const pdfVariantSchema = z.object({
  variant: z.enum(["original", "translation", "combined"]).optional(),
  explanations: z.coerce.boolean().optional(),
});

router.get(
  "/api/devis/:id/pdf",
  validateRequest({ params: idParams, query: pdfVariantSchema }),
  async (req, res) => {
    try {
      const devisId = Number(req.params.id);
      let variant = req.query.variant as "original" | "translation" | "combined" | undefined;
      const includeExplanations = (req.query as { explanations?: boolean }).explanations === true;

      const d = await storage.getDevis(devisId);
      if (!d) return res.status(404).json({ message: "Devis not found" });

      if (!variant) {
        const t = await storage.getDevisTranslation(devisId);
        const ready = !!t && (t.status === "draft" || t.status === "edited" || t.status === "finalised");
        variant = ready && d.pdfStorageKey ? "combined" : "original";
      }

      let storageKey: string | null = null;
      let fileName = d.pdfFileName || "devis.pdf";

      if (variant === "original") {
        if (!d.pdfStorageKey) return res.status(404).json({ message: "No PDF attached to this devis" });
        storageKey = d.pdfStorageKey;
      } else if (variant === "translation") {
        const t = await storage.getDevisTranslation(devisId);
        const ready = !!t && (t.status === "draft" || t.status === "edited" || t.status === "finalised");
        if (!t || !ready) {
          return res.status(409).json({ message: "Translation not ready", status: t?.status ?? "missing" });
        }
        // The viewer probes availability with HEAD; never render a whole
        // PDF (tens of seconds in production) just to answer a probe.
        if (req.method === "HEAD") return res.status(200).type("application/pdf").end();
        // Fingerprint-validated cache read: a per-line context save racing
        // this request must force regeneration, never serve the stale PDF.
        const cachedTranslated = includeExplanations
          ? null
          : await getValidatedCachedPdfKey(devisId, "translated");
        if (cachedTranslated) {
          storageKey = cachedTranslated;
        } else {
          const generated = await generateDevisTranslationPdf(devisId, { includeExplanations });
          storageKey = generated.storageKey;
        }
        fileName = `DEVIS-${d.devisCode}-EN${includeExplanations ? "-explained" : ""}.pdf`;
      } else {
        const t = await storage.getDevisTranslation(devisId);
        const ready = !!t && (t.status === "draft" || t.status === "edited" || t.status === "finalised");
        if (!t || !ready) {
          return res.status(409).json({ message: "Translation not ready", status: t?.status ?? "missing" });
        }
        if (req.method === "HEAD") return res.status(200).type("application/pdf").end();
        const cachedCombined = includeExplanations
          ? null
          : await getValidatedCachedPdfKey(devisId, "combined");
        if (cachedCombined) {
          storageKey = cachedCombined;
        } else {
          const merged = await generateCombinedPdf(devisId, { includeExplanations });
          storageKey = merged.storageKey;
        }
        fileName = `DEVIS-${d.devisCode}-EN-FR${includeExplanations ? "-explained" : ""}.pdf`;
      }

      if (!storageKey) return res.status(404).json({ message: "Document not found" });

      const { stream, contentType, size } = await getDocumentStream(storageKey);
      res.setHeader("Content-Type", contentType || "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);
      if (size) res.setHeader("Content-Length", String(size));
      stream.pipe(res);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ message: `PDF view failed: ${message}` });
    }
  },
);

router.get(
  "/api/devis/:id/signed-pdf",
  requireAuth,
  validateRequest({ params: idParams }),
  async (req, res) => {
    // Task #206 — stream the locally-persisted signed PDF saved on
    // the `envelope.signed` webhook. 404 covers both "no envelope yet"
    // and "Archisign retention-breach lost the bytes before we could
    // download" — both indistinguishable from the architect's point
    // of view (no audit copy available).
    try {
      const devisId = Number(req.params.id);
      const d = await storage.getDevis(devisId);
      if (!d) return res.status(404).json({ message: "Devis not found" });
      if (!d.signedPdfStorageKey) {
        return res.status(404).json({ message: "Signed PDF not available" });
      }
      const fileName = signedPdfFileName(d);
      let stream, contentType: string | undefined, size: number | undefined;
      try {
        ({ stream, contentType, size } = await getDocumentStream(d.signedPdfStorageKey));
      } catch (err) {
        // Differentiate "object missing" (404 — the audit copy was
        // never persisted, or was deleted out-of-band) from real
        // storage outages (5xx — observability matters here so the
        // operator can see backend trouble instead of a generic 404).
        const msg = err instanceof Error ? err.message : String(err);
        if (/not found/i.test(msg)) {
          return res.status(404).json({ message: "Signed PDF not available" });
        }
        console.error(`[SignedPdfDownload] devis ${devisId}: storage error: ${msg}`);
        return res.status(502).json({ message: "Signed PDF storage unavailable" });
      }
      res.setHeader("Content-Type", contentType || "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);
      if (size) res.setHeader("Content-Length", String(size));
      stream.pipe(res);
    } catch {
      res.status(500).json({ message: "Signed PDF view failed" });
    }
  },
);

// Task #346 — reopen a confirmed (pending) devis for another review round.
// Eligibility and the pending→draft transition live in the service; the
// reopen is refused when downstream effects exist (invoices/situations,
// sign-off started).
router.post(
  "/api/devis/:id/reopen",
  requireAuth,
  validateRequest({ params: idParams }),
  async (req, res) => {
    try {
      const reopenedBy = req.session?.userId ? String(req.session.userId) : null;
      const result = await reopenDevisDraft(Number(req.params.id), reopenedBy);
      res.status(result.status).json(result.data);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[Devis Reopen] Error:", message);
      res.status(500).json({ message: `Reopen failed: ${message}` });
    }
  },
);

router.post(
  "/api/devis/:id/rescrape",
  requireAuth,
  validateRequest({ params: idParams }),
  async (req, res) => {
    try {
      const devisId = Number(req.params.id);
      const existing = await storage.getDevis(devisId);
      if (!existing) return res.status(404).json({ message: "Quotation not found." });
      if (!existing.pdfStorageKey) return res.status(422).json({ message: "No original PDF is attached." });
      const project = await storage.getProject(existing.projectId);
      if (project?.archivedAt) return res.status(409).json({ message: "Archived projects are read-only." });
      await startQuotationRescrape(devisId);
      return res.status(202).json({ pending: true, message: "Extraction queued. You can continue working." });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[Devis Rescrape] Error:", message);
      res.status(500).json({ message: `Re-scrape failed: ${message}` });
    }
  },
);

router.get("/api/devis/:id/translation", validateRequest({ params: idParams }), async (req, res) => {
  const t = await storage.getDevisTranslation(Number(req.params.id));
  if (!t) return res.json({ status: "missing" });
  const devis = await storage.getDevis(Number(req.params.id));
  res.json({ ...t, architectControlled: await hasArchitectCorrection(Number(req.params.id)), projectId: devis?.projectId });
});

const translateBodySchema = z
  .object({ force: z.boolean().optional() })
  .partial()
  .optional();

router.post(
  "/api/devis/:id/translate",
  validateRequest({ params: idParams, body: translateBodySchema }),
  async (req, res) => {
    try {
      const devisId = Number(req.params.id);
      const force = !!(req.body && (req.body as { force?: boolean }).force);
      const d = await storage.getDevis(devisId);
      if (!d) return res.status(404).json({ message: "Devis not found" });
      await translateDevis(devisId, { force });
      const row = await storage.getDevisTranslation(devisId);
      res.json(row);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (/finalised/i.test(message)) {
        return res.status(409).json({ message });
      }
      console.error("[Devis Translation] Failed:", message);
      res.status(500).json({ message: `Translation failed: ${message}` });
    }
  },
);

const lineNumberParams = z.object({
  id: z.coerce.number().int().positive(),
  lineNumber: z.coerce.number().int().nonnegative(),
});

router.post(
  "/api/devis/:id/translation/lines/:lineNumber/retranslate",
  validateRequest({ params: lineNumberParams }),
  async (req, res) => {
    try {
      const devisId = Number(req.params.id);
      const lineNumber = Number(req.params.lineNumber);
      const existing = await storage.getDevisTranslation(devisId);
      if (!existing) return res.status(404).json({ message: "No translation exists yet" });
      if (existing.status === "finalised") {
        return res.status(409).json({ message: "Translation is finalised — re-open by editing or re-translating all lines." });
      }
      if (existing.status !== "draft" && existing.status !== "edited") {
        return res.status(409).json({ message: `Cannot retranslate line while translation is ${existing.status}` });
      }
      const updatedLine = await retranslateSingleLine(devisId, lineNumber);
      if (!updatedLine) return res.status(404).json({ message: `Line ${lineNumber} not found` });
      const row = await storage.getDevisTranslation(devisId);
      res.json({ line: updatedLine, translation: row });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (/not found/i.test(message)) {
        return res.status(404).json({ message });
      }
      console.error("[Devis Translation] Line retranslate failed:", message);
      res.status(500).json({ message: `Retranslate failed: ${message}` });
    }
  },
);

router.get("/api/devis/:id/translation/readiness", requireAuth, validateRequest({ params: idParams }), async (req, res, next) => {
  try {
    const result = await quotationReviewReadiness(Number(req.params.id));
    if (!result) return res.status(404).json({ message: "Quotation not found." });
    res.json(result);
  } catch (error) { next(error); }
});

router.post(
  "/api/devis/:id/translation/finalise",
  requireAuth,
  validateRequest({ params: idParams }),
  async (req, res, next) => {
    try {
    const devisId = Number(req.params.id);
    const snapshot = await loadQuotationDecisionSnapshot(devisId);
    if (!snapshot) return res.status(404).json({ message: "Quotation not found." });
    const { quotation, lines, translation: existing } = snapshot;
    if (req.body?.confirmedReview !== true || typeof req.body?.expectedVersion !== "string")
      return res.status(409).json({ message: "Confirm your review of the latest saved quotation before approving.", code: "EXPLICIT_REVIEW_REQUIRED" });
    const decision = await evaluateQuotationDecision(snapshot, "approve");
    if (req.body.expectedVersion !== decision.version)
      return res.status(409).json({ message: "The quotation changed after your review. Refresh the approval checks; your edits are preserved.", code: "REVIEW_VERSION_CHANGED" });
    if (!decision.allowed) return res.status(409).json({ message: decision.issues[0].message, code: decision.issues[0].code, decision });
    if (!existing) return res.status(404).json({ message: "No translation to finalise" });
    if (existing.status !== "draft" && existing.status !== "edited") {
      return res.status(409).json({ message: `Cannot finalise translation in status ${existing.status}` });
    }
    const userId = req.session?.userId;
    if (!userId) return res.status(401).json({ message: "Authentication required" });
    const approver = await storage.getUser(Number(userId));
    const updated = await commitTranslationApproval(devisId, { quotation, lines, translation: existing, decisionVersion: decision.version },
      Number(userId), approver?.email ?? null);
    if (!updated) return res.status(409).json({ code: "REVIEW_VERSION_CHANGED", message: "Quotation or source verification changed during approval. Your draft is preserved; refresh the review checklist." });
    res.json(updated);
    } catch (error) { next(error); }
  },
);

router.post(
  "/api/devis/:id/translation/unlock",
  requireAuth,
  validateRequest({ params: idParams }),
  async (req, res) => {
    const devisId = Number(req.params.id);
    const existing = await storage.getDevisTranslation(devisId);
    if (!existing) return res.status(404).json({ message: "No translation to unlock" });
    if (existing.status !== "finalised") {
      return res.status(409).json({ message: `Cannot unlock translation in status ${existing.status}` });
    }
    const updated = await storage.updateDevisTranslation(devisId, {
      status: "edited",
      translatedPdfStorageKey: null,
      combinedPdfStorageKey: null,
      approvedAt: null,
      approvedBy: null,
      approvedByEmail: null,
    });
    res.json(updated);
  },
);

const patchTranslationSchema = z.object({
  header: devisTranslationHeaderSchema.optional(),
  lines: z.array(devisTranslationLineSchema).optional(),
}).strict();

router.patch(
  "/api/devis/:id/translation",
  validateRequest({ params: idParams, body: patchTranslationSchema }),
  async (req, res) => {
    const devisId = Number(req.params.id);
    const existing = await storage.getDevisTranslation(devisId);
    if (!existing) return res.status(404).json({ message: "No translation to update" });
    if (await hasArchitectCorrection(devisId)) return res.status(409).json({
      message: "Use Edit working quotation to save this architect-controlled translation with its version and audit history.",
      code: "ARCHITECT_EDITOR_REQUIRED",
    });
    // Inline editing remains available, but changes must never inherit approval.
    // Storage atomically clears approval/cache keys and bumps the PDF version.

    const previousLines = (existing.lineTranslations as z.infer<typeof devisTranslationLineSchema>[] | null) || [];
    const previousByNum = new Map(previousLines.map((l) => [l.lineNumber, l]));
    const incomingLines = req.body.lines as z.infer<typeof devisTranslationLineSchema>[] | undefined;

    const mergedLines = incomingLines
      ? incomingLines.map((l) => {
          const prev = previousByNum.get(l.lineNumber);
          const userChanged =
            !prev ||
            (prev.translation ?? "") !== (l.translation ?? "") ||
            (prev.explanation ?? null) !== (l.explanation ?? null);
          return { ...l, edited: l.edited ?? (userChanged ? true : prev?.edited ?? false) };
        })
      : previousLines;

    const updated = await storage.updateDevisTranslation(devisId, {
      headerTranslated: req.body.header ?? existing.headerTranslated,
      lineTranslations: mergedLines,
      translatedPdfStorageKey: null,
      combinedPdfStorageKey: null,
      status: "edited",
    });
    res.json(updated);
  },
);

// ---------------------------------------------------------------------------
// Per-line rich-text "context" boxes (rendered into the translated PDF).
// Thin routes — all validation/ownership/concurrency logic lives in
// server/services/devis-line-context.ts.
// ---------------------------------------------------------------------------

function handleLineContextError(res: import("express").Response, err: unknown, fallback: string) {
  if (err instanceof LineContextError) {
    return res.status(err.status).json({ message: err.message });
  }
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[LineContext] ${fallback}:`, message);
  return res.status(500).json({ message: `${fallback}: ${message}` });
}

const lineContextParams = z.object({
  id: z.coerce.number().int().positive(),
  lineItemId: z.coerce.number().int().positive(),
});

const saveLineContextBody = z
  .object({
    // The document is fully re-validated against the strict shared schema in
    // the service; here we only require a JSON object envelope.
    document: z.record(z.string(), z.unknown()),
    baseRevision: z.number().int().nonnegative(),
  })
  .strict();

router.get("/api/devis/:id/context-generation", requireAuth, validateRequest({ params: idParams }), async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(contextGenerationStatus(Number(req.params.id)));
});
router.post("/api/devis/:id/context-generation", requireAuth, validateRequest({ params: idParams, body: z.object({}).strict() }), async (req, res) => {
  try { res.json(await startContextGeneration(Number(req.params.id))); }
  catch (error) {
    res.status(error instanceof LineContextError ? error.status : 502).json({ message: error instanceof LineContextError ? error.message : "Context research could not start. Please retry." });
  }
});
router.post("/api/devis/:id/line-contexts/:lineItemId/generate", requireAuth, validateRequest({ params: lineContextParams, body: z.object({}).strict() }), async (req, res) => {
  try { res.json(await generateEmptyLineContext(Number(req.params.id), Number(req.params.lineItemId))); }
  catch (error) {
    res.status(error instanceof LineContextError ? error.status : 502).json({ message: error instanceof LineContextError || error instanceof ContextResearchError ? error.message : "Gemini research failed. Your context is unchanged; please retry." });
  }
});

router.get(
  "/api/devis/:id/line-contexts",
  requireAuth,
  validateRequest({ params: idParams }),
  async (req, res) => {
    try {
      const devisId = Number(req.params.id);
      const d = await storage.getDevis(devisId);
      if (!d) return res.status(404).json({ message: "Devis not found" });
      const contexts = await getLineContextsForDevis(devisId);
      res.json({ contexts });
    } catch (err) {
      handleLineContextError(res, err, "Failed to load line contexts");
    }
  },
);

router.put(
  "/api/devis/:id/line-contexts/:lineItemId",
  requireAuth,
  validateRequest({ params: lineContextParams, body: saveLineContextBody }),
  async (req, res) => {
    try {
      const saved = await saveLineContext({
        devisId: Number(req.params.id),
        devisLineItemId: Number(req.params.lineItemId),
        document: req.body.document,
        baseRevision: req.body.baseRevision,
      });
      res.json(saved);
    } catch (err) {
      handleLineContextError(res, err, "Failed to save line context");
    }
  },
);

// Raw image body (paste/upload from the context editor). The service sniffs
// magic bytes — the Content-Type header is not trusted. Limit slightly above
// the service cap so the service returns the descriptive 413.
const contextImageRaw = express.raw({
  type: ["image/png", "image/jpeg", "image/webp"],
  limit: CONTEXT_ASSET_MAX_BYTES + 1024 * 1024,
});

router.post(
  "/api/devis/:id/line-contexts/:lineItemId/assets",
  requireAuth,
  contextImageRaw,
  validateRequest({ params: lineContextParams }),
  async (req, res) => {
    try {
      const body = req.body as unknown;
      if (!Buffer.isBuffer(body)) {
        return res.status(400).json({ message: "Expected a raw image body (PNG, JPEG or WebP)" });
      }
      const asset = await uploadLineContextAsset(
        Number(req.params.id),
        Number(req.params.lineItemId),
        body,
      );
      res.status(201).json({ id: asset.id, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes });
    } catch (err) {
      handleLineContextError(res, err, "Failed to upload context image");
    }
  },
);

const contextAssetParams = z.object({
  id: z.coerce.number().int().positive(),
  assetId: z.coerce.number().int().positive(),
});

router.get(
  "/api/devis/:id/context-assets/:assetId",
  requireAuth,
  validateRequest({ params: contextAssetParams }),
  async (req, res) => {
    try {
      const asset = await getOwnedContextAsset(Number(req.params.id), Number(req.params.assetId));
      const { stream, size } = await getDocumentStream(asset.storageKey);
      res.setHeader("Content-Type", asset.mimeType);
      if (size) res.setHeader("Content-Length", String(size));
      res.setHeader("Cache-Control", "private, max-age=3600");
      stream.pipe(res);
    } catch (err) {
      handleLineContextError(res, err, "Failed to load context image");
    }
  },
);

router.patch(
  "/api/devis/:id",
  requireAuth,
  validateRequest({ params: idParams, body: updateDevisSchema }),
  async (req, res) => {
    const id = Number(req.params.id);
    const userId = req.session?.userId;
    if (!userId) return res.status(401).json({ message: "Authentication required" });
    const user = await storage.getUser(Number(userId));
    if (!user) return res.status(401).json({ message: "Authentication required" });

    const before = await storage.getDevis(id);
    let approvalStageVersion: string | undefined;
    if (["pdfStorageKey", "aiExtractedData"].some(key => req.body[key] !== undefined)) {
      return res.status(409).json({ message: "Original quotation evidence cannot be replaced through ordinary editing." });
    }
    if (before?.pdfStorageKey && ["amountHt", "amountTtc", "tvaRate"].some(key =>
      req.body[key] !== undefined && Number(req.body[key]) !== Number((before as any)[key]))) {
      return res.status(409).json({ message: "Contractor PDF figures cannot be manually amended. Correct ingestion errors through an audited correction." });
    }
    if (!before) return res.status(404).json({ message: "Devis not found" });

    if (Object.prototype.hasOwnProperty.call(req.body, "status")) {
      const nextStatus = String(req.body.status);
      const allowedLifecycleEdit =
        (before.status === "draft" && nextStatus === "void")
        || (
          before.status === "void"
          && nextStatus === "pending"
          && !before.manualIntakeReviewRequired
        );
      if (!allowedLifecycleEdit) {
        return res.status(409).json({
          code: before.manualIntakeReviewRequired
            ? "manual_intake_review_required"
            : "devis_lifecycle_transition_forbidden",
          message: before.manualIntakeReviewRequired
            ? "This manually submitted devis must be confirmed through the explicit review flow."
            : "Use the dedicated confirmation or signing flow to change this devis status.",
        });
      }
    }

    // CHECKING gate: cannot advance sign-off to 'sent_to_client' or beyond
    // while there are unresolved contractor checks. Lifts automatically once
    // all checks are resolved or dropped.
    const STAGE_ORDER = ["received", "checked_internal", "approved_for_signing", "sent_to_client", "client_signed_off"];
    const SENT_INDEX = STAGE_ORDER.indexOf("sent_to_client");
    if (Object.prototype.hasOwnProperty.call(req.body, "signOffStage")) {
      const nextStage = String(req.body.signOffStage);
      if (requiresStageReopenConfirmation(before.signOffStage, nextStage))
        return res.status(409).json({ code: "stage_reopen_confirmation_required",
          message: "Moving backwards from an approved stage requires a confirmed workflow decision and reason." });
      const nextIdx = STAGE_ORDER.indexOf(nextStage);
      const prevIdx = STAGE_ORDER.indexOf(before.signOffStage);

      // SEAL (Task #257): forward moves into `sent_to_client` /
      // `client_signed_off` are reserved for the signing orchestration
      // (send-to-signer route) and the Archisign webhooks — both of which
      // call storage.updateDevis directly and never pass through this
      // PATCH. Checked FIRST so the architect gets the "use the signing
      // flow" message rather than a downstream gate error. Backward
      // corrections stay allowed.
      const sealViolation = evaluateManualStageTransition(before.signOffStage, nextStage);
      if (sealViolation) {
        return res.status(409).json({
          message: sealViolation.message,
          code: sealViolation.code,
          currentStage: before.signOffStage,
        });
      }
      if (nextIdx >= STAGE_ORDER.indexOf("approved_for_signing") && nextIdx > prevIdx) {
        const decision = await quotationActionDecision(id, "advance");
        if (!decision.allowed) return res.status(409).json({ code: decision.issues[0].code, message: decision.issues[0].message, decision });
        if (Object.keys(req.body).some(key => key !== "signOffStage" && req.body[key] !== (before as any)[key]))
          return res.status(409).json({ code: "SAVE_BEFORE_STAGE_APPROVAL", message: "Save quotation changes before approving its workflow stage. No changes have been applied." });
        approvalStageVersion = decision.version;
      }

      if (nextIdx >= SENT_INDEX && nextIdx > prevIdx) {
        const openCount = await storage.countOpenDevisChecks(id);
        if (openCount > 0) {
          return res.status(409).json({
            message:
              openCount === 1
                ? "Cannot send the devis to the client: 1 contractor question is still open."
                : `Cannot send the devis to the client: ${openCount} contractor questions are still open.`,
            openChecks: openCount,
          });
        }

        // INSURANCE gate (AT3, contract §1.3): block any transition
        // that crosses into `sent_to_client` (or beyond) — including
        // direct jumps from earlier stages — unless the live verdict
        // is green (200 + canProceed:true) OR an override row exists
        // in `insurance_overrides`. We deliberately do NOT condition
        // on the prior stage so the gate cannot be bypassed by
        // skipping `approved_for_signing`. We ALSO evaluate against
        // the effective post-mutation contractor/lot from the same
        // PATCH body, so a combined `contractorId + signOffStage`
        // change cannot validate against the stale persisted row.
        const ctxOverrides: { contractorId?: number; lotId?: number | null } = {};
        let contractorOrLotMutating = false;
        if (Object.prototype.hasOwnProperty.call(req.body, "contractorId")) {
          const raw = req.body.contractorId;
          const n = typeof raw === "number" ? raw : Number(raw);
          if (Number.isFinite(n) && n > 0) {
            ctxOverrides.contractorId = n;
            contractorOrLotMutating = contractorOrLotMutating || n !== before.contractorId;
          }
        }
        if (Object.prototype.hasOwnProperty.call(req.body, "lotId")) {
          const raw = req.body.lotId;
          const next: number | null =
            raw === null || raw === undefined || raw === ""
              ? null
              : Number.isFinite(Number(raw))
                ? Number(raw)
                : null;
          ctxOverrides.lotId = next;
          contractorOrLotMutating = contractorOrLotMutating || next !== before.lotId;
        }
        const decision = await evaluateInsuranceGate(id, ctxOverrides);
        if (!("error" in decision) && !decision.proceed) {
          // Stale-override guard: an override only authorises the
          // send when the CURRENT verdict is still in an overridable
          // arm AND the contractor/lot are NOT being changed in the
          // same PATCH (a contractor/lot change invalidates the
          // verdict snapshot the override was minted against).
          const existingOverride =
            decision.overridable && !contractorOrLotMutating
              ? await storage.getLatestInsuranceOverrideForDevis(id)
              : null;
          if (!existingOverride) {
            return res.status(409).json({
              message: "Cannot send the devis to the client: unfavourable insurance verdict.",
              code: "insurance_gate",
              decision: {
                arm: decision.arm,
                proceed: decision.proceed,
                overridable: decision.overridable,
                reason: decision.reason,
                liveVerdictHttpStatus: decision.liveVerdictHttpStatus,
                liveVerdictCanProceed: decision.liveVerdictCanProceed,
                liveVerdictResponse: decision.liveVerdictResponse,
                mirrorStatus: decision.mirrorStatus,
                mirrorSyncedAt: decision.mirrorSyncedAt.toISOString(),
                liveAttempted: decision.liveAttempted,
              },
            });
          }
        }
      }
    }

    const hasContractorChange =
      Object.prototype.hasOwnProperty.call(req.body, "contractorId") &&
      Number(req.body.contractorId) !== before.contractorId;

    let nextContractor = null as Awaited<ReturnType<typeof storage.getContractor>> | null;
    let prevContractor = null as Awaited<ReturnType<typeof storage.getContractor>> | null;

    if (hasContractorChange) {
      if (before.status === "void") {
        return res.status(409).json({ message: "Cannot change contractor on a void devis" });
      }
      const project = await storage.getProject(before.projectId);
      if (project?.archivedAt) {
        return res.status(409).json({ message: "Cannot change contractor on an archived project" });
      }
      const target = await storage.getContractor(Number(req.body.contractorId));
      if (!target) {
        return res.status(404).json({ message: "Contractor not found" });
      }
      if (target.archidocOrphanedAt) {
        return res
          .status(409)
          .json({ message: "Selected contractor has been removed from ArchiDoc and cannot be assigned to new devis" });
      }
      nextContractor = target;
      prevContractor = (await storage.getContractor(before.contractorId)) ?? null;
    }

    // Structured devis-code (Task #176): when the architect submits the
    // three-part composer through the edit dialog, validate uniqueness,
    // compose the display string, and merge the structured-column updates
    // into the patch payload. Strip the virtual `lotCode` field so it
    // doesn't leak into the storage layer.
    const patchBody: Record<string, unknown> = { ...req.body };
    const lotCodePart = (patchBody as { lotCode?: NonNullable<z.infer<typeof lotCodePatchSchema>> }).lotCode;
    delete patchBody.lotCode;

    // Task #215 — keep the acompte state machine sealed. The lifecycle
    // columns (acompteState, acompteInvoiceId, acomptePaidAt) are owned
    // by the dedicated /acompte/{link-invoice,mark-paid} routes. Strip
    // them from the generic PATCH so an operator can't side-step the
    // transition validator (e.g. jump from 'none' to 'paid'). The SPEC
    // columns (acompteRequired, acomptePercent, acompteAmountHt,
    // acompteTrigger, allowProgressBeforeAcompte) remain editable here.
    delete patchBody.acompteState;
    delete patchBody.acompteInvoiceId;
    delete patchBody.acomptePaidAt;
    // Task #491 — paid-provenance audit column, written only by the acompte
    // lifecycle routes.
    delete patchBody.acomptePaidVia;
    // Task #232 — keep the accounting state machine sealed too. A devis only
    // moves between provisional/active/superseded via reconcileAccountingStates
    // or the authenticated /api/overlap-cases/:id/resolve endpoint, each of
    // which writes an append-only `accounting_state_changes` audit row through a
    // compare-and-set transition. Strip it from the generic PATCH so an
    // operator can't silently move money into/out of Contracted with no audit.
    delete patchBody.accountingState;
    // Task #279 — the Archisign subject-rendering-drift flag is written
    // exclusively by the send-to-signer orchestration (from the /create
    // emailRendering echo). Strip it from the generic PATCH so an operator
    // can neither fabricate nor silently clear the drift signal.
    delete patchBody.archisignSubjectDriftAt;
    // Task #283 — same seal for the body-rendering-drift flag.
    delete patchBody.archisignBodyDriftAt;
    // Manual sign-off provenance is written exclusively by the
    // POST /api/devis/:id/record-signed-copy route (which enforces
    // auth + note + PDF upload). Strip it from the generic PATCH so an
    // operator can't fabricate or alter a manual attestation record.
    delete patchBody.signedOffVia;
    delete patchBody.manualSignoffAt;
    delete patchBody.manualSignoffBy;
    delete patchBody.manualSignoffNote;
    delete patchBody.manualSignoffExternalRef;
    // Task #649 — closure is a one-way, PV-gated, audited transition owned
    // exclusively by POST /api/devis/:id/close. Keep all closure columns out
    // of the generic PATCH even if request validation is relaxed later.
    delete patchBody.closureState;
    delete patchBody.closedAt;
    delete patchBody.closedByUserId;
    delete patchBody.closureMarcheId;
    delete patchBody.closureProjectId;
    delete patchBody.closureContractorId;
    delete patchBody.closureReceptionDate;
    // When the architect flips `acompteRequired` from false → true on
    // a row whose state was 'none', auto-arm the gate by transitioning
    // to 'pending'. Without this, the gate would silently stay
    // disarmed (evaluateAcompteGate only blocks on pending|invoiced)
    // and lifecycle routes would refuse the first transition.
    if (
      patchBody.acompteRequired === true &&
      before.acompteRequired !== true &&
      (before.acompteState ?? "none") === "none"
    ) {
      patchBody.acompteState = "pending";
    }
    if (lotCodePart) {
      const result = await buildLotCodeUpdates(before.projectId, lotCodePart, {
        excludeDevisId: id,
      });
      if (!result.ok) {
        return res.status(result.status).json(result.body);
      }
      Object.assign(patchBody, result.updates);
    }

    const d = approvalStageVersion ? await commitQuotationApprovalStage(id, approvalStageVersion) : req.body.signOffStage !== undefined
      ? await storage.updateDevis(id, normalizeDevisText(patchBody), before.signOffStage)
      : await storage.updateDevis(id, normalizeDevisText(patchBody));
    if (!d) return res.status(409).json({ message: "Quotation changed. Refresh before editing its workflow stage." });
    // The lot chosen as the first part of the devis code is the same master-list
    // lot the certificate needs, so it fills the lot assignment too.
    let saved = d;
    if (lotCodePart?.lotCatalogId != null) {
      const lot = await assignDevisToCatalogLot(d, lotCodePart.lotRefText);
      if (lot) saved = (await storage.getDevis(id)) ?? d;
    }
    // Lifecycle-bound auto-revoke: if this edit lowered the contracted HT
    // (or otherwise pushed the devis to fully-invoiced), retire the active
    // contractor portal token now. Cheap no-op when the predicate doesn't
    // hold or when no token is active.
    await storage.revokeDevisCheckTokenIfFullyInvoiced(id);

    if (hasContractorChange && nextContractor) {
      await storage.createDevisRefEdit({
        devisId: id,
        field: "contractorId",
        previousValue: `${before.contractorId}:${prevContractor?.name ?? `#${before.contractorId}`}`,
        newValue: `${nextContractor.id}:${nextContractor.name}`,
        editedByUserId: user.id,
        editedByEmail: user.email,
      });
      // Revoke all active contractor portal tokens for this devis. The
      // previous contractor must not be able to read or interact with the
      // live devis data via their old link after a contractor rotation.
      await storage.revokeDevisCheckTokensForDevis(id);
    }

    if (before.status !== "draft") {
      const auditFields: Array<"devisCode" | "devisNumber" | "ref2"> = ["devisCode", "devisNumber", "ref2"];
      // The structured composer rewrites `devisCode` indirectly via the
      // `lotCode` field; treat that as an explicit edit for audit purposes.
      const sentDevisCodeIndirectly = lotCodePart != null;
      for (const f of auditFields) {
        if (Object.prototype.hasOwnProperty.call(req.body, f) || (f === "devisCode" && sentDevisCodeIndirectly)) {
          const prev = (before[f] ?? null) as string | null;
          const next = (d[f] ?? null) as string | null;
          if ((prev ?? "") !== (next ?? "")) {
            await storage.createDevisRefEdit({
              devisId: id,
              field: f,
              previousValue: prev,
              newValue: next,
              editedByUserId: user.id,
              editedByEmail: user.email,
            });
          }
        }
      }
    }
    res.json(saved);
  },
);

router.get(
  "/api/devis/:id/ref-edits",
  validateRequest({ params: idParams }),
  async (req, res) => {
    const edits = await storage.getDevisRefEdits(Number(req.params.id));
    res.json(edits);
  },
);

router.get("/api/devis/:devisId/line-items", async (req, res) => {
  const items = await storage.getDevisLineItems(Number(req.params.devisId));
  res.json(items);
});

router.post(
  "/api/devis/:devisId/line-items",
  validateRequest({ params: devisIdParams, body: createLineItemBodySchema }),
  async (req, res) => {
    const parent = await storage.getDevis(Number(req.params.devisId));
    if (parent?.pdfStorageKey) return res.status(409).json({
      message: "Adding priced lines to an ingested contractor quotation requires an audited ingestion correction.",
    });
    const item = await storage.createDevisLineItem({ ...normalizeLineItemText({ ...req.body }), devisId: Number(req.params.devisId) });
    // Quotation data changed → any cached translated/combined PDF (which may
    // embed a now-stale confirmed cost analysis) must not be served again.
    await storage.bumpContextsVersionAndClearPdfCache(Number(req.params.devisId));
    res.status(201).json(item);
  },
);

router.patch(
  "/api/line-items/:id",
  requireAuth,
  validateRequest({ params: idParams, body: updateLineItemSchema }),
  async (req, res) => {
    const lineItemId = Number(req.params.id);
    if (["quantity", "unit", "unitPriceHt", "totalHt", "devisId", "lineNumber"].some(key => req.body[key] !== undefined)) {
      return res.status(409).json({ message: "Quotation figures and line identity cannot be changed through ordinary editing. Use an audited ingestion correction." });
    }
    const item = await storage.updateDevisLineItem(lineItemId, normalizeLineItemText({ ...req.body }));
    if (!item) return res.status(404).json({ message: "Line item not found" });
    // Quotation data changed → invalidate cached translated/combined PDFs so
    // a stale embedded cost analysis can never be served from cache.
    await storage.bumpContextsVersionAndClearPdfCache(item.devisId);

    // Auto-create / refresh a contractor check whenever the architect flags
    // a line item red or amber. Notes are optional — if the architect didn't
    // capture a specific question yet, we open the check with a French
    // suggestion derived from the line description + amount so the architect
    // gets a usable starting point, refinable via the inline popover editor.
    //
    // Existing authored questions are never refreshed from line edits.
    // Unflagging preserves the question; withdrawal is an explicit action.
    const becameFlagged = item.checkStatus === "red" || item.checkStatus === "amber";
    const userId = req.session?.userId ? Number(req.session.userId) : null;
    if (becameFlagged) {
      const note = (item.checkNotes ?? "").trim();
      const formattedTotal = formatLineTotalForSuggestion(item.totalHt);
      const query = note.length > 0
        ? note
        : `Pouvez-vous préciser le détail de la ligne « ${item.description} » ? (montant ${formattedTotal} € HT)`;
      await storage.upsertLineItemCheck(item.devisId, lineItemId, query, userId);
    }
    // Flags and questions have independent lifecycles. Only an explicit
    // withdrawal may remove a question from the outgoing queue.
    res.json(item);
  },
);

const correctionSelection = z.object({
  removeLineId: z.coerce.number().int().positive(),
  retainLineId: z.coerce.number().int().positive(),
});
for (const confirm of [false, true]) {
  router.post(`/api/devis/:devisId/${confirm ? "extraction-corrections" : "extraction-correction-preview"}`,
    requireAuth, validateRequest({ params: devisIdParams }),
    async (req, res) => {
      const { fingerprint, confirmed, ...input } = req.body;
      const parsed = extractionCorrectionSchema.safeParse(input);
      if (!parsed.success)
        return res.status(400).json({ message: parsed.error.issues.map(issue => issue.message).join(" ") });
      if (confirm && (confirmed !== true || typeof fingerprint !== "string"))
        return res.status(400).json({ message: "Provide a valid correction, original PDF evidence and confirmed human reason." });
      try {
        res.json(await extractionRowCorrection(Number(req.params.devisId), parsed.data, confirm
          ? { actorId: Number(req.session.userId), fingerprint, confirmed: true } : undefined));
      } catch (error) {
        if (error instanceof CorrectionError) return res.status(error.status).json({ message: error.message });
        throw error;
      }
    });
}
router.get("/api/devis/:devisId/duplicate-corrections", requireAuth,
  validateRequest({ params: devisIdParams }),
  async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      res.json(await getDuplicateCorrectionHistory(Number(req.params.devisId)));
    } catch (error) {
      if (error instanceof CorrectionError) return res.status(error.status).json({ message: error.message });
      throw error;
    }
  });
router.get("/api/devis/:devisId/duplicate-correction-preview", requireAuth,
  validateRequest({ params: devisIdParams, query: correctionSelection }),
  async (req, res) => {
    try {
      const selected = correctionSelection.parse(req.query);
      res.json(await duplicateCorrection(Number(req.params.devisId), selected.removeLineId, selected.retainLineId));
    } catch (error) {
      if (error instanceof CorrectionError) return res.status(error.status).json({ message: error.message });
      throw error;
    }
  });
router.post("/api/devis/:devisId/duplicate-corrections", requireAuth,
  validateRequest({ params: devisIdParams, body: correctionSelection.extend({
    reason: z.string().trim().min(1).max(2000), fingerprint: z.string().min(1),
  }).strict() }),
  async (req, res) => {
    try {
      res.json(await duplicateCorrection(Number(req.params.devisId), req.body.removeLineId, req.body.retainLineId,
        { actorId: Number(req.session.userId), reason: req.body.reason, fingerprint: req.body.fingerprint }));
    } catch (error) {
      if (error instanceof CorrectionError) return res.status(error.status).json({ message: error.message });
      throw error;
    }
  });

router.delete(
  "/api/line-items/:id",
  validateRequest({ params: idParams }),
  async (req, res) => {
    res.status(410).json({ message: "Use Remove duplicate extraction with a confirmed human reason. Unaudited deletion is no longer allowed." });
  },
);

router.get("/api/devis/:devisId/avenants", async (req, res) => {
  const avs = await storage.getAvenantsByDevis(Number(req.params.devisId));
  res.json(avs);
});

router.post(
  "/api/devis/:devisId/avenants",
  validateRequest({ params: devisIdParams, body: createAvenantBodySchema }),
  async (req, res) => {
    const devisId = Number(req.params.devisId);
    const av = await storage.createAvenant({ ...normalizeDevisText({ ...req.body }), devisId });
    // Approved PV/MV avenants change the adjusted contracted HT used by the
    // fully-invoiced predicate. Cheap no-op when the avenant is still draft
    // or doesn't tip the devis past its invoiced total.
    await storage.revokeDevisCheckTokenIfFullyInvoiced(devisId);
    res.status(201).json(av);
  },
);

router.patch(
  "/api/avenants/:id",
  validateRequest({ params: idParams, body: updateAvenantSchema }),
  async (req, res) => {
    const av = await storage.updateAvenant(Number(req.params.id), normalizeDevisText({ ...req.body }));
    if (!av) return res.status(404).json({ message: "Avenant not found" });
    await storage.revokeDevisCheckTokenIfFullyInvoiced(av.devisId);
    res.json(av);
  },
);

router.post(
  "/api/devis/:id/confirm",
  requireAuth,
  validateRequest({ params: idParams, body: devisConfirmSchema }),
  async (req, res) => {
    try {
      const devis = await storage.getDevis(Number(req.params.id));
      if (!devis) return res.status(404).json({ message: "Devis not found" });
      if (devis.status !== "draft") return res.status(400).json({ message: "Only draft devis can be confirmed" });

      const corrections = { ...req.body };
      const decision = await quotationActionDecision(devis.id, "advance");
      if (!decision.allowed) return res.status(409).json({ code: decision.issues[0].code, message: decision.issues[0].message, decision });
      if ((devis.aiExtractedData as any)?.pricedItemVerification && (
        corrections.amountHt != null && roundCurrency(corrections.amountHt) !== roundCurrency(Number(devis.amountHt))
        || corrections.amountTtc != null && roundCurrency(corrections.amountTtc) !== roundCurrency(Number(devis.amountTtc))))
        return res.status(409).json({ code: "quotation_source_review_required",
          message: "Use Edit working quotation to reconcile changed figures with the original PDF before confirming." });
      if (await hasArchitectCorrection(devis.id)) {
        if (corrections.descriptionFr != null && corrections.descriptionFr !== devis.descriptionFr
          || corrections.amountHt != null && roundCurrency(corrections.amountHt) !== roundCurrency(Number(devis.amountHt))
          || corrections.amountTtc != null && roundCurrency(corrections.amountTtc) !== roundCurrency(Number(devis.amountTtc))) {
          return res.status(409).json({ message: "Save header and financial corrections in Edit working quotation before confirming." });
        }
        delete corrections.descriptionFr; delete corrections.amountHt; delete corrections.amountTtc;
      }
      const sourceTotalsReason = corrections.sourceTotalsReason;
      delete corrections.sourceTotalsReason;
      const manualReviewConfirmed = corrections.manualReviewConfirmed === true;
      delete corrections.manualReviewConfirmed;
      if (devis.manualIntakeReviewRequired && !manualReviewConfirmed) {
        return res.status(409).json({
          code: "manual_intake_review_required",
          message: "Explicitly confirm that you reviewed this manually submitted PDF before continuing.",
        });
      }
      const reviewedHt = roundCurrency(corrections.amountHt != null ? corrections.amountHt : Number(devis.amountHt));
      const reviewedTtc = roundCurrency(corrections.amountTtc != null ? corrections.amountTtc : Number(devis.amountTtc));
      if (devis.manualIntakeReviewRequired && (reviewedHt <= 0 || reviewedTtc <= 0 || reviewedTtc < reviewedHt)) {
        return res.status(422).json({
          code: "manual_intake_review_incomplete",
          message: "Enter and verify positive HT and TTC amounts before confirming this manually submitted devis.",
        });
      }
      const updates: Record<string, unknown> = { status: "pending" };

      // TVA-neutral: HT and TTC are independent values from the document.
      // We persist whatever the user confirms; tvaAmount is always derivable
      // as TTC − HT. No rate-based gross-up.
      if (corrections.amountHt != null) updates.amountHt = String(roundCurrency(corrections.amountHt));
      if (corrections.amountTtc != null) updates.amountTtc = String(roundCurrency(corrections.amountTtc));
      if (corrections.devisCode != null) updates.devisCode = corrections.devisCode;
      if (corrections.devisNumber != null) updates.devisNumber = corrections.devisNumber;
      if (corrections.descriptionFr != null) updates.descriptionFr = toSentenceCase(corrections.descriptionFr);
      if (corrections.dateSent != null) updates.dateSent = corrections.dateSent;
      if (Object.prototype.hasOwnProperty.call(corrections, "feePercentageOverride")) {
        updates.feePercentageOverride = corrections.feePercentageOverride == null
          ? null
          : Number(corrections.feePercentageOverride).toFixed(2);
      }

      // Structured devis-code (Task #176). When the architect submitted the
      // three-part composer, validate uniqueness server-side, persist the
      // structured columns, and overwrite `devisCode` with the composed
      // string. The composer's output takes precedence over any free-text
      // `devisCode` correction in the same payload.
      if (corrections.lotCode) {
        const result = await buildLotCodeUpdates(devis.projectId, corrections.lotCode, {
          excludeDevisId: devis.id,
        });
        if (!result.ok) {
          return res.status(result.status).json(result.body);
        }
        Object.assign(updates, result.updates);
      }

      let nextWarnings = (devis.validationWarnings as ValidationWarning[] | null) ?? [];
      const aiData = (devis.aiExtractedData as Record<string, unknown> | null) ?? {};
      if (Object.keys(corrections).length > 0) {
        const correctedParsed = { ...aiData, ...corrections } as ParsedDocument;
        const revalidation = validateExtraction(correctedParsed);
        const lotWarnings = await checkLotReferencesAgainstCatalog(correctedParsed);
        nextWarnings = [...revalidation.warnings, ...lotWarnings];
        updates.validationWarnings = nextWarnings;
        updates.aiConfidence = revalidation.confidenceScore;
      } else {
        const lotWarnings = await checkLotReferencesAgainstCatalog(aiData as unknown as ParsedDocument);
        if (lotWarnings.length > 0) {
          const existingMessages = new Set(nextWarnings.map((w) => w.message));
          const merged = [
            ...nextWarnings,
            ...lotWarnings.filter((w) => !existingMessages.has(w.message)),
          ];
          if (merged.length !== nextWarnings.length) {
            nextWarnings = merged;
            updates.validationWarnings = nextWarnings;
          }
        }
      }

      // Defense-in-depth: the confirm update itself must never mutate lot
      // assignment or lot descriptions. lotId is only set from an explicit
      // master-list choice (assignDevisToCatalogLot), after confirmation.
      // The confirm schema already rejects unknown fields like `lotId`, but
      // we strip any leakage here as a hard guard.
      delete (updates as Record<string, unknown>).lotId;

      const { devis: updated, inserted } = await confirmDevisAndMirror(
        Number(req.params.id),
        updates,
        { humanContentApproval: true, manualReviewConfirmedByUserId: manualReviewConfirmed ? Number(req.session.userId) : null,
          sourceTotalsReason, sourceTotalsActorId: Number(req.session.userId) },
      );
      if (!updated) {
        return res.status(409).json({
          code: "devis_confirmation_input_changed",
          message: "This devis changed before confirmation. Refresh and review it again.",
        });
      }
      if (updated) {
        // Confirm may have written a corrected amountHt; re-evaluate the
        // fully-invoiced predicate.
        await storage.revokeDevisCheckTokenIfFullyInvoiced(updated.id);
      }
      try {
        await reconcileAdvisories({ devisId: Number(req.params.id) }, nextWarnings);
      } catch (advErr) {
        console.warn("[Devis Confirm] Advisory reconciliation failed:", advErr);
      }
      if (updated && inserted.length > 0) {
        await assignTagsForInsertedItems(inserted);
      }
      let confirmed = updated;
      if (updated && corrections.lotCode?.lotCatalogId != null) {
        // Architect picked the master-list lot in the devis-code composer:
        // same explicit choice as the lot assignment control.
        const lot = await assignDevisToCatalogLot(updated, corrections.lotCode.lotRefText);
        if (lot) confirmed = (await storage.getDevis(updated.id)) ?? updated;
      }
      if (updated) {
        triggerDevisTranslation(updated.id);
      }
      res.json(confirmed);
    } catch (err: unknown) {
      if (err instanceof DevisConfirmGuardError) {
        return res.status(err.status).json({ message: err.message, code: err.code });
      }
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ message: `Confirm failed: ${message}` });
    }
  },
);

router.get("/api/devis/:id/advisories", async (req, res) => {
  const items = await getAdvisoriesForDevis(Number(req.params.id));
  res.json(items);
});

router.post(
  "/api/devis/:id/advisories/:advisoryId/acknowledge",
  requireAuth,
  validateRequest({ params: advisoryAckParams }),
  async (req, res) => {
    const devisId = Number(req.params.id);
    const advisoryId = Number(req.params.advisoryId);
    const userId = req.session?.userId;
    if (!userId) return res.status(401).json({ message: "Authentication required" });
    const row = await acknowledgeAdvisoryForSubject(
      advisoryId,
      { devisId },
      String(userId),
    );
    if (!row) {
      return res
        .status(404)
        .json({ message: "Advisory not found, already acknowledged, or not on this devis" });
    }
    res.json(row);
  },
);

// ---------------------------------------------------------------------------
// Cost analysis / value engineering appendix (Task #378)
// ---------------------------------------------------------------------------

const costAnalysisDevisParams = z.object({ devisId: z.coerce.number().int().positive() });

async function costAnalysisActorEmail(req: express.Request): Promise<string | null> {
  const userId = req.session?.userId;
  if (!userId) return null;
  const user = await storage.getUser(Number(userId));
  return user?.email ?? null;
}

function sendCostAnalysisOutcome(
  res: express.Response,
  result: { outcome: string; analysis?: unknown; warnings?: string[] },
): void {
  switch (result.outcome) {
    case "saved":
      res.json({ analysis: result.analysis, warnings: result.warnings ?? [] });
      return;
    case "deleted":
      res.json({ deleted: true });
      return;
    case "stale":
      res.status(409).json({ message: "The analysis changed in another tab — reload and retry.", code: "stale_revision" });
      return;
    case "finalised":
      res.status(409).json({ message: "The translation is finalised — unlock it before changing the cost analysis.", code: "translation_finalised" });
      return;
    case "not_found":
      res.status(404).json({ message: "No cost analysis exists for this devis." });
      return;
    default:
      res.status(500).json({ message: `Unexpected outcome: ${result.outcome}` });
  }
}

router.get(
  "/api/devis/:devisId/cost-analysis",
  validateRequest({ params: costAnalysisDevisParams }),
  async (req, res) => {
    const analysis = await storage.getDevisCostAnalysis(Number(req.params.devisId));
    // Task #381 — flag confirmed analyses whose quotation data changed
    // since generation (fingerprint mismatch): the PDF appendix may no
    // longer match the quotation, prompting a regenerate before sending.
    const quotationChanged = analysis ? await isCostAnalysisQuotationChanged(analysis) : false;
    res.json({ analysis: analysis ?? null, quotationChanged });
  },
);

router.post(
  "/api/devis/:devisId/cost-analysis/generate",
  requireAuth,
  validateRequest({ params: costAnalysisDevisParams }),
  async (req, res) => {
    try {
      const devisId = Number(req.params.devisId);
      const actor = await costAnalysisActorEmail(req);
      const result = await generateCostAnalysisDraft(devisId, actor);
      sendCostAnalysisOutcome(res, result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[CostAnalysis] Generation failed:", message);
      // Task #384 — a Gemini timeout is transient and retryable: map it to a
      // stable code so the client can show a friendly retry prompt instead of
      // a raw abort message. Every other failure stays verbatim.
      if (err instanceof GeminiTimeoutError) {
        return res.status(504).json({
          message: "The AI took too long to respond. This is usually temporary — try again.",
          code: "ai_timeout",
        });
      }
      // Explicit AI failure — surfaced verbatim, no silent fallback.
      res.status(502).json({ message: `Cost analysis generation failed: ${message}` });
    }
  },
);

const costAnalysisSaveBody = z.object({
  rawText: z.string().min(1).max(200_000),
  expectedRevision: z.number().int().positive(),
});

router.put(
  "/api/devis/:devisId/cost-analysis",
  requireAuth,
  validateRequest({ params: costAnalysisDevisParams, body: costAnalysisSaveBody }),
  async (req, res) => {
    try {
      const { rawText, expectedRevision } = req.body as z.infer<typeof costAnalysisSaveBody>;
      const actor = await costAnalysisActorEmail(req);
      const result = await saveCostAnalysisText(Number(req.params.devisId), rawText, expectedRevision, actor);
      sendCostAnalysisOutcome(res, result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(422).json({ message: `Could not save the analysis: ${message}` });
    }
  },
);

const costAnalysisRevisionBody = z.object({ expectedRevision: z.number().int().positive() });

router.post(
  "/api/devis/:devisId/cost-analysis/confirm",
  requireAuth,
  validateRequest({ params: costAnalysisDevisParams, body: costAnalysisRevisionBody }),
  async (req, res) => {
    try {
      const { expectedRevision } = req.body as z.infer<typeof costAnalysisRevisionBody>;
      const actor = await costAnalysisActorEmail(req);
      const result = await confirmCostAnalysis(Number(req.params.devisId), expectedRevision, actor);
      sendCostAnalysisOutcome(res, result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(422).json({ message: `Could not confirm the analysis: ${message}` });
    }
  },
);

router.delete(
  "/api/devis/:devisId/cost-analysis",
  requireAuth,
  validateRequest({ params: costAnalysisDevisParams, body: costAnalysisRevisionBody }),
  async (req, res) => {
    const { expectedRevision } = req.body as z.infer<typeof costAnalysisRevisionBody>;
    const result = await removeCostAnalysis(Number(req.params.devisId), expectedRevision);
    sendCostAnalysisOutcome(res, result);
  },
);

export default router;
