import { Router, type Response } from "express";
import { z } from "zod";
import { requireAuth } from "../auth/middleware";
import { validateRequest } from "../middleware/validate";
import {
  addDocumentNote,
  documentNoteCounts,
  DocumentNoteError,
  listDocumentNotes,
  withdrawDocumentNote,
  type NoteSubject,
} from "../services/document-notes.service";

/**
 * Running internal notes on quotations and invoices. Internal only: these
 * routes sit behind staff auth and nothing here is copied to client or
 * contractor surfaces.
 */
const router = Router();

const idParams = z.object({ id: z.coerce.number().int().positive() });
const projectParams = z.object({ projectId: z.coerce.number().int().positive() });
const noteBody = z.object({ body: z.string().max(5000) }).strict();

function fail(res: Response, error: unknown) {
  if (error instanceof DocumentNoteError) return res.status(error.status).json({ message: error.message });
  throw error;
}

for (const [path, kind] of [["devis", "devis"], ["invoices", "invoice"]] as const) {
  router.get(`/api/${path}/:id/notes`, requireAuth, validateRequest({ params: idParams }), async (req, res) => {
    const subject: NoteSubject = { kind, id: Number(req.params.id) };
    try {
      res.json(await listDocumentNotes(subject, req.session.userId!));
    } catch (error) {
      fail(res, error);
    }
  });
  router.post(`/api/${path}/:id/notes`, requireAuth, validateRequest({ params: idParams, body: noteBody }), async (req, res) => {
    const subject: NoteSubject = { kind, id: Number(req.params.id) };
    try {
      await addDocumentNote(subject, req.session.userId!, req.body.body);
      res.status(201).json(await listDocumentNotes(subject, req.session.userId!));
    } catch (error) {
      fail(res, error);
    }
  });
}

router.delete("/api/document-notes/:id", requireAuth, validateRequest({ params: idParams }), async (req, res) => {
  try {
    await withdrawDocumentNote(Number(req.params.id), req.session.userId!);
    res.status(204).end();
  } catch (error) {
    fail(res, error);
  }
});

router.get("/api/projects/:projectId/document-note-counts", requireAuth, validateRequest({ params: projectParams }), async (req, res) => {
  res.json(await documentNoteCounts(Number(req.params.projectId)));
});

export default router;
