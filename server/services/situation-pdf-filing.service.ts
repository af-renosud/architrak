import type { Devis } from "@shared/schema";
import { storage } from "../storage";
import { uploadDocument } from "../storage/object-storage";
import { PdfPasswordProtectedError } from "../gmail/document-parser";
import { createDraftSituationFromParsed, SituationReviewError } from "./situation-review.service";

/**
 * One shared filing step for a contractor's situation PDF on a devis the
 * architect chose — used by the in-devis upload and by the document inbox.
 * Parses the PDF (AI) now, then either attaches it to the same-numbered
 * situation that has no PDF yet, or creates a DRAFT situation for the normal
 * line-by-line review. Never approves or pays anything.
 */
export type SituationFilingResult =
  | { ok: true; status: 200 | 201; outcome: "attached" | "created"; situationId: number; situationNumber: number; extractedNumber: number | null }
  | { ok: false; status: number; message: string };

export async function fileSituationPdf(args: {
  devis: Devis;
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  uploadedBy: string;
  /** Already-stored PDF (inbox): reuse it instead of uploading a copy. */
  storageKey?: string;
  sourceIntakeDocumentId?: number | null;
}): Promise<SituationFilingResult> {
  const { devis, buffer, fileName } = args;
  if (devis.status === "void" || devis.signOffStage === "void") {
    return { ok: false, status: 409, message: "This devis is void; situations cannot be added to it." };
  }

  const { parseDocument } = await import("../gmail/document-parser");
  let parsed: Awaited<ReturnType<typeof parseDocument>>;
  try {
    parsed = await parseDocument(buffer, fileName);
  } catch (err) {
    if (err instanceof PdfPasswordProtectedError) return { ok: false, status: 422, message: err.message };
    return { ok: false, status: 502, message: "The document could not be read. Try again in a moment." };
  }

  const hasPercentages = (parsed.lineItems ?? []).some((line) => line.percentComplete != null);
  if (!hasPercentages) {
    return {
      ok: false,
      status: 422,
      message: `This PDF was read as "${parsed.documentType ?? "unknown"}" with no per-line completion percentages, so it cannot be reviewed as a situation. File it as an invoice instead.`,
    };
  }

  // Safety net only: the operator chose the devis, but an obviously
  // different company (SIREN mismatch) is refused rather than recorded.
  const contractor = await storage.getContractor(devis.contractorId);
  const siren = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "").slice(0, 9);
  const docSiren = siren(parsed.siret);
  const devisSiren = siren(contractor?.siret);
  if (docSiren.length === 9 && devisSiren.length === 9 && docSiren !== devisSiren) {
    return {
      ok: false,
      status: 409,
      message: `This situation is from ${parsed.contractorName ?? "another company"} (SIRET ${parsed.siret}), not ${contractor?.name ?? "this devis's contractor"}. File it on that contractor's devis.`,
    };
  }

  const existing = await storage.getSituationsByDevis(devis.id);
  const number = typeof parsed.situationNumber === "number" && Number.isInteger(parsed.situationNumber) && parsed.situationNumber > 0
    ? parsed.situationNumber : null;
  const sameNumber = number == null ? undefined : existing.find((s) => s.situationNumber === number);
  if (sameNumber?.sourceStorageKey) {
    return { ok: false, status: 409, message: `Situation n°${number} on this devis already has a PDF attached.` };
  }
  if (!sameNumber && devis.invoicingMode !== "mode_b") {
    return { ok: false, status: 422, message: "This devis has no line items to review a situation against." };
  }
  if (!sameNumber && existing.some((s) => s.status === "draft")) {
    return { ok: false, status: 409, message: "A draft situation already exists on this devis. Confirm or delete it before adding another." };
  }

  const storageKey = args.storageKey ?? await uploadDocument(devis.projectId, fileName, buffer, args.mimeType);
  try {
    if (sameNumber) {
      const attached = await storage.attachSituationSourcePdf(sameNumber.id, {
        sourceStorageKey: storageKey,
        sourceFileName: fileName,
        sourceUploadedBy: args.uploadedBy,
        sourceIntakeDocumentId: args.sourceIntakeDocumentId ?? null,
        confirmed: false,
      });
      if (!attached) return { ok: false, status: 409, message: `Situation n°${number} already has a PDF attached.` };
      return { ok: true, status: 200, outcome: "attached", situationId: sameNumber.id, situationNumber: sameNumber.situationNumber, extractedNumber: number };
    }
    const { situation } = await createDraftSituationFromParsed({
      devis, parsed, fileName, storageKey, uploadedBy: args.uploadedBy,
      sourceIntakeDocumentId: args.sourceIntakeDocumentId ?? null,
    });
    return { ok: true, status: 201, outcome: "created", situationId: situation.id, situationNumber: situation.situationNumber, extractedNumber: number };
  } catch (err) {
    if (err instanceof SituationReviewError) return { ok: false, status: err.status, message: err.message };
    throw err;
  }
}
