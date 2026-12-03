import { createHash } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  contractors,
  devis as devisTable,
  emailDocuments,
  projectIntakeDocuments,
  projects,
  type EmailDocument,
  type ProjectIntakeDocument,
} from "@shared/schema";
import {
  EMAIL_FINANCIAL_GATE_VERSION,
  inboxKindOf,
  normalizeFinancialText,
  type InboxKind,
} from "@shared/email-financial-gate";
import { storage } from "../../storage";
import { getDocumentBuffer, uploadDocument } from "../../storage/object-storage";
import { assertPdfMagic } from "../../middleware/upload";
import { processInvoiceUpload } from "../invoice-upload.service";
import { processDevisUpload } from "../devis-upload.service";
import { fileSituationPdf } from "../situation-pdf-filing.service";
import { enqueueReconciliation } from "../reconciliation/reconciliation-queue.service";

/**
 * The document inbox (backstop). Admitted Gmail PDFs and manual uploads sit
 * here as plain cards until the architect files them under a devis he
 * chooses, creates a quotation, or dismisses them. Nothing is analysed or
 * linked automatically; AI parsing happens only inside the filing step.
 */
export const INBOX_ROUTING_STATE = "inbox";
/** Open states: the inbox state plus legacy pre-inbox states never filed. */
const OPEN_STATES = ["inbox", "unrouted", "pending", "failed", "parked"];
const FILING_STATE = "filing";
const STALE_FILING_MS = 15 * 60 * 1000;

export class InboxError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "InboxError";
  }
}

interface InboxMeta { kind?: unknown; reason?: unknown; gateVersion?: unknown }
interface TriageEvidence { financialTriage?: { text?: unknown; decision?: { kind?: unknown; reason?: unknown } } }

function inboxMeta(row: ProjectIntakeDocument): InboxMeta {
  const data = row.extractedData as { inbox?: InboxMeta; documentType?: unknown } | null;
  return data?.inbox ?? {};
}

export function kindOfIntakeRow(row: ProjectIntakeDocument, email?: EmailDocument | null): InboxKind | null {
  const meta = inboxMeta(row);
  const fromMeta = inboxKindOf(meta.kind);
  if (fromMeta) return fromMeta;
  const legacy = inboxKindOf((row.extractedData as { documentType?: unknown } | null)?.documentType);
  if (legacy) return legacy;
  const triage = (email?.extractedData as TriageEvidence | null)?.financialTriage;
  return inboxKindOf(triage?.decision?.kind);
}

export async function createInboxItemFromEmailDocument(
  email: EmailDocument,
  kind: InboxKind,
  reason: string,
): Promise<void> {
  if (email.projectId == null || !email.storageKey) return;
  await db.insert(projectIntakeDocuments).values({
    projectId: email.projectId,
    fileName: email.attachmentFileName ?? "document.pdf",
    storageKey: email.storageKey,
    mimeType: "application/pdf",
    source: "gmail",
    contentFingerprint: email.contentFingerprint ?? null,
    analysisState: "not_analyzed",
    routingState: INBOX_ROUTING_STATE,
    sourceEmailDocumentId: email.id,
    extractedData: { inbox: { kind, reason, gateVersion: EMAIL_FINANCIAL_GATE_VERSION } },
  }).onConflictDoNothing();
}

/**
 * Retry-safe admission: an admitted email document whose inbox card is
 * missing (e.g. the process stopped between the two writes) gets its card.
 * Idempotent via the unique source_email_document_id index; a dismissed or
 * deleted card is never recreated (the email carries the tombstone).
 */
export async function ensureInboxItemForEmailDocument(email: EmailDocument): Promise<boolean> {
  if (email.intakeDeletedAt || email.projectId == null || !email.storageKey) return false;
  if (email.extractionStatus !== "completed" || email.devisId != null || email.invoiceId != null) return false;
  const decision = (email.extractedData as TriageEvidence | null)?.financialTriage?.decision;
  const kind = inboxKindOf(decision?.kind);
  const gateVersion = (email.extractedData as { financialTriage?: { version?: unknown } } | null)?.financialTriage?.version;
  if (!kind || gateVersion !== EMAIL_FINANCIAL_GATE_VERSION) return false;
  if (await storage.getProjectIntakeDocumentByEmailDocumentId(email.id)) return false;
  await createInboxItemFromEmailDocument(email, kind, typeof decision?.reason === "string" ? decision.reason : "Admitted from email");
  return true;
}

