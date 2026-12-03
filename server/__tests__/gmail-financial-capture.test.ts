import { beforeEach, describe, expect, it, vi } from "vitest";
import type { gmail_v1 } from "googleapis";
const fixture = vi.hoisted(() => ({
  text: "FACTURE 123\nTotal HT 1000\nTotal TTC 1200",
  attachmentTexts: {} as Record<string, string>,
  ocrFailure: false, lookupFailure: false,
  saved: [] as any[],
}));
vi.mock("../storage", () => ({
  storage: {
    getAppSetting: vi.fn(async () => null),
    getEmailDocumentByMessageId: vi.fn(async () => undefined),
    getEmailDocumentByFingerprint: vi.fn(async () => undefined),
    getProjects: vi.fn(async () => {
      if (fixture.lookupFailure) throw new Error("Database temporarily unavailable");
      return [{ id: 1, name: "Villa Martin", clientName: "Jean Martin" }];
    }),
    createEmailDocument: vi.fn(async (doc: any) => { fixture.saved.push(doc); return { ...doc, id: 1 }; }),
  },
}));
vi.mock("../services/intake/inbox.service", () => ({
  createInboxItemFromEmailDocument: vi.fn(async () => undefined),
  ensureInboxItemForEmailDocument: vi.fn(async () => true),
}));
vi.mock("../storage/object-storage", () => ({
  uploadDocument: vi.fn(async () => "email/retained.pdf"),
  isObjectStorageConfigured: vi.fn(() => true),
}));
vi.mock("../gmail/financial-pdf-triage", async importOriginal => {
  const original = await importOriginal<typeof import("../gmail/financial-pdf-triage")>();
  return { ...original, triageFinancialPdf: (buffer: Buffer, email: string, projects: any[], cached: unknown) =>
    original.triageFinancialPdf(buffer, email, projects, cached, async () => {
      if (fixture.ocrFailure) throw new Error("[503] OCR temporarily unavailable");
      return { text: fixture.attachmentTexts[buffer.toString()] ?? fixture.text, method: "ocr" };
    }) };
});
import { processMessage, GMAIL_PDF_QUERY } from "../gmail/monitor";
import { triageFinancialPdf } from "../gmail/financial-pdf-triage";
import { uploadDocument } from "../storage/object-storage";
import { createInboxItemFromEmailDocument, ensureInboxItemForEmailDocument } from "../services/intake/inbox.service";
import { storage } from "../storage";

function gmail(htmlOnly = false, sent = false, multiple = false): gmail_v1.Gmail {
  const textPart = { mimeType: htmlOnly ? "text/html" : "text/plain", body: {
    data: Buffer.from(htmlOnly ? "<p>Pour Jean Martin</p>" : "Pour Jean Martin").toString("base64url"),
  } };
  return { users: { messages: {
    get: vi.fn(async () => ({ data: {
      labelIds: sent ? ["SENT"] : ["INBOX"],
      internalDate: String(new Date("2026-11-01").getTime()), threadId: "thread",
      payload: { mimeType: "multipart/mixed", headers: [
        { name: "From", value: sent ? "compta@renosud.com" : "new-contractor@example.fr" }, { name: "Subject", value: "Document joint" },
      ], parts: [
        { mimeType: "multipart/alternative", parts: [textPart] },
        { mimeType: "application/pdf", filename: "Jean Martin devis.pdf", body: { attachmentId: "attachment" } },
        ...(multiple ? [{ mimeType: "application/pdf", filename: "Villa Martin facture.pdf", body: { attachmentId: "other" } }] : []),
      ] },
    } })),
    attachments: { get: vi.fn(async ({ id }: { id: string }) => ({ data: { data: Buffer.from(`%PDF-1.7 ${id}`).toString("base64url") } })) },
  } } } as unknown as gmail_v1.Gmail;
}
beforeEach(() => {
  vi.clearAllMocks();
  fixture.saved.length = 0; fixture.ocrFailure = false; fixture.lookupFailure = false;
  fixture.attachmentTexts = {};
  fixture.text = "FACTURE 123\nTotal HT 1000\nTotal TTC 1200";
});
describe("real multipart capture boundary (inbox v5)", () => {
  it("qualifies each attachment separately and drops the non-qualifying one silently", async () => {
    fixture.attachmentTexts["%PDF-1.7 attachment"] = "DEVIS 123\nJean Martin\nTTC 120";
    fixture.attachmentTexts["%PDF-1.7 other"] = "FACTURE 456\nTotal TTC 300";
    await processMessage(gmail(false, false, true), "mixed", false, 1);
    expect(fixture.saved.map(doc => doc.extractionStatus)).toEqual(["completed"]);
    expect(fixture.saved[0]).toMatchObject({ projectId: 1, documentType: "quotation", storageKey: "email/retained.pdf" });
    expect(uploadDocument).toHaveBeenCalledTimes(1);
    expect(createInboxItemFromEmailDocument).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), "devis", expect.any(String));
  });
  it("keeps Sent fee-invoice coverage and applies the same content gate", async () => {
    expect(GMAIL_PDF_QUERY).not.toContain("-in:sent");
    fixture.text = "FACTURE D'HONORAIRES\nClient : Jean Martin\nTotal HT 1000\nTTC 1200";
    await processMessage(gmail(false, true), "sent-fee", false, 1);
    expect(fixture.saved[0].extractionStatus).toBe("completed");
    expect(fixture.saved[0].extractedData.financialTriage.decision.projectId).toBe(1);
    expect(createInboxItemFromEmailDocument).toHaveBeenCalledWith(expect.anything(), "honoraires", expect.any(String));
    fixture.text = "CERTIFICAT DE PAIEMENT\nJean Martin\nFACTURE 123\nTotal TTC 1200";
    await processMessage(gmail(false, true), "sent-echo", false, 1);
    expect(fixture.saved).toHaveLength(1);
  });
  it.each([false, true])("ignores a PDF whose identity is only in the email body (HTML=%s)", async htmlOnly => {
    await processMessage(gmail(htmlOnly), "message", false, 1);
    expect(fixture.saved).toHaveLength(0);
    expect(uploadDocument).not.toHaveBeenCalled();
  });
  it.each(["ocr", "projects"])("throws so the message retries after a temporary %s outage", async dependency => {
    fixture.ocrFailure = dependency === "ocr"; fixture.lookupFailure = dependency === "projects";
    await expect(processMessage(gmail(), "message", false, 1)).rejects.toThrow(/will retry/);
    expect(fixture.saved).toHaveLength(0);
    expect(uploadDocument).not.toHaveBeenCalled();
  });
  it("drops unreadable PDFs without storing anything", async () => {
    fixture.text = "";
    await processMessage(gmail(), "message", false, 1);
    expect(fixture.saved).toHaveLength(0);
  });
  it("repairs a missing inbox card when a retried message finds its email row already stored", async () => {
    const stored = { id: 9, extractionStatus: "completed", projectId: 1 };
    vi.mocked(storage.getEmailDocumentByMessageId).mockResolvedValueOnce(stored as never);
    await processMessage(gmail(), "retried", false, 1);
    expect(ensureInboxItemForEmailDocument).toHaveBeenCalledWith(stored);
    expect(uploadDocument).not.toHaveBeenCalled();
  });
});
