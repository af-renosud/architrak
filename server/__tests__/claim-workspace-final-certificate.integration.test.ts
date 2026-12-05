import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { db } from "../db";
import { certificats, certificatSources, projects, contractors, marches, devis, invoices } from "@shared/schema";
import { eq, inArray } from "drizzle-orm";
import { createCertificatFromInvoices } from "../services/certificat-from-invoices.service";
import { resolveCertificatDeductions } from "../services/certificat-deductions.service";
import { PvReceptionRequiredError } from "../services/pv-reception.service";

/**
 * Claim workspace — final certificate (solde) from invoices. The workspace
 * forwards isSolde / retenue release / PV override to the existing resolver
 * at creation. The figures must equal, to the cent, what today's path
 * produces: create from the invoice, then recompute the draft as a solde
 * (the PATCH route's resolver call with excludeCertificatId).
 */

let projectId: number;
let contractorId: number;
let devisId: number;
let marcheId: number;

const MONEY = [
  "totalWorksHt", "previousPayments", "retenueGarantie", "cumulativeProrataDeduction", "periodProrataDeduction",
  "cumulativeAcompteRecoupment", "periodAcompteRecoupment", "retenueReleaseAmount", "netToPayHt", "tvaAmount", "netToPayTtc",
] as const;

async function insertInvoice(num: string, ht: string, tva: string, ttc: string) {
  const [inv] = await db.insert(invoices).values({
    devisId, contractorId, projectId, invoiceNumber: num, amountHt: ht, tvaAmount: tva, amountTtc: ttc, status: "approved",
  }).returning();
  return inv;
}

async function removeCert(id: number) {
  await db.delete(certificatSources).where(eq(certificatSources.certificatId, id));
  await db.delete(certificats).where(eq(certificats.id, id));
}

async function clearProject() {
  const rows = await db.select({ id: certificats.id }).from(certificats).where(eq(certificats.projectId, projectId));
  if (rows.length) await db.delete(certificatSources).where(inArray(certificatSources.certificatId, rows.map((r) => r.id)));
  await db.delete(certificats).where(eq(certificats.projectId, projectId));
  await db.delete(invoices).where(eq(invoices.projectId, projectId));
}

beforeAll(async () => {
  const [p] = await db.insert(projects).values({ code: `CWF-${Date.now()}`, name: "Claim workspace final", clientName: "Test Client", status: "active" }).returning();
  projectId = p.id;
  const [c] = await db.insert(contractors).values({ name: `CWF Contractor ${Date.now()}` }).returning();
  contractorId = c.id;
  const [m] = await db.insert(marches).values({
    projectId, contractorId, totalHt: "20000.00", totalTtc: "24000.00", retenueGarantiePercent: "5.00",
  }).returning();
  marcheId = m.id;
  const [d] = await db.insert(devis).values({
    projectId, contractorId, devisCode: "CWF.A", descriptionFr: "Devis CWF", amountHt: "20000.00", amountTtc: "24000.00",
    signOffStage: "client_signed_off", status: "confirmed",
  }).returning();
  devisId = d.id;
});

beforeEach(async () => {
  await clearProject();
  await db.update(marches).set({ pvReceptionStatus: null, receptionDate: null }).where(eq(marches.id, marcheId));
});

afterAll(async () => {
  await clearProject();
  await db.delete(marches).where(eq(marches.projectId, projectId));
  await db.delete(devis).where(eq(devis.projectId, projectId));
  await db.delete(contractors).where(eq(contractors.id, contractorId));
  await db.delete(projects).where(eq(projects.id, projectId));
});