export async function createManualInboxItem(args: {
  projectId: number;
  kind: InboxKind;
  file: { buffer: Buffer; originalname: string; mimetype: string; size?: number };
  uploadedBy: string;
  notes?: string | null;
}): Promise<ProjectIntakeDocument> {
  const project = await storage.getProject(args.projectId);
  if (!project) throw new InboxError("Project not found", 404);
  if (project.archivedAt) throw new InboxError("Archived projects are read-only.", 409);
  try {
    assertPdfMagic(args.file.buffer);
  } catch {
    throw new InboxError("This file is not a valid PDF.", 415);
  }
  const storageKey = await uploadDocument(args.projectId, args.file.originalname, args.file.buffer, args.file.mimetype);
  const [row] = await db.insert(projectIntakeDocuments).values({
    projectId: args.projectId,
    fileName: args.file.originalname,
    storageKey,
    mimeType: args.file.mimetype || "application/pdf",
    fileSize: args.file.size ?? null,
    source: "manual",
    contentFingerprint: createHash("sha256").update(args.file.buffer).digest("hex"),
    analysisState: "not_analyzed",
    routingState: INBOX_ROUTING_STATE,
    uploadedBy: args.uploadedBy,
    notes: args.notes ?? null,
    extractedData: { inbox: { kind: args.kind, reason: "Uploaded manually", gateVersion: EMAIL_FINANCIAL_GATE_VERSION } },
  }).returning();
  return row;
}

export interface InboxItem {
  id: number;
  projectId: number;
  projectName: string;
  fileName: string;
  source: string;
  kind: InboxKind | null;
  filing: boolean;
  sender: string | null;
  subject: string | null;
  receivedAt: string;
  alreadyFiled: { kind: string; id: number } | null;
  suggestion: { contractorId: number; contractorName: string; devisIds: number[] } | null;
}

const openCondition = () => and(
  isNull(projectIntakeDocuments.promotedId),
  or(
    inArray(projectIntakeDocuments.routingState, OPEN_STATES),
    eq(projectIntakeDocuments.routingState, FILING_STATE),
  ),
);

export async function listInboxItems(projectId?: number): Promise<InboxItem[]> {
  const rows = await db.select({ doc: projectIntakeDocuments, projectName: projects.name, email: emailDocuments })
    .from(projectIntakeDocuments)
    .innerJoin(projects, eq(projects.id, projectIntakeDocuments.projectId))
    .leftJoin(emailDocuments, eq(emailDocuments.id, projectIntakeDocuments.sourceEmailDocumentId))
    .where(and(
      openCondition(),
      isNull(projects.archivedAt),
      projectId != null ? eq(projectIntakeDocuments.projectId, projectId) : undefined,
    ))
    .orderBy(desc(projectIntakeDocuments.createdAt));
  if (rows.length === 0) return [];

  const fingerprints = rows.map(r => r.doc.contentFingerprint).filter((f): f is string => !!f);
  const filed = fingerprints.length
    ? await db.select({
      fingerprint: projectIntakeDocuments.contentFingerprint,
      kind: projectIntakeDocuments.promotedKind,
      id: projectIntakeDocuments.promotedId,
    }).from(projectIntakeDocuments).where(and(
      inArray(projectIntakeDocuments.contentFingerprint, fingerprints),
      isNotNull(projectIntakeDocuments.promotedId),
    ))
    : [];

  const projectIds = Array.from(new Set(rows.map(r => r.doc.projectId)));
  const candidates = await db.select({
    devisId: devisTable.id,
    projectId: devisTable.projectId,
    devisCode: devisTable.devisCode,
    contractorId: contractors.id,
    contractorName: contractors.name,
  }).from(devisTable)
    .innerJoin(contractors, eq(contractors.id, devisTable.contractorId))
    .where(and(inArray(devisTable.projectId, projectIds), ne(devisTable.status, "void")));

  return rows.map(({ doc, projectName, email }) => {
    const triageText = (email?.extractedData as TriageEvidence | null)?.financialTriage?.text;
    const text = typeof triageText === "string" ? normalizeFinancialText(triageText) : "";
    const match = filed.find(f => f.fingerprint === doc.contentFingerprint && f.id != null);
    return {
      id: doc.id,
      projectId: doc.projectId,
      projectName,
      fileName: doc.fileName,
      source: doc.source,
      kind: kindOfIntakeRow(doc, email),
      filing: isLiveClaim(doc),
      sender: email?.emailFrom ?? (doc.source === "manual" ? doc.uploadedBy ?? "Manual upload" : null),
      subject: email?.emailSubject ?? null,
      receivedAt: (email?.emailReceivedAt ?? doc.createdAt).toISOString(),
      alreadyFiled: match && match.id != null ? { kind: match.kind ?? "record", id: match.id } : null,
      suggestion: text ? suggestContractor(text, candidates.filter(c => c.projectId === doc.projectId)) : null,
    };
  });
}

