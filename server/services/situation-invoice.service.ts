/**
 * The step after a confirmed situation: tie it to the contractor's invoice so
 * the ordinary invoice-first certificate flow can certify it.
 *
 * French practice differs by contractor, and the architect decides:
 *  - "The situation is the invoice" (e.g. a facture de situation): an invoice
 *    record is created from the confirmed situation's own figures and PDF,
 *    then approved through the normal approval service (fee entries included).
 *  - "A separate invoice follows": when it arrives on the devis, the
 *    architect links that invoice to the situation.
 * Either way the certificate is then built from the invoice, using the
 * situation's period figures (see certificat-from-invoices.service).
 *
 * Every mutation locks the situation row and re-checks under the lock.
 * Undo is refused once the invoice is in a live certificate.
 */
import { and, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import {
  devis as devisTable, feeEntries, fees, invoiceAcompteApplications, invoices, projects, situations,
  type Invoice, type Situation,
} from "@shared/schema";
import { approveInvoice } from "./invoice-approval.service";
import { hasLiveCertificateSource } from "./invoice-certificate-source-guard.service";

export class SituationInvoiceError extends Error {
  constructor(message: string, public status: number = 409) {
    super(message);
    this.name = "SituationInvoiceError";
  }
}

const storedHeader = z.object({
  reference: z.string().nullable().optional(),
  date: z.string().nullable().optional(),
});

/** Marker stored on invoices created from a situation; undo deletes only those. */
export function situationInvoiceNote(situation: Pick<Situation, "situationNumber">): string {
  return `Recorded from Situation n°${situation.situationNumber}: the architect confirmed the contractor's situation is their invoice.`;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function lockConfirmedSituation(tx: Tx, situationId: number) {
  const [situation] = await tx.select().from(situations).where(eq(situations.id, situationId)).for("update");
  if (!situation) throw new SituationInvoiceError("Situation not found", 404);
  if (situation.status !== "confirmed") {
    throw new SituationInvoiceError("Confirm the situation before choosing its invoice.");
  }
  const [devis] = await tx.select().from(devisTable).where(eq(devisTable.id, situation.devisId));
  if (!devis) throw new SituationInvoiceError("Devis not found", 404);
  const [project] = await tx.select({ archivedAt: projects.archivedAt }).from(projects).where(eq(projects.id, devis.projectId));
  if (!project || project.archivedAt != null) throw new SituationInvoiceError("This project is archived.");
  return { situation, devis };
}

/** The architect confirms the contractor's situation is their invoice for this period. */
export async function recordSituationAsInvoice(situationId: number): Promise<{ situation: Situation; invoice: Invoice }> {
  const created = await db.transaction(async (tx) => {
    const { situation, devis } = await lockConfirmedSituation(tx, situationId);
    if (situation.invoiceId != null) throw new SituationInvoiceError("This situation already has an invoice.");
    if (!(parseFloat(situation.netHt) > 0)) {
      throw new SituationInvoiceError("This situation claims nothing new this period, so there is nothing to invoice.");
    }
    const header = storedHeader.safeParse(situation.aiExtractedData);
    const reference = header.success ? header.data.reference?.trim() : undefined;
    const [invoice] = await tx.insert(invoices).values({
      devisId: devis.id,
      contractorId: devis.contractorId,
      projectId: devis.projectId,
      invoiceNumber: reference || `Situation n°${situation.situationNumber}`,
      amountHt: situation.netHt,
      tvaAmount: situation.tvaAmount,
      amountTtc: situation.netToPayTtc,
      dateIssued: situation.dateIssued ?? (header.success ? header.data.date ?? null : null) ?? todayIso(),
      status: "pending",
      pdfPath: situation.sourceStorageKey,
      notes: situationInvoiceNote(situation),
    }).returning();
    const [linked] = await tx.update(situations).set({ invoiceId: invoice.id })
      .where(and(eq(situations.id, situation.id), isNull(situations.invoiceId))).returning();
    if (!linked) throw new SituationInvoiceError("This situation already has an invoice.");
    return invoice;
  });
  // Approval runs through the shared service so the architect's fee entry is recorded.
  const approval = await approveInvoice(created.id);
  if (!approval.success) {
    const message = "message" in approval.data && typeof approval.data.message === "string" ? approval.data.message : "approval failed";
    throw new SituationInvoiceError(`Invoice recorded but not approved: ${message}. Approve it in Invoices.`);
  }
  const [situation] = await db.select().from(situations).where(eq(situations.id, situationId));
  const [invoice] = await db.select().from(invoices).where(eq(invoices.id, created.id));
  return { situation, invoice };
}

/** Link a separately received contractor invoice to the confirmed situation it bills. */
export async function linkInvoiceToSituation(situationId: number, invoiceId: number): Promise<Situation> {
  return db.transaction(async (tx) => {
    const { situation, devis } = await lockConfirmedSituation(tx, situationId);
    if (situation.invoiceId === invoiceId) return situation;
    if (situation.invoiceId != null) throw new SituationInvoiceError("This situation already has an invoice. Remove it first.");
    const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).for("update");
    if (!invoice || invoice.devisId !== devis.id) throw new SituationInvoiceError("That invoice is not on this devis.", 400);
    if (devis.acompteInvoiceId === invoice.id) throw new SituationInvoiceError("That is the deposit invoice; it cannot bill a situation.", 400);
    if (invoice.status === "void" || invoice.status === "rejected") throw new SituationInvoiceError(`That invoice is ${invoice.status}.`, 400);
    if (await hasLiveCertificateSource(tx, invoice.id)) throw new SituationInvoiceError("That invoice is already in a certificate.");
    const [other] = await tx.select({ n: situations.situationNumber }).from(situations)
      .where(and(eq(situations.invoiceId, invoice.id), ne(situations.id, situation.id))).limit(1);
    if (other) throw new SituationInvoiceError(`That invoice already bills Situation n°${other.n}.`);
    const [linked] = await tx.update(situations).set({ invoiceId: invoice.id })
      .where(and(eq(situations.id, situation.id), isNull(situations.invoiceId))).returning();
    if (!linked) throw new SituationInvoiceError("This situation already has an invoice.");
    return linked;
  });
}

/**
 * Remove an invoice that only recorded the situation, reversing the fee entry
 * its approval created. Refused once that fee was billed or a deposit was
 * applied against the invoice.
 */
async function deleteRecordedInvoice(tx: Tx, invoice: Invoice) {
  const [application] = await tx.select({ id: invoiceAcompteApplications.id }).from(invoiceAcompteApplications)
    .where(eq(invoiceAcompteApplications.invoiceId, invoice.id)).limit(1);
  if (application) throw new SituationInvoiceError("A deposit has already been applied to this invoice; it can no longer be removed.");
  const entries = await tx.select().from(feeEntries).where(eq(feeEntries.invoiceId, invoice.id)).for("update");
  if (entries.some((e) => e.pennylaneInvoiceId != null || e.pennylaneInvoiceRef != null || e.pennylanePaidAt != null || e.status !== "pending")) {
    throw new SituationInvoiceError("The architect's fee for this invoice has already been billed; it can no longer be removed.");
  }
  await tx.delete(feeEntries).where(eq(feeEntries.invoiceId, invoice.id));
  for (const feeId of Array.from(new Set(entries.map((e) => e.feeId)))) {
    const [aggregate] = await tx.select().from(fees).where(eq(fees.id, feeId)).for("update");
    const remaining = await tx.select().from(feeEntries).where(eq(feeEntries.feeId, feeId));
    const baseHt = remaining.reduce((sum, e) => sum + parseFloat(e.baseHt), 0);
    const feeAmount = remaining.reduce((sum, e) => sum + parseFloat(e.feeAmount), 0);
    const invoiced = parseFloat(aggregate?.invoicedAmount ?? "0");
    if (feeAmount < invoiced - 0.005) {
      throw new SituationInvoiceError("Removing this invoice would take the fees below what has already been billed.");
    }
    await tx.update(fees).set({
      baseAmountHt: baseHt.toFixed(2), feeAmountHt: feeAmount.toFixed(2), remainingAmount: (feeAmount - invoiced).toFixed(2),
    }).where(eq(fees.id, feeId));
  }
  await tx.delete(invoices).where(eq(invoices.id, invoice.id));
}

/**
 * Undo the choice while no certificate uses it. An invoice created from the
 * situation is deleted (it was only a record of the situation); a separately
 * received invoice is just unlinked and stays on the devis.
 */
export async function unlinkSituationInvoice(situationId: number): Promise<Situation> {
  return db.transaction(async (tx) => {
    const { situation } = await lockConfirmedSituation(tx, situationId);
    if (situation.invoiceId == null) return situation;
    const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, situation.invoiceId)).for("update");
    if (invoice && await hasLiveCertificateSource(tx, invoice.id)) {
      throw new SituationInvoiceError("This invoice is already in a certificate; reissue the certificate instead.");
    }
    const [updated] = await tx.update(situations).set({ invoiceId: null }).where(eq(situations.id, situation.id)).returning();
    if (invoice && invoice.notes === situationInvoiceNote(situation) && invoice.datePaid == null) {
      await deleteRecordedInvoice(tx, invoice);
    }
    return updated;
  });
}
