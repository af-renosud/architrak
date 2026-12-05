import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import http from "http";
import express from "express";
import type { AddressInfo } from "net";
import { db } from "../db";
import { certificats, claimCheckEvents, contractors, devis, invoices, projects, users } from "@shared/schema";
import { eq } from "drizzle-orm";
import acompteRouter from "../routes/acompte";
import { getClaimWorkspace, markClaimChecked } from "../services/claim-workspace.service";

/**
 * A no-invoice deposit check is bound to the exact figures on screen. If
 * another session links a deposit invoice (with different amounts) before
 * the architect presses Prepare, the stale workspace request must be refused
 * — never silently certify the invoice's unreviewed figures.
 */

vi.mock("../auth/middleware", () => ({
  requireAuth: (req: { session: { userId?: number } }, _res: unknown, next: () => void) => {
    req.session ??= {};
    req.session.userId = 1;
    next();
  },
}));

let projectId: number;
let contractorId: number;
let userId: number;
let server: http.Server;
let base: string;

beforeAll(async () => {
  const stamp = Date.now();
  const [p] = await db.insert(projects).values({ code: `DCR-${stamp}`, name: "Deposit check race", clientName: "Client", status: "active" }).returning();
  projectId = p.id;
  const [c] = await db.insert(contractors).values({ name: `DCR Contractor ${stamp}` }).returning();
  contractorId = c.id;
  const [u] = await db.insert(users).values({ googleId: `dcr-${stamp}`, email: `dcr-${stamp}@test.local` }).returning();
  userId = u.id;

  const app = express();
  app.use(express.json());
  app.use(acompteRouter);
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ message: err instanceof Error ? err.message : "error" });
  });
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (server) await new Promise<void>((r) => server.close(() => r()));
  await db.delete(claimCheckEvents).where(eq(claimCheckEvents.projectId, projectId));
  await db.delete(certificats).where(eq(certificats.projectId, projectId));
  await db.update(devis).set({ acompteInvoiceId: null }).where(eq(devis.projectId, projectId));
  await db.delete(invoices).where(eq(invoices.projectId, projectId));
  await db.delete(devis).where(eq(devis.projectId, projectId));
  await db.delete(contractors).where(eq(contractors.id, contractorId));
  await db.delete(projects).where(eq(projects.id, projectId));
  await db.delete(users).where(eq(users.id, userId));
});

describe("deposit check vs concurrently linked invoice (route)", () => {
  it("refuses a stale no-invoice check once an invoice has been linked", async () => {
    const [d] = await db.insert(devis).values({
      projectId, contractorId, devisCode: "DCR.1", descriptionFr: "DCR", amountHt: "10000.00", amountTtc: "12000.00",
      acompteRequired: true, acompteAmountHt: "2000.00", acompteState: "pending",
      signOffStage: "client_signed_off", status: "confirmed",
    }).returning();

    // Architect checks the no-invoice deposit at 2,000 HT.
    const ws = await getClaimWorkspace(`deposit:${d.id}`);
    await markClaimChecked(`deposit:${d.id}`, { version: ws.version }, userId);

    // Another session links an approved deposit invoice with different amounts.
    const [inv] = await db.insert(invoices).values({
      devisId: d.id, contractorId, projectId, invoiceNumber: "DCR-AC1",
      amountHt: "3500.00", tvaAmount: "700.00", amountTtc: "4200.00", status: "approved",
    }).returning();
    await db.update(devis).set({ acompteInvoiceId: inv.id, acompteState: "invoiced" }).where(eq(devis.id, d.id));

    // The stale workspace presses Prepare with the old checked version.
    const res = await fetch(`${base}/api/devis/${d.id}/acompte/generate-certificat`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ claimVersion: ws.version }),
    });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("claim_check_stale");

    const created = await db.select().from(certificats).where(eq(certificats.projectId, projectId));
    expect(created).toHaveLength(0);
  });
});