/** A filing claim older than the lease (e.g. a restart mid-filing) is not busy. */
function isLiveClaim(doc: ProjectIntakeDocument): boolean {
  return doc.routingState === FILING_STATE && doc.updatedAt.getTime() > Date.now() - STALE_FILING_MS;
}

/** Suggest the one contractor of the project named in the PDF text. */
function suggestContractor(
  normalizedText: string,
  candidates: Array<{ devisId: number; devisCode: string; contractorId: number; contractorName: string }>,
): InboxItem["suggestion"] {
  const padded = ` ${normalizedText} `;
  const named = (value: string) => {
    const n = normalizeFinancialText(value);
    return n.length >= 3 && padded.includes(` ${n} `);
  };
  const byCode = candidates.filter(c => named(c.devisCode));
  const contractorIds = new Set((byCode.length ? byCode : candidates.filter(c => named(c.contractorName))).map(c => c.contractorId));
  if (contractorIds.size !== 1) return null;
  const contractorId = Array.from(contractorIds)[0];
  const theirs = candidates.filter(c => c.contractorId === contractorId);
  const devisIds = (byCode.length ? byCode : theirs).map(c => c.devisId);
  return { contractorId, contractorName: theirs[0].contractorName, devisIds };
}

/** Atomically claim an open inbox row for filing; stale claims are reclaimable. */
async function claim(id: number): Promise<ProjectIntakeDocument> {
  const [row] = await db.update(projectIntakeDocuments)
    .set({ routingState: FILING_STATE, updatedAt: new Date() })
    .where(and(
      eq(projectIntakeDocuments.id, id),
      isNull(projectIntakeDocuments.promotedId),
      or(
        inArray(projectIntakeDocuments.routingState, OPEN_STATES),
        and(
          eq(projectIntakeDocuments.routingState, FILING_STATE),
          lt(projectIntakeDocuments.updatedAt, new Date(Date.now() - STALE_FILING_MS)),
        ),
      ),
    ))
    .returning();
  if (row) return row;
  const existing = await storage.getProjectIntakeDocument(id);
  if (!existing) throw new InboxError("Document not found", 404);
  if (existing.promotedId != null) {
    throw new InboxError(`This document was already filed (${existing.promotedKind ?? "record"} #${existing.promotedId}).`, 409);
  }
  if (existing.routingState === FILING_STATE) throw new InboxError("This document is being filed right now.", 409);
  throw new InboxError("This document is no longer in the inbox.", 409);
}

async function release(id: number): Promise<void> {
  await db.update(projectIntakeDocuments)
    .set({ routingState: INBOX_ROUTING_STATE, updatedAt: new Date() })
    .where(and(eq(projectIntakeDocuments.id, id), eq(projectIntakeDocuments.routingState, FILING_STATE), isNull(projectIntakeDocuments.promotedId)));
}

