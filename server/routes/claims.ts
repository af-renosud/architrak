/**
 * Claim workspace routes (docs/payment-workflow-audit.md): open a claim,
 * mark it checked, and ask the contractor questions about it.
 *
 * Questions reuse the devis question system end to end: the same rows,
 * portal and per-question actions (`/api/devis-checks/:checkId/*`).
 *
 * NOTE: no `router.use(requireAuth)` — see the comment in devis-checks.ts;
 * every route here sits behind the `/api` auth perimeter.
 */
import { Router, type Response } from "express";
import { z } from "zod";
import { validateRequest } from "../middleware/validate";
import { CLAIM_KEY_PATTERN, claimCheckedBodySchema, claimQuestionBodySchema } from "@shared/claim-workspace";
import {
  ClaimWorkspaceError,
  claimQuestionBundle,
  createClaimQuestion,
  getClaimWorkspace,
  listClaimQuestions,
  markClaimChecked,
} from "../services/claim-workspace.service";
import { sendCheckBundle } from "../services/check-bundle-send";

const router = Router();

const keyParams = z.object({ key: z.string().regex(CLAIM_KEY_PATTERN) }).strict();
const emptyBody = z.object({}).strict();

function handle(err: unknown, res: Response) {
  if (err instanceof ClaimWorkspaceError) {
    return res.status(err.status).json({ message: err.message, ...(err.code ? { code: err.code } : {}), ...(err.details ?? {}) });
  }
  throw err;
}

router.get("/api/claims/:key", validateRequest({ params: keyParams }), async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.json(await getClaimWorkspace(String(req.params.key)));
  } catch (err) {
    handle(err, res);
  }
});

router.post(
  "/api/claims/:key/checked",
  validateRequest({ params: keyParams, body: claimCheckedBodySchema }),
  async (req, res) => {
    const key = String(req.params.key);
    const userId = req.session?.userId;
    if (userId == null) return res.status(401).json({ message: "Authentication required" });
    try {
      const result = await markClaimChecked(key, claimCheckedBodySchema.parse(req.body), Number(userId));
      res.json({ ...result, workspace: await getClaimWorkspace(key) });
    } catch (err) {
      handle(err, res);
    }
  },
);

router.get("/api/claims/:key/questions", validateRequest({ params: keyParams }), async (req, res) => {
  try {
    res.json(await listClaimQuestions(String(req.params.key)));
  } catch (err) {
    handle(err, res);
  }
});

router.post(
  "/api/claims/:key/questions",
  validateRequest({ params: keyParams, body: claimQuestionBodySchema }),
  async (req, res) => {
    try {
      const body = claimQuestionBodySchema.parse(req.body);
      const userId = req.session?.userId;
      res.status(201).json(await createClaimQuestion(String(req.params.key), body, userId != null ? Number(userId) : null));
    } catch (err) {
      handle(err, res);
    }
  },
);

/** "Envoyer à l'entreprise" for this claim: one email, same portal as the devis. */
router.post(
  "/api/claims/:key/questions/send",
  validateRequest({ params: keyParams, body: emptyBody }),
  async (req, res) => {
    try {
      const bundle = await claimQuestionBundle(String(req.params.key));
      const userId = req.session?.userId;
      const result = await sendCheckBundle({
        devisId: bundle.devisId,
        checks: bundle.checks,
        subject: bundle.subject,
        userId: userId != null ? Number(userId) : null,
      });
      if (!result.ok) return res.status(result.status).json({ message: result.message });
      const { ok: _ok, ...payload } = result;
      void _ok;
      res.json(payload);
    } catch (err) {
      handle(err, res);
    }
  },
);

export default router;
