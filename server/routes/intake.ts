import { Router } from "express";
import { z } from "zod";
import type { Request, Response, NextFunction } from "express";
import { MulterError } from "multer";
import { storage } from "../storage";
import { intakeUpload } from "../middleware/upload";
import { getDocumentStream } from "../storage/object-storage";
import { validateRequest } from "../middleware/validate";
import { requireAuth } from "../auth/middleware";
import {
  InboxError,
  countInboxItems,
  createManualInboxItem,
  createQuotationFromInboxItem,
  dismissInboxItem,
  fileInboxItemUnderDevis,
  listInboxItems,
  sendInboxItemToFeeReview,
} from "../services/intake/inbox.service";

/**
 * The document inbox (backstop). The architect's normal route is uploading
 * inside the right devis; this inbox only catches the few relevant Devis /
 * Facture / Situation / Honoraires PDFs arriving by Gmail (plus manual
 * uploads). Each card is filed by the architect — choosing the devis is the
 * link — or dismissed. Nothing is analysed or linked automatically.
 */
const router = Router();

const projectIdParams = z.object({ projectId: z.coerce.number().int().positive() });
const intakeIdParams = z.object({ id: z.coerce.number().int().positive() });
const inboxKindSchema = z.enum(["devis", "facture", "situation", "honoraires"]);

function actorOf(req: Request): string {
  return req.session.userId != null ? `user:${req.session.userId}` : "operator";
}

function sendInboxError(res: Response, next: NextFunction, error: unknown) {
  if (error instanceof InboxError) return res.status(error.status).json({ message: error.message });
  return next(error);
}

router.get("/api/inbox", requireAuth, validateRequest({ query: z.object({}).passthrough() }), async (_req, res, next) => {
  try { res.json(await listInboxItems()); } catch (error) { next(error); }
});

router.get("/api/inbox/count", requireAuth, validateRequest({ query: z.object({}).passthrough() }), async (_req, res, next) => {
  try { res.json({ count: await countInboxItems() }); } catch (error) { next(error); }
});

router.get(
  "/api/projects/:projectId/inbox",
  requireAuth,
  validateRequest({ params: projectIdParams }),
  async (req, res, next) => {
    try { res.json(await listInboxItems(Number(req.params.projectId))); } catch (error) { next(error); }
  },
);

const fileBodySchema = z.object({
  devisId: z.number().int().positive(),
  as: z.enum(["invoice", "situation"]),
}).strict();

router.post(
  "/api/inbox/:id/file",
  requireAuth,
  validateRequest({ params: intakeIdParams, body: fileBodySchema }),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof fileBodySchema>;
      const result = await fileInboxItemUnderDevis({
        id: Number(req.params.id), devisId: body.devisId, as: body.as, actor: actorOf(req),
      });
      res.status(201).json(result);
    } catch (error) {
      sendInboxError(res, next, error);
    }
  },
);

router.post(
  "/api/inbox/:id/create-quotation",
  requireAuth,
  validateRequest({ params: intakeIdParams, body: z.object({}).strict() }),
  async (req, res, next) => {
    try {
      res.status(201).json(await createQuotationFromInboxItem({ id: Number(req.params.id), actor: actorOf(req) }));
    } catch (error) {
      sendInboxError(res, next, error);
    }
  },
);

router.post(
  "/api/inbox/:id/send-to-fee-review",
  requireAuth,
  validateRequest({ params: intakeIdParams, body: z.object({}).strict() }),
  async (req, res, next) => {
    try {
      res.status(201).json(await sendInboxItemToFeeReview({ id: Number(req.params.id), actor: actorOf(req) }));
    } catch (error) {
      sendInboxError(res, next, error);
    }
  },
);

router.post(
  "/api/inbox/:id/dismiss",
  requireAuth,
  validateRequest({ params: intakeIdParams, body: z.object({}).strict() }),
  async (req, res, next) => {
    try {
      await dismissInboxItem(Number(req.params.id));
      res.json({ id: Number(req.params.id), dismissed: true });
    } catch (error) {
      sendInboxError(res, next, error);
    }
  },
);

function intakeUploadSingle(req: Request, res: Response, next: NextFunction) {
  intakeUpload.single("file")(req, res, (err: unknown) => {
    if (err) {
      const message =
        err instanceof MulterError
          ? err.code === "LIMIT_FILE_SIZE"
            ? "File too large (max 25 MB)."
            : err.message
          : err instanceof Error
            ? err.message
            : "Upload failed";
      return res.status(400).json({ message });
    }
    next();
  });
}

const uploadBodySchema = z.object({
  kind: inboxKindSchema,
  notes: z.string().max(2000).optional(),
});

/** Manual upload into the inbox: stored as a card, never analysed on arrival. */
router.post(
  "/api/projects/:projectId/intake/upload",
  requireAuth,
  intakeUploadSingle,
  validateRequest({ params: projectIdParams, body: uploadBodySchema }),
  async (req, res, next) => {
    const file = req.file;
    if (!file) return res.status(400).json({ message: "No file provided" });
    try {
      const body = req.body as z.infer<typeof uploadBodySchema>;
      const doc = await createManualInboxItem({
        projectId: Number(req.params.projectId),
        kind: body.kind,
        file,
        uploadedBy: actorOf(req),
        notes: body.notes ?? null,
      });
      res.status(201).json(doc);
    } catch (error) {
      sendInboxError(res, next, error);
    }
  },
);

router.get(
  "/api/intake-documents/:id/download",
  validateRequest({ params: intakeIdParams }),
  async (req, res) => {
    try {
      const doc = await storage.getProjectIntakeDocument(Number(req.params.id));
      if (!doc) return res.status(404).json({ message: "Document not found" });

      const { stream, contentType, size } = await getDocumentStream(doc.storageKey);
      res.setHeader("Content-Type", contentType);
      const inline = req.query.inline === "1";
      res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${doc.fileName.replace(/"/g, "")}"`);
      if (size) res.setHeader("Content-Length", String(size));
      stream.pipe(res);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ message: `Download failed: ${message}` });
    }
  },
);

export default router;