async function markFiled(id: number, kind: "invoice" | "situation" | "devis" | "architect_fee_invoice", recordId: number, note: string): Promise<void> {
  await db.update(projectIntakeDocuments).set({
    routingState: "routed",
    analysisState: "analyzed",
    promotedKind: kind,
    promotedId: recordId,
    updatedAt: new Date(),
    notes: sql`CASE WHEN ${projectIntakeDocuments.notes} IS NULL THEN ${note} ELSE ${projectIntakeDocuments.notes} || E'\\n' || ${note} END`,
  }).where(and(eq(projectIntakeDocuments.id, id), eq(projectIntakeDocuments.routingState, FILING_STATE)));
}

export type FilingOutcome =
  | { filedAs: "invoice"; invoiceId: number; devisId: number; needsReview?: string }
  | { filedAs: "situation"; situationId: number; situationNumber: number; devisId: number; outcome: "attached" | "created" }
  | { filedAs: "devis"; devisId: number }
  | { filedAs: "architect_fee_invoice"; feeInvoiceId: number };

async function withClaim<T>(id: number, run: (row: ProjectIntakeDocument) => Promise<T>): Promise<T> {
  const row = await claim(id);
  try {
    return await run(row);
  } catch (err) {
    await release(id).catch((releaseErr) => console.error(`[Inbox] could not release claim on ${id}:`, releaseErr));
    throw err;
  }
}

/** File a Facture or Situation under the devis the architect chose. */
export async function fileInboxItemUnderDevis(args: {
  id: number;
  devisId: number;
  as: "invoice" | "situation";
  actor: string;
}): Promise<FilingOutcome> {
  return withClaim(args.id, async (row) => {
    const project = await storage.getProject(row.projectId);
    if (!project || project.archivedAt) throw new InboxError("Archived projects are read-only.", 409);
    const devis = await storage.getDevis(args.devisId);
    if (!devis) throw new InboxError("Devis not found", 404);
    if (devis.projectId !== row.projectId) throw new InboxError("That devis belongs to a different project than this document.", 409);
    const buffer = await getDocumentBuffer(row.storageKey);
    if (args.as === "situation") {
      const result = await fileSituationPdf({
        devis, buffer, fileName: row.fileName, mimeType: row.mimeType ?? "application/pdf",
        uploadedBy: `inbox:${args.actor}`, storageKey: row.storageKey, sourceIntakeDocumentId: row.id,
      });
      if (!result.ok) throw new InboxError(result.message, result.status);
      await markFiled(row.id, "situation", result.situationId, `Filed as situation n°${result.situationNumber} on devis ${devis.devisCode} by ${args.actor}.`);
      return { filedAs: "situation", situationId: result.situationId, situationNumber: result.situationNumber, devisId: devis.id, outcome: result.outcome };
    }
    const result = await processInvoiceUpload(devis.id, {
      buffer, originalname: row.fileName, mimetype: row.mimeType ?? "application/pdf",
    }, undefined, { sourceIntakeDocumentId: row.id });
    const data = result.data as { invoice?: { id?: unknown }; invoiceId?: unknown; code?: unknown; message?: unknown };
    const message = typeof data.message === "string" ? data.message : "The invoice could not be filed.";
    if (!result.success) {
      // processInvoiceUpload reports a persisted invoice whose follow-up
      // needs the architect (409 + top-level invoiceId) — durable: the card
      // is filed and the review happens on the devis. A 503 continuation is
      // retryable: re-filing replays idempotently by source id.
      const persistedId = typeof data.invoiceId === "number" ? data.invoiceId : null;
      if (persistedId != null && result.status === 409 && data.code !== "invoice_source_identity_mismatch") {
        await markFiled(row.id, "invoice", persistedId, `Filed as invoice on devis ${devis.devisCode} by ${args.actor}; needs review: ${message}`);
        return { filedAs: "invoice", invoiceId: persistedId, devisId: devis.id, needsReview: message };
      }
      if (result.status === 503) throw new InboxError(`${message} Try filing again in a moment.`, 503);
      throw new InboxError(message, result.status >= 400 ? result.status : 422);
    }
    const invoiceId = typeof data.invoice?.id === "number" ? data.invoice.id : null;
    if (invoiceId == null) throw new InboxError("The invoice could not be filed.", 500);
    await markFiled(row.id, "invoice", invoiceId, `Filed as invoice on devis ${devis.devisCode} by ${args.actor}.`);
    return { filedAs: "invoice", invoiceId, devisId: devis.id };
  });
}

