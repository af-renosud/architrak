import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "../db";
import { certificats, certificatSources, contractors, devis, invoices, projects } from "@shared/schema";
import { eq, inArray } from "drizzle-orm";
import { createInvoicedDepositCertificate } from "../services/acompte.service";

/**
 * A deposit whose facture d'acompte is already linked (state 'invoiced')
 * must still be certifiable: the certificate takes the invoice's own
 * figures, claims the invoice as its source, and refuses a second run.
 */

let projectId: number;
let contractorId: number;
let devisId: number;
let invoiceId: number;

beforeAll(async () => {
  const [p] = await db.insert(projects)
    .values({ code: `INVDEP-${Date.now()}`, name: "Invoiced deposit", clientName: "Test Client", status: "active" })
    .returning();
  projectId = p.id;
  const [c] = await db.insert(contractors).values({ name: `Invoiced Deposit Co ${Date.now()}` }).returning();
  contractorId = c.id;
  const [d] = await db.insert(devis).values({
    projectId, contractorId, devisCode: "ID.1", descriptionFr: "Toiture",
    amountHt: "127019.46", amountTtc: "135697.00",
    signOffStage: "client_signed_off", accountingState: "active",
    acompteRequired: true, acomptePercent: "30.00", acompteAmountHt: "38105.84",
  }).returning();
  devisId = d.id;
  const [inv] = await db.insert(invoices).values({
    devisId, contractorId, projectId, invoiceNumber: "FD-TEST",
    amountHt: "37008.27", tvaAmount: "3700.83", amountTtc: "40709.10",
    status: "pending", dateIssued: "2026-12-03",
  }).returning();
  invoiceId = inv.id;
  await db.update(devis).set({ acompteInvoiceId: inv.id, acompteState: "invoiced" }).where(eq(devis.id, devisId));
});

afterAll(async () => {
  const certs = await db.select({ id: certificats.id }).from(certificats).where(eq(certificats.projectId, projectId));
  if (certs.length) await db.delete(certificatSources).where(inArray(certificatSources.certificatId, certs.map((c) => c.id)));
  await db.delete(certificats).where(eq(certificats.projectId, projectId));
  await db.update(devis).set({ acompteInvoiceId: null }).where(eq(devis.id, devisId));
  await db.delete(invoices).where(eq(invoices.projectId, projectId));
  await db.delete(devis).where(eq(devis.projectId, projectId));
  await db.delete(contractors).where(eq(contractors.id, contractorId));
  await db.delete(projects).where(eq(projects.id, projectId));
});

describe("deposit certificate from a linked deposit invoice", () => {
  it("requires the invoice to be approved", async () => {
    const result = await createInvoicedDepositCertificate(devisId);
    expect(result).toMatchObject({ ok: false, code: "acompte_invoice_not_approved" });
  });

  it("certifies the invoice figures once and claims the invoice", async () => {
    await db.update(invoices).set({ status: "approved" }).where(eq(invoices.id, invoiceId));
    const result = await createInvoicedDepositCertificate(devisId);
    if (!result.ok) throw new Error(`unexpected refusal ${result.code}`);
    expect(result.certificat).toMatchObject({
      acompteDevisId: devisId,
      totalWorksHt: "37008.27",
      retenueGarantie: "0.00",
      periodAcompteRecoupment: "0.00",
      netToPayHt: "37008.27",
      tvaAmount: "3700.83",
      netToPayTtc: "40709.10",
      tvaRatePercent: "10.00",
      tvaEvidenceKind: "exact_invoices",
    });
    const sources = await db.select().from(certificatSources).where(eq(certificatSources.certificatId, result.certificat.id));
    expect(sources.map((s) => s.invoiceId)).toEqual([invoiceId]);

    const again = await createInvoicedDepositCertificate(devisId);
    expect(again).toMatchObject({ ok: false, code: "acompte_certificat_exists" });
  });
});
