import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "../db";
import { certificats, certificatSources, contractors, devis, invoices, projects } from "@shared/schema";
import { eq } from "drizzle-orm";
import { reclassifyDepositPaidAsWorks } from "../services/acompte.service";
import { resolveCertificatDeductionsWithExplanation } from "../services/certificat-deductions.service";

/**
 * A deposit invoice certified on an ordinary progress certificate (as if it
 * were work done) must leave the works chain: the next certificate counts
 * only real works, holds retenue on works only, and recovers the deposit
 * actually paid in proportion to progress (default rule without a Marché,
 * contract total from the signed Devis). Mirrors a real production case.
 */

let projectId: number;
let contractorId: number;
let devisId: number;
let depositCertId: number;

beforeAll(async () => {
  const [p] = await db.insert(projects)
    .values({ code: `DEPWORKS-${Date.now()}`, name: "Deposit certified as works", clientName: "Test Client", status: "active" })
    .returning();
  projectId = p.id;
  const [c] = await db.insert(contractors).values({ name: `Deposit Works Co ${Date.now()}` }).returning();
  contractorId = c.id;
  const [d] = await db.insert(devis).values({
    projectId, contractorId, devisCode: "DW.1", descriptionFr: "Divers",
    amountHt: "63340.00", amountTtc: "69674.00",
    signOffStage: "client_signed_off", accountingState: "active",
    acompteRequired: true, acomptePercent: "30.00", acompteAmountHt: "19002.00",
  }).returning();
  devisId = d.id;
  const [inv] = await db.insert(invoices).values({
    devisId, contractorId, projectId, invoiceNumber: "DV-DEP",
    amountHt: "19002.00", tvaAmount: "1900.20", amountTtc: "20902.20",
    status: "approved", dateIssued: "2026-09-25",
  }).returning();
  await db.update(devis).set({ acompteInvoiceId: inv.id, acompteState: "invoiced" }).where(eq(devis.id, devisId));
  // The deposit was certified as works, with 5 % retenue withheld from it.
  const [cert] = await db.insert(certificats).values({
    projectId, contractorId, certificateRef: "C1", dateIssued: "2026-10-06",
    totalWorksHt: "19002.00", previousPayments: "0.00", retenueGarantie: "950.10",
    netToPayHt: "18051.90", tvaAmount: "1805.19", netToPayTtc: "19857.09",
    tvaRatePercent: "10.00", status: "paid", pdfStorageKey: "test/c1.pdf",
  }).returning();
  depositCertId = cert.id;
  await db.insert(certificatSources).values({ certificatId: cert.id, invoiceId: inv.id });
});

afterAll(async () => {
  await db.delete(certificatSources).where(eq(certificatSources.certificatId, depositCertId));
  await db.delete(certificats).where(eq(certificats.projectId, projectId));
  await db.update(devis).set({ acompteInvoiceId: null }).where(eq(devis.id, devisId));
  await db.delete(invoices).where(eq(invoices.projectId, projectId));
  await db.delete(devis).where(eq(devis.projectId, projectId));
  await db.delete(contractors).where(eq(contractors.id, contractorId));
  await db.delete(projects).where(eq(projects.id, projectId));
});

describe("deposit invoice certified as works", () => {
  it("moves the certificate out of the works chain and recovers the deposit by progress", async () => {
    expect(await reclassifyDepositPaidAsWorks(projectId)).toEqual([depositCertId]);
    expect(await reclassifyDepositPaidAsWorks(projectId)).toEqual([]);

    const { deductions, explanation } = await resolveCertificatDeductionsWithExplanation({
      projectId,
      contractorId,
      totalWorksHt: "27300.00",
      pvMvAdjustment: "0.00",
      previousPayments: "0.00",
      documentaryBasisInvoices: [{ amountHt: "27300.00", amountTtc: "30030.00" }],
    });

    const [settled] = await db.select().from(devis).where(eq(devis.id, devisId));
    expect(settled.acompteState).toBe("paid");
    expect(settled.acomptePaidVia).toBe("invoice");
    expect(explanation.acompteRecovery).toEqual({
      rule: "progress",
      ruleSource: "default",
      paidAcompteHt: "18051.90",
      contractTotalHt: "63340.00",
      contractTotalSource: "signed_quotations",
      progressPercent: "43.10",
    });
    expect(deductions).toMatchObject({
      retenueGarantie: "1365.00",
      periodAcompteRecoupment: "7780.37",
      netToPayHt: "18154.63",
      netToPayTtc: "19970.09",
    });
  });
});