/** Create a draft quotation (normal devis review) from an inbox Devis card. */
export async function createQuotationFromInboxItem(args: { id: number; actor: string }): Promise<FilingOutcome> {
  return withClaim(args.id, async (row) => {
    const project = await storage.getProject(row.projectId);
    if (!project || project.archivedAt) throw new InboxError("Archived projects are read-only.", 409);
    const buffer = await getDocumentBuffer(row.storageKey);
    const result = await processDevisUpload(row.projectId, {
      buffer, originalname: row.fileName, mimetype: row.mimeType ?? "application/pdf",
    });
    const data = result.data as { devis?: { id?: unknown }; message?: unknown };
    const devisId = typeof data.devis?.id === "number" ? data.devis.id : null;
    if (!result.success || devisId == null) {
      throw new InboxError(typeof data.message === "string" ? data.message : "The quotation could not be created.", result.status >= 400 ? result.status : 422);
    }
    await markFiled(row.id, "devis", devisId, `Created quotation #${devisId} by ${args.actor}.`);
    // Same as the in-project upload: a new quotation lands provisional and
    // needs its first reconciliation pass to become active.
    void enqueueReconciliation(row.projectId);
    return { filedAs: "devis", devisId };
  });
}

/**
 * Honoraires: read the PDF and hand it to the existing detected fee-invoice
 * review queue (Honoraires → detected invoices), where the architect binds
 * or dismisses it. Nothing is confirmed, invoiced or paid here.
 */
export async function sendInboxItemToFeeReview(args: { id: number; actor: string }): Promise<FilingOutcome> {
  return withClaim(args.id, async (row) => {
    const project = await storage.getProject(row.projectId);
    if (!project || project.archivedAt) throw new InboxError("Archived projects are read-only.", 409);
    const buffer = await getDocumentBuffer(row.storageKey);
    const { parseDocument } = await import("../../gmail/document-parser");
    let parsed: Awaited<ReturnType<typeof parseDocument>>;
    try {
      parsed = await parseDocument(buffer, row.fileName);
    } catch {
      throw new InboxError("The document could not be read. Try again in a moment.", 502);
    }
    const { captureArchitectFeeInvoice } = await import("../architect-fee-invoice.service");
    const capture = await captureArchitectFeeInvoice({
      parsed,
      gateReason: `Sent from the document inbox by ${args.actor}`,
      intakeDocumentId: row.id,
      fileName: row.fileName,
      storageKey: row.storageKey,
      matchHaystack: `${row.fileName} ${project.name} ${project.clientName}`,
    });
    await markFiled(row.id, "architect_fee_invoice", capture.id, `Sent to fee review (detected invoice #${capture.id}) by ${args.actor}.`);
    return { filedAs: "architect_fee_invoice", feeInvoiceId: capture.id };
  });
}

/** Visibility-only: the row and its PDF are retained; the email never returns. */
export async function dismissInboxItem(id: number): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx.update(projectIntakeDocuments)
      .set({ routingState: "dismissed", updatedAt: new Date() })
      .where(and(
        eq(projectIntakeDocuments.id, id),
        isNull(projectIntakeDocuments.promotedId),
        or(
          inArray(projectIntakeDocuments.routingState, OPEN_STATES),
          and(
            eq(projectIntakeDocuments.routingState, FILING_STATE),
            lt(projectIntakeDocuments.updatedAt, new Date(Date.now() - STALE_FILING_MS)),
          ),
        ),
      ))
      .returning();
    if (!row) {
      const existing = await storage.getProjectIntakeDocument(id);
      if (!existing) throw new InboxError("Document not found", 404);
      throw new InboxError("Only documents still in the inbox can be dismissed.", 409);
    }
    if (row.sourceEmailDocumentId) {
      await tx.update(emailDocuments).set({ intakeDeletedAt: new Date() })
        .where(eq(emailDocuments.id, row.sourceEmailDocumentId));
    }
  });
}

export async function countInboxItems(): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` })
    .from(projectIntakeDocuments)
    .innerJoin(projects, eq(projects.id, projectIntakeDocuments.projectId))
    .where(and(openCondition(), isNull(projects.archivedAt)));
  return row?.n ?? 0;
}
