import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "../db";
import { claimCheckEvents, contractors, devis, invoices, projects, users } from "@shared/schema";
import { eq } from "drizzle-orm";
import { getClaimWorkspace, markClaimChecked } from "../services/claim-workspace.service";

/**
 * Two claim-workspace deposit defects:
 *  - after an invoice is linked as the Devis deposit invoice, the list shows
 *    it as deposit:<devis>; opening invoice:<id> must point there instead of
 *    stranding the workspace with no claim;
 *  - a no-invoice deposit must stay on the check step until "Claim checked"
 *    is recorded against the exact version shown.
 */

let projectId: number;
let contractorId: number;
let userId: number;

beforeAll(async () => {
  const stamp = Date.now();
  const [p] = await db.insert(projects).values({ code: `CWD-${stamp}`, name: "Claim workspace deposits", clientName: "Client", status: "active" }).returning();
  projectId = p.id;
  const [c] = await db.insert(contractors).values({ name: `CWD Contractor ${stamp}` }).returning();
  contractorId = c.id;
  const [u] = await db.insert(users).values({ googleId: `cwd-${stamp}`, email: `cwd-${stamp}@test.local` }).returning();
  userId = u.id;
});

afterAll(async () => {
  await db.delete(claimCheckEvents).where(eq(claimCheckEvents.projectId, projectId));
  await db.update(devis).set({ acompteInvoiceId: null }).where(eq(devis.projectId, projectId));
  await db.delete(invoices).where(eq(invoices.projectId, projectId));
  await db.delete(devis).where(eq(devis.projectId, projectId));
  await db.delete(contractors).where(eq(contractors.id, contractorId));
  await db.delete(projects).where(eq(projects.id, projectId));
  await db.delete(users).where(eq(users.id, userId));
});

async function signedDevis(code: string, over: Partial<typeof devis.$inferInsert> = {}) {
  const [d] = await db.insert(devis).values({
    projectId, contractorId, devisCode: code, descriptionFr: code, amountHt: "10000.00", amountTtc: "12000.00",
    signOffStage: "client_signed_off", status: "confirmed", ...over,
  }).returning();
  return d;
}

describe("claim workspace deposit keys (integration)", () => {
  it("a linked deposit invoice resolves to its deposit claim", async () => {
    const d = await signedDevis("CWD.L", { acompteState: "pending", acompteAmountHt: "3000.00" });
    const [inv] = await db.insert(invoices).values({
      devisId: d.id, contractorId, projectId, invoiceNumber: "CWD-AC1", amountHt: "3000.00", tvaAmount: "600.00", amountTtc: "3600.00", status: "approved",
    }).returning();
    await db.update(devis).set({ acompteInvoiceId: inv.id }).where(eq(devis.id, d.id));

    const viaInvoice = await getClaimWorkspace(`invoice:${inv.id}`);
    expect(viaInvoice.canonicalKey).toBe(`deposit:${d.id}`);
    expect(viaInvoice.claim?.key).toBe(`deposit:${d.id}`);
    expect(viaInvoice.depositLink).toBeNull();

    const viaDeposit = await getClaimWorkspace(`deposit:${d.id}`);
    expect(viaDeposit.canonicalKey).toBe(`deposit:${d.id}`);
    expect(viaDeposit.claim?.type).toBe("deposit");
  });

  it("a no-invoice deposit waits for an explicit check of the version on screen", async () => {
    const d = await signedDevis("CWD.N", { acompteState: "pending", acompteAmountHt: "2000.00" });
    const before = await getClaimWorkspace(`deposit:${d.id}`);
    expect(before.depositCheckPending).toBe(true);

    await markClaimChecked(`deposit:${d.id}`, { version: before.version }, userId);
    const after = await getClaimWorkspace(`deposit:${d.id}`);
    expect(after.depositCheckPending).toBe(false);

    // A changed amount is a new version: the check must be recorded again.
    await db.update(devis).set({ acompteAmountHt: "2500.00" }).where(eq(devis.id, d.id));
    const changed = await getClaimWorkspace(`deposit:${d.id}`);
    expect(changed.version).not.toBe(before.version);
    expect(changed.depositCheckPending).toBe(true);
  });
});
