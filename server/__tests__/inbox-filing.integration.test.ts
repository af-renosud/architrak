import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { contractors, devis, devisLineItems, projectIntakeDocuments, projects, situations } from "@shared/schema";

// Inbox v5 filing: the architect chooses the devis; filing a Situation
// creates the normal DRAFT situation on that devis, records the inbox row as
// provenance, and a second filing of the same card is refused with 409.

vi.mock("../storage/object-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../storage/object-storage")>();
  return {
    ...actual,
    getDocumentBuffer: vi.fn(async () => Buffer.from("%PDF-1.7 inbox situation")),
    uploadDocument: vi.fn(async () => `tests/inbox-filing-${Date.now()}.pdf`),
  };
});
vi.mock("../gmail/document-parser", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../gmail/document-parser")>();
  return {
    ...actual,
    parseDocument: vi.fn(async () => ({
      documentType: "situation",
      situationNumber: 1,
      contractorName: "Inbox filing contractor",
      date: "2026-11-20",
      lineItems: [
        { description: "Gros œuvre", percentComplete: 50 },
        { description: "Charpente", percentComplete: 25 },
      ],
    })),
  };
});

vi.mock("../services/reconciliation/reconciliation-queue.service", () => ({
  enqueueReconciliation: vi.fn(async () => undefined),
}));
vi.mock("../services/devis-upload.service", () => ({
  processDevisUpload: vi.fn(async () => ({ success: true, status: 201, data: { devis: { id: devisIdForUpload } } })),
}));
vi.mock("../services/invoice-upload.service", () => ({
  processInvoiceUpload: vi.fn(async () => invoiceUploadResult),
}));
vi.mock("../services/architect-fee-invoice.service", () => ({
  captureArchitectFeeInvoice: vi.fn(async () => ({ outcome: "created", id: 4242 })),
}));

import { InboxError, dismissInboxItem, fileInboxItemUnderDevis, listInboxItems, createQuotationFromInboxItem, sendInboxItemToFeeReview } from "../services/intake/inbox.service";
import { enqueueReconciliation } from "../services/reconciliation/reconciliation-queue.service";
import { captureArchitectFeeInvoice } from "../services/architect-fee-invoice.service";

let devisIdForUpload = 0;
let invoiceUploadResult: { success: boolean; status: number; data: Record<string, unknown> } = { success: true, status: 201, data: {} };

let projectId = 0;
let otherProjectId = 0;
let contractorId = 0;
let devisId = 0;
let otherDevisId = 0;

async function inboxRow(name: string) {
  const [row] = await db.insert(projectIntakeDocuments).values({
    projectId,
    fileName: name,
    storageKey: `tests/inbox-filing/${name}`,
    contentFingerprint: `${name}-${Date.now()}`.padEnd(64, "0").slice(0, 64),
    analysisState: "not_analyzed",
    routingState: "inbox",
    extractedData: { inbox: { kind: "situation", reason: "test", gateVersion: 5 } },
  }).returning();
  return row;
}

beforeAll(async () => {
  const uniq = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const [a, b] = await db.insert(projects).values([
    { code: `INBOX-${uniq}-A`.slice(0, 50), name: `Inbox filing ${uniq}`, clientName: "Inbox Client" },
    { code: `INBOX-${uniq}-B`.slice(0, 50), name: `Inbox other ${uniq}`, clientName: "Other Client" },
  ]).returning();
  projectId = a.id;
  otherProjectId = b.id;
  const [contractor] = await db.insert(contractors).values({ name: `Inbox filing contractor ${uniq}` }).returning();
  contractorId = contractor.id;
  const [quotation, foreign] = await db.insert(devis).values([
    { projectId, contractorId, devisCode: `INBOX-${uniq}`, descriptionFr: "Lot maçonnerie", amountHt: "1000.00", amountTtc: "1200.00", invoicingMode: "mode_b", acompteRequired: false },
    { projectId: otherProjectId, contractorId, devisCode: `INBOX-O-${uniq}`, descriptionFr: "Autre", amountHt: "100.00", amountTtc: "120.00", invoicingMode: "mode_b", acompteRequired: false },
  ]).returning();
  devisId = quotation.id;
  devisIdForUpload = quotation.id;
  otherDevisId = foreign.id;
  await db.insert(devisLineItems).values([
    { devisId, lineNumber: 1, description: "Gros œuvre", totalHt: "600.00" },
    { devisId, lineNumber: 2, description: "Charpente", totalHt: "400.00" },
  ]);
});

afterAll(async () => {
  const devisIds = [devisId, otherDevisId].filter(Boolean);
  if (devisIds.length) {
    await db.execute(sql`DELETE FROM situation_lines WHERE situation_id IN (SELECT id FROM situations WHERE devis_id IN (${sql.join(devisIds, sql`, `)}))`);
    await db.delete(situations).where(inArray(situations.devisId, devisIds));
    await db.delete(devisLineItems).where(inArray(devisLineItems.devisId, devisIds));
    await db.delete(devis).where(inArray(devis.id, devisIds));
  }
  await db.delete(projectIntakeDocuments).where(inArray(projectIntakeDocuments.projectId, [projectId, otherProjectId]));
  if (contractorId) await db.delete(contractors).where(eq(contractors.id, contractorId));
  await db.delete(projects).where(inArray(projects.id, [projectId, otherProjectId]));
});

