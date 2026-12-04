import { describe, it, expect, vi, beforeEach } from "vitest";
import { inflateRawSync } from "node:zlib";

/**
 * Task #451 — bulk export must honour the issuance seal.
 *
 * - Sealed certificats (pinned pdfStorageKey, whatever their status) export
 *   their PINNED bytes via object storage — never a re-render from current
 *   data.
 * - Only unsealed "ready" drafts fall back to an ephemeral preview render.
 */

vi.mock("../../storage", async () => {
  const { createStorageMock } = await import("../../routes/__tests__/helpers/mock-storage");
  return {
    storage: createStorageMock([
      "getProject",
      "getDevisByProject",
      "getInvoicesByProject",
      "getCertificatsByProject",
      "getLotsByProject",
      "getContractors",
    ]),
  };
});
vi.mock("../../storage/object-storage", () => ({
  getDocumentBuffer: vi.fn(),
}));
vi.mock("../../communications/certificat-generator", () => ({
  generateCertificatPdf: vi.fn(),
}));

import { generateProjectFolder } from "../bulk-export.service";
import { storage } from "../../storage";
import { getDocumentBuffer } from "../../storage/object-storage";
import { generateCertificatPdf } from "../../communications/certificat-generator";

const getProject = storage.getProject as unknown as ReturnType<typeof vi.fn>;
const getDevisByProject = storage.getDevisByProject as unknown as ReturnType<typeof vi.fn>;
const getInvoicesByProject = storage.getInvoicesByProject as unknown as ReturnType<typeof vi.fn>;
const getCertificatsByProject = storage.getCertificatsByProject as unknown as ReturnType<typeof vi.fn>;
const getLotsByProject = storage.getLotsByProject as unknown as ReturnType<typeof vi.fn>;
const getContractors = storage.getContractors as unknown as ReturnType<typeof vi.fn>;
const getBuffer = getDocumentBuffer as unknown as ReturnType<typeof vi.fn>;
const generate = generateCertificatPdf as unknown as ReturnType<typeof vi.fn>;

const baseCert = {
  id: 1,
  projectId: 1,
  contractorId: 2,
  certificateRef: "C1",
  dateIssued: "2026-08-01",
  status: "sent",
  pdfStorageKey: "projects/1/CERT-C1.pdf" as string | null,
};

