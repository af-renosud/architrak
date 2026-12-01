import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { devis, documentNotes, invoices, users } from "@shared/schema";

export type NoteSubject = { kind: "devis"; id: number } | { kind: "invoice"; id: number };

export interface DocumentNoteView {
  id: number;
  body: string | null;
  authorUserId: number;
  authorName: string;
  createdAt: string;
  deletedAt: string | null;
  canDelete: boolean;
}

export class DocumentNoteError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function authorName(row: { firstName: string | null; lastName: string | null; email: string }): string {
  const name = [row.firstName, row.lastName].filter((part) => part && part.trim()).join(" ").trim();
  return name || row.email;
}

async function subjectProjectId(subject: NoteSubject): Promise<number> {
  if (subject.kind === "devis") {
    const [row] = await db.select({ projectId: devis.projectId }).from(devis).where(eq(devis.id, subject.id));
    if (!row) throw new DocumentNoteError(404, "Quotation not found");
    return row.projectId;
  }
  const [row] = await db.select({ projectId: invoices.projectId }).from(invoices).where(eq(invoices.id, subject.id));
  if (!row) throw new DocumentNoteError(404, "Invoice not found");
  return row.projectId;
}

function subjectFilter(subject: NoteSubject) {
  return subject.kind === "devis" ? eq(documentNotes.devisId, subject.id) : eq(documentNotes.invoiceId, subject.id);
}

export async function listDocumentNotes(subject: NoteSubject, viewerUserId: number): Promise<DocumentNoteView[]> {
  await subjectProjectId(subject);
  const rows = await db
    .select({
      id: documentNotes.id,
      body: documentNotes.body,
      authorUserId: documentNotes.authorUserId,
      createdAt: documentNotes.createdAt,
      deletedAt: documentNotes.deletedAt,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
    })
    .from(documentNotes)
    .innerJoin(users, eq(users.id, documentNotes.authorUserId))
    .where(subjectFilter(subject))
    .orderBy(asc(documentNotes.createdAt), asc(documentNotes.id));
  return rows.map((row) => ({
    id: row.id,
    // A withdrawn note keeps its place in the thread but not its text.
    body: row.deletedAt ? null : row.body,
    authorUserId: row.authorUserId,
    authorName: authorName(row),
    createdAt: row.createdAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    canDelete: !row.deletedAt && row.authorUserId === viewerUserId,
  }));
}

export async function addDocumentNote(subject: NoteSubject, authorUserId: number, body: string): Promise<void> {
  const text = body.trim();
  if (!text) throw new DocumentNoteError(400, "Write a note first.");
  if (text.length > 5000) throw new DocumentNoteError(400, "Notes are limited to 5,000 characters.");
  const projectId = await subjectProjectId(subject);
  await db.insert(documentNotes).values({
    projectId,
    devisId: subject.kind === "devis" ? subject.id : null,
    invoiceId: subject.kind === "invoice" ? subject.id : null,
    body: text,
    authorUserId,
  });
}

/** Authors may withdraw their own note; the row stays so the thread is honest. */
export async function withdrawDocumentNote(noteId: number, userId: number): Promise<void> {
  const [row] = await db.select().from(documentNotes).where(eq(documentNotes.id, noteId));
  if (!row) throw new DocumentNoteError(404, "Note not found");
  if (row.authorUserId !== userId) throw new DocumentNoteError(403, "Only the author can remove this note.");
  if (row.deletedAt) return;
  await db
    .update(documentNotes)
    .set({ deletedAt: new Date() })
    .where(and(eq(documentNotes.id, noteId), eq(documentNotes.authorUserId, userId), isNull(documentNotes.deletedAt)));
}

/** Live note counts per quotation and invoice for one project (one query per list render). */
export async function documentNoteCounts(projectId: number): Promise<{ devis: Record<number, number>; invoices: Record<number, number> }> {
  const rows = await db
    .select({
      devisId: documentNotes.devisId,
      invoiceId: documentNotes.invoiceId,
      count: sql<number>`count(*)::int`,
    })
    .from(documentNotes)
    .where(and(eq(documentNotes.projectId, projectId), isNull(documentNotes.deletedAt)))
    .groupBy(documentNotes.devisId, documentNotes.invoiceId);
  const result = { devis: {} as Record<number, number>, invoices: {} as Record<number, number> };
  for (const row of rows) {
    if (row.devisId != null) result.devis[row.devisId] = row.count;
    if (row.invoiceId != null) result.invoices[row.invoiceId] = row.count;
  }
  return result;
}