describe("document inbox filing", () => {
  it("files a situation from the inbox as a draft on the chosen devis, and refuses a second filing", async () => {
    const row = await inboxRow("situation-1.pdf");
    expect((await listInboxItems(projectId)).map((i) => i.id)).toContain(row.id);

    const result = await fileInboxItemUnderDevis({ id: row.id, devisId, as: "situation", actor: "test" });
    expect(result).toMatchObject({ filedAs: "situation", devisId, outcome: "created" });
    const situationId = result.filedAs === "situation" ? result.situationId : 0;
    const [created] = await db.select().from(situations).where(eq(situations.id, situationId));
    expect(created).toMatchObject({ devisId, status: "draft", sourceIntakeDocumentId: row.id });

    const [after] = await db.select().from(projectIntakeDocuments).where(eq(projectIntakeDocuments.id, row.id));
    expect(after).toMatchObject({ routingState: "routed", promotedKind: "situation", promotedId: situationId });
    expect((await listInboxItems(projectId)).map((i) => i.id)).not.toContain(row.id);

    await expect(fileInboxItemUnderDevis({ id: row.id, devisId, as: "situation", actor: "test" }))
      .rejects.toMatchObject({ status: 409 });
  });

  it("refuses a devis from another project and leaves the card in the inbox", async () => {
    const row = await inboxRow("situation-2.pdf");
    const error = await fileInboxItemUnderDevis({ id: row.id, devisId: otherDevisId, as: "situation", actor: "test" }).catch((e) => e);
    expect(error).toBeInstanceOf(InboxError);
    expect(error.status).toBe(409);
    const [after] = await db.select().from(projectIntakeDocuments).where(eq(projectIntakeDocuments.id, row.id));
    expect(after.routingState).toBe("inbox");
    expect(after.promotedId).toBeNull();
  });

  it("dismisses a card without deleting it", async () => {
    const row = await inboxRow("situation-3.pdf");
    await dismissInboxItem(row.id);
    const [after] = await db.select().from(projectIntakeDocuments).where(eq(projectIntakeDocuments.id, row.id));
    expect(after.routingState).toBe("dismissed");
    expect((await listInboxItems(projectId)).map((i) => i.id)).not.toContain(row.id);
    await expect(dismissInboxItem(row.id)).rejects.toMatchObject({ status: 409 });
  });

  it("enqueues reconciliation after creating a quotation from a Devis card", async () => {
    const row = await inboxRow("devis-1.pdf");
    const result = await createQuotationFromInboxItem({ id: row.id, actor: "test" });
    expect(result).toEqual({ filedAs: "devis", devisId });
    expect(enqueueReconciliation).toHaveBeenCalledWith(projectId);
  });

  it("files a persisted invoice that needs review instead of reporting failure", async () => {
    invoiceUploadResult = { success: false, status: 409, data: { message: "Opening-deposit financial review required", code: "acompte_invalid_transition", invoiceId: 777 } };
    const row = await inboxRow("facture-1.pdf");
    const result = await fileInboxItemUnderDevis({ id: row.id, devisId, as: "invoice", actor: "test" });
    expect(result).toMatchObject({ filedAs: "invoice", invoiceId: 777, needsReview: expect.any(String) });
    const [after] = await db.select().from(projectIntakeDocuments).where(eq(projectIntakeDocuments.id, row.id));
    expect(after).toMatchObject({ promotedKind: "invoice", promotedId: 777 });
  });

  it("keeps the card open when the invoice continuation is retryable", async () => {
    invoiceUploadResult = { success: false, status: 503, data: { message: "Pending.", code: "invoice_financial_continuation_pending", invoiceId: 778 } };
    const row = await inboxRow("facture-2.pdf");
    await expect(fileInboxItemUnderDevis({ id: row.id, devisId, as: "invoice", actor: "test" })).rejects.toMatchObject({ status: 503 });
    const [after] = await db.select().from(projectIntakeDocuments).where(eq(projectIntakeDocuments.id, row.id));
    expect(after).toMatchObject({ routingState: "inbox", promotedId: null });
  });

  it("sends an Honoraires card to the fee-invoice review queue", async () => {
    const row = await inboxRow("honoraires-1.pdf");
    const result = await sendInboxItemToFeeReview({ id: row.id, actor: "test" });
    expect(result).toEqual({ filedAs: "architect_fee_invoice", feeInvoiceId: 4242 });
    expect(captureArchitectFeeInvoice).toHaveBeenCalledWith(expect.objectContaining({ intakeDocumentId: row.id, storageKey: row.storageKey }));
    expect((await listInboxItems(projectId)).map((i) => i.id)).not.toContain(row.id);
  });

  it("makes an expired filing claim (server restart mid-filing) actionable again", async () => {
    const row = await inboxRow("stale.pdf");
    await db.update(projectIntakeDocuments).set({ routingState: "filing", updatedAt: new Date(Date.now() - 60 * 60 * 1000) })
      .where(eq(projectIntakeDocuments.id, row.id));
    const listed = (await listInboxItems(projectId)).find((i) => i.id === row.id);
    expect(listed?.filing).toBe(false);
    await dismissInboxItem(row.id);
    const fresh = await inboxRow("live-claim.pdf");
    await db.update(projectIntakeDocuments).set({ routingState: "filing", updatedAt: new Date() })
      .where(eq(projectIntakeDocuments.id, fresh.id));
    expect((await listInboxItems(projectId)).find((i) => i.id === fresh.id)?.filing).toBe(true);
    await expect(dismissInboxItem(fresh.id)).rejects.toMatchObject({ status: 409 });
  });
});