// Read the ZIP directory and inflate its entries independently of Archiver.
function readZipEntries(zip: Buffer): Map<string, Buffer> {
  const end = zip.length - 22; // These exports have no ZIP comment.
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  const count = zip.readUInt16LE(end + 10);
  let cursor = zip.readUInt32LE(end + 16);
  const entries = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    expect(zip.readUInt32LE(cursor)).toBe(0x02014b50);
    const method = zip.readUInt16LE(cursor + 10);
    const compressedSize = zip.readUInt32LE(cursor + 20);
    const size = zip.readUInt32LE(cursor + 24);
    const nameLength = zip.readUInt16LE(cursor + 28);
    const extraLength = zip.readUInt16LE(cursor + 30);
    const commentLength = zip.readUInt16LE(cursor + 32);
    const local = zip.readUInt32LE(cursor + 42);
    const name = zip.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    expect(zip.readUInt32LE(local)).toBe(0x04034b50);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    expect([0, 8]).toContain(method);
    const compressed = zip.subarray(start, start + compressedSize);
    const bytes = method === 8 ? inflateRawSync(compressed) : compressed;
    expect(bytes.length).toBe(size);
    entries.set(name, bytes);
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

beforeEach(() => {
  vi.clearAllMocks();
  getProject.mockResolvedValue({ id: 1, code: "P1", name: "Proj" });
  getDevisByProject.mockResolvedValue([]);
  getInvoicesByProject.mockResolvedValue([]);
  getLotsByProject.mockResolvedValue([]);
  getContractors.mockResolvedValue([{ id: 2, name: "Contractor" }]);
  getBuffer.mockResolvedValue(Buffer.from("%PDF-pinned"));
  generate.mockResolvedValue({ pdfBuffer: Buffer.from("%PDF-render"), storageKey: null, fileName: "x.pdf", sourceInvoiceIds: [] });
});

describe("generateProjectFolder — certificat seal", () => {
  it("exports a sealed certificat from its pinned bytes without re-rendering", async () => {
    getCertificatsByProject.mockResolvedValue([baseCert]);
    const zip = await generateProjectFolder(1);
    expect(readZipEntries(zip)).toEqual(new Map([
      ["P1_Proj/03_Certificats/C1_Contractor_20260801.pdf", Buffer.from("%PDF-pinned")],
    ]));
    expect(getBuffer).toHaveBeenCalledWith("projects/1/CERT-C1.pdf");
    expect(generate).not.toHaveBeenCalled();
  });

  it("uses pinned bytes for sealed 'sent'/'paid' certificats too", async () => {
    getCertificatsByProject.mockResolvedValue([
      { ...baseCert, id: 2, certificateRef: "C2", status: "sent", pdfStorageKey: "k2.pdf" },
      { ...baseCert, id: 3, certificateRef: "C3", status: "paid", pdfStorageKey: "k3.pdf" },
    ]);
    await generateProjectFolder(1);
    expect(getBuffer).toHaveBeenCalledWith("k2.pdf");
    expect(getBuffer).toHaveBeenCalledWith("k3.pdf");
    expect(generate).not.toHaveBeenCalled();
  });

  it("falls back to an ephemeral preview render only for unsealed 'ready' drafts", async () => {
    getCertificatsByProject.mockResolvedValue([
      { ...baseCert, id: 4, certificateRef: "C4", status: "ready", pdfStorageKey: null },
      { ...baseCert, id: 5, certificateRef: "C5", status: "draft", pdfStorageKey: null },
    ]);
    await generateProjectFolder(1);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith(4, { mode: "preview" });
    expect(getBuffer).not.toHaveBeenCalled();
  });

  it("never regenerates UNSEALED sent/paid certificats (pre-seal historical rows are excluded, not re-rendered)", async () => {
    getCertificatsByProject.mockResolvedValue([
      { ...baseCert, id: 6, certificateRef: "C6", status: "sent", pdfStorageKey: null },
      { ...baseCert, id: 7, certificateRef: "C7", status: "paid", pdfStorageKey: null },
    ]);
    const zip = await generateProjectFolder(1);
    expect(readZipEntries(zip).size).toBe(0);
    // Re-rendering an issued-but-unpinned certificat from current data would
    // recreate exactly the audit drift the seal exists to prevent.
    expect(generate).not.toHaveBeenCalled();
    expect(getBuffer).not.toHaveBeenCalled();
  });

  it("preserves document paths and bytes in a mixed project export", async () => {
    getDevisByProject.mockResolvedValue([
      { id: 10, status: "signed", lotId: 3, devisCode: "D/10", pdfStorageKey: "devis.pdf" },
      { id: 11, status: "draft", pdfStorageKey: "draft.pdf" },
    ]);
    getInvoicesByProject.mockResolvedValue([
      { status: "approved", devisId: 10, contractorId: 2, invoiceNumber: "F10", pdfPath: "invoice.pdf" },
    ]);
    getLotsByProject.mockResolvedValue([{ id: 3, lotNumber: "2" }]);
    getCertificatsByProject.mockResolvedValue([baseCert]);
    getBuffer.mockImplementation(async (key: string) => Buffer.from(`%PDF-${key}`));

    const entries = readZipEntries(await generateProjectFolder(1));
    expect(entries).toEqual(new Map([
      ["P1_Proj/01_Devis/LOT_02_D_10.pdf", Buffer.from("%PDF-devis.pdf")],
      ["P1_Proj/02_Factures/LOT_02_F10_Contractor.pdf", Buffer.from("%PDF-invoice.pdf")],
      ["P1_Proj/03_Certificats/C1_Contractor_20260801.pdf", Buffer.from("%PDF-projects/1/CERT-C1.pdf")],
    ]));
    expect(getBuffer).not.toHaveBeenCalledWith("draft.pdf");
  });
});
