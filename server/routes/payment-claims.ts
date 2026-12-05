import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth/middleware";
import { validateRequest } from "../middleware/validate";
import { listPaymentClaims } from "../services/payment-claims.service";

const router = Router();

const querySchema = z
  .object({ projectId: z.coerce.number().int().positive().optional() })
  .strict();

/** Read-only "To certify" list: every open request for money, grouped by contractor. */
router.get("/api/payment-claims", requireAuth, validateRequest({ query: querySchema }), async (req, res) => {
  const { projectId } = req.query as z.infer<typeof querySchema>;
  res.json(await listPaymentClaims({ projectId }));
});

export default router;
