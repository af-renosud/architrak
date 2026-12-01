import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { contractors, devis, documentNotes, projects, users } from "@shared/schema";
import {
  addDocumentNote,
  documentNoteCounts,
  listDocumentNotes,
  withdrawDocumentNote,
} from "../services/document-notes.service";

let projectId: number;
let contractorId: number;
let devisId: number;
let authorId: number;
let colleagueId: number;

beforeAll(async () => {
  const unique = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const created = await db.insert(users).values([
    { googleId: `notes-a-${unique}`, email: `notes-a-${unique}@local.test`, firstName: "Ana", lastName: "Author" },
    { googleId: `notes-b-${unique}`, email: `notes-b-${unique}@local.test` },
  ]).returning();
  [authorId, colleagueId] = created.map((row) => row.id);
  const [project] = await db.insert(projects).values({
    code: `DN-${unique}`.slice(0, 50), name: `Document notes ${unique}`, clientName: "Test",
  }).returning();
  projectId = project.id;
  const [contractor] = await db.insert(contractors).values({ name: `Notes contractor ${unique}` }).returning();
  contractorId = contractor.id;
  const [row] = await db.insert(devis).values({
    projectId, contractorId, devisCode: `DN-${unique}`, descriptionFr: "Notes devis",
    amountHt: "1000.00", amountTtc: "1200.00", status: "draft",
  }).returning();
  devisId = row.id;
});

afterAll(async () => {
  await db.delete(documentNotes).where(eq(documentNotes.projectId, projectId));
  await db.delete(devis).where(eq(devis.projectId, projectId));
  await db.delete(projects).where(eq(projects.id, projectId));
  await db.delete(contractors).where(eq(contractors.id, contractorId));
  await db.delete(users).where(inArray(users.id, [authorId, colleagueId]));
});

describe("document notes", () => {
  it("keeps a signed, dated running thread and lets only the author withdraw a note", async () => {
    const subject = { kind: "devis" as const, id: devisId };
    await addDocumentNote(subject, authorId, "  Awaiting the full budget review with the client.  ");
    await addDocumentNote(subject, colleagueId, "Client confirmed the review is next Tuesday.");

    const thread = await listDocumentNotes(subject, authorId);
    expect(thread.map((note) => note.body)).toEqual([
      "Awaiting the full budget review with the client.",
      "Client confirmed the review is next Tuesday.",
    ]);
    expect(thread[0].authorName).toBe("Ana Author");
    expect(thread[1].authorName).toMatch(/^notes-b-.*@local\.test$/);
    expect(thread.map((note) => note.canDelete)).toEqual([true, false]);
    expect((await documentNoteCounts(projectId)).devis[devisId]).toBe(2);

    await expect(withdrawDocumentNote(thread[0].id, colleagueId)).rejects.toMatchObject({ status: 403 });
    await withdrawDocumentNote(thread[0].id, authorId);
    const after = await listDocumentNotes(subject, authorId);
    expect(after).toHaveLength(2);
    expect(after[0]).toMatchObject({ body: null, canDelete: false });
    expect(after[0].deletedAt).not.toBeNull();
    expect((await documentNoteCounts(projectId)).devis[devisId]).toBe(1);
  });

  it("refuses empty notes and unknown documents", async () => {
    await expect(addDocumentNote({ kind: "devis", id: devisId }, authorId, "   ")).rejects.toMatchObject({ status: 400 });
    await expect(addDocumentNote({ kind: "invoice", id: 2_000_000_000 }, authorId, "Hello")).rejects.toMatchObject({ status: 404 });
  });

  it("is removed with its quotation", async () => {
    const [temp] = await db.insert(devis).values({
      projectId, contractorId, devisCode: `DN-TEMP-${Date.now()}`, descriptionFr: "Temp",
      amountHt: "1.00", amountTtc: "1.20", status: "draft",
    }).returning();
    await addDocumentNote({ kind: "devis", id: temp.id }, authorId, "Temporary");
    await db.delete(devis).where(eq(devis.id, temp.id));
    const rows = await db.select().from(documentNotes).where(eq(documentNotes.devisId, temp.id));
    expect(rows).toHaveLength(0);
  });
});