describe("claim workspace — final certificate from invoices (integration)", () => {
  it("a progress certificate is unchanged when no solde option is given", async () => {
    const inv = await insertInvoice("CWF-P1", "10000.00", "2000.00", "12000.00");
    const cert = await createCertificatFromInvoices([inv.id], { projectId, contractorId });
    expect(cert.isSolde).toBe(false);
    expect(cert.retenueReleased).toBe(false);
    expect(cert.totalWorksHt).toBe("10000.00");
    expect(cert.retenueGarantie).toBe("500.00");
    expect(cert.netToPayHt).toBe("9500.00");
    expect(cert.pvOverrideReason).toBeNull();
  });

  it("refuses a final certificate without an approved PV or override, creating nothing", async () => {
    const inv = await insertInvoice("CWF-G1", "10000.00", "2000.00", "12000.00");
    await expect(createCertificatFromInvoices([inv.id], {
      projectId, contractorId, solde: { isSolde: true, userId: null },
    })).rejects.toBeInstanceOf(PvReceptionRequiredError);
    expect(await db.select().from(certificats).where(eq(certificats.projectId, projectId))).toHaveLength(0);
  });

  it("final certificate with release + PV override matches today's create-then-recompute figures to the cent", async () => {
    const first = await insertInvoice("CWF-S1", "10000.00", "2000.00", "12000.00");
    const progress = await createCertificatFromInvoices([first.id], { projectId, contractorId });
    await db.update(certificats).set({ status: "sent" }).where(eq(certificats.id, progress.id));
    const second = await insertInvoice("CWF-S2", "10000.00", "2000.00", "12000.00");

    const viaWorkspace = await createCertificatFromInvoices([second.id], {
      projectId, contractorId,
      solde: { isSolde: true, releaseRetenue: true, releaseReason: "End of guarantee period", pvOverrideReason: "Legacy project, no PV workflow", userId: null },
    });
    expect(viaWorkspace.isSolde).toBe(true);
    expect(viaWorkspace.retenueReleased).toBe(true);
    expect(viaWorkspace.retenueReleaseReason).toBe("End of guarantee period");
    expect(viaWorkspace.retenueReleaseDate).not.toBeNull();
    expect(viaWorkspace.pvOverrideReason).toBe("Legacy project, no PV workflow");
    expect(viaWorkspace.pvOverrideAt).not.toBeNull();
    expect(viaWorkspace.totalWorksHt).toBe("20000.00");
    expect(viaWorkspace.retenueGarantie).toBe("1000.00");
    const figures = Object.fromEntries(MONEY.map((k) => [k, viaWorkspace[k]]));
    await removeCert(viaWorkspace.id);

    // Today's path: plain draft from the invoice, then the PATCH recompute.
    const draft = await createCertificatFromInvoices([second.id], { projectId, contractorId });
    const recomputed = await resolveCertificatDeductions({
      projectId, contractorId, totalWorksHt: draft.totalWorksHt, pvMvAdjustment: draft.pvMvAdjustment,
      previousPayments: draft.previousPayments, isSolde: true, releaseRetenue: true, pvOverride: true,
      excludeCertificatId: draft.id,
      documentaryBasisInvoices: [{ amountHt: second.amountHt, amountTtc: second.amountTtc }],
    });
    const today = { ...Object.fromEntries(MONEY.map((k) => [k, draft[k]])), ...Object.fromEntries(MONEY.filter((k) => k in recomputed).map((k) => [k, (recomputed as Record<string, unknown>)[k]])) };
    expect(figures).toEqual(today);
  });

  it("an approved PV unlocks the final certificate without an override", async () => {
    await db.update(marches).set({ pvReceptionStatus: "approved", receptionDate: "2026-11-30" }).where(eq(marches.id, marcheId));
    const inv = await insertInvoice("CWF-A1", "20000.00", "4000.00", "24000.00");
    const cert = await createCertificatFromInvoices([inv.id], { projectId, contractorId, solde: { isSolde: true, userId: null } });
    expect(cert.isSolde).toBe(true);
    expect(cert.pvOverrideReason).toBeNull();
    expect(cert.retenueReleased).toBe(false);
    expect(cert.retenueGarantie).toBe("1000.00");
    expect(cert.netToPayHt).toBe("19000.00");
  });
});
