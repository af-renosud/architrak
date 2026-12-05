/**
 * Invoice draft → pending confirmation. Shared by POST /api/invoices/:id/confirm
 * and the claim workspace's "Claim checked" so both apply exactly the same
 * locks, revalidation, advisory reconciliation and deposit application.
 * Behaviour is unchanged from the original route handler.
 */
import { eq } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { invoiceAcompteApplications, invoices as invoicesTable, type Invoice } from "@shared/schema";
import { invoiceRequestConflict } from "../../shared/invoice-request-guard";
import { roundCurrency, deriveTvaAmount } from "../../shared/financial-utils";
import { validateExtraction, type ValidationWarning } from "./extraction-validator";
import type { ParsedDocument } from "../gmail/document-parser";
import { reconcileAdvisories } from "./advisory-reconciler";
import { applyInvoiceAcompteDeduction, invoiceAcompteProtectedSnapshot } from "./invoice-acompte-application.service";
import { hasLiveCertificateSource, isInvoiceCertificateSourceDatabaseRefusal } from "./invoice-certificate-source-guard.service";

export interface InvoiceConfirmCorrections {
  amountHt?: number;
  amountTtc?: number;
  invoiceNumber?: string;
  dateIssued?: string;
  manualReviewConfirmed?: true;
}

// An application is an immutable accounting snapshot of both the invoice
// gross totals and its source/devis relationship. The generic invoice
// endpoints must not let those live values diverge after that snapshot exists.
const applicationProtectedInvoiceFields = new Set([
  "amountHt",
  "tvaAmount",
  "amountTtc",
  "devisId",
  "projectId",
  "contractorId",
  "sourceIntakeDocumentId",
  "pdfPath",
  "aiExtractedData",
]);

export function changesApplicationProtectedInvoiceField(data: Record<string, unknown>): boolean {
  return Object.keys(data).some((key) => applicationProtectedInvoiceFields.has(key));
}

export const IMMUTABLE_APPLICATION_BODY = {
  code: "invoice_acompte_application_immutable",
  message:
    "This invoice has an applied opening-deposit snapshot. Its totals and source relationship can no longer be changed or deleted.",
} as const;

export const IMMUTABLE_CERTIFICATE_SOURCE_BODY = {
  code: "invoice_certificate_source_immutable",
  message:
    "This invoice is evidence for an active payment certificate. Its totals and source relationship can no longer be changed or deleted.",
} as const;

export type InvoiceConfirmResult =
  | { ok: true; status: 200; invoice: Invoice }
  | { ok: false; status: number; body: Record<string, unknown> & { message: string } };

function fail(status: number, body: Record<string, unknown> & { message: string }): InvoiceConfirmResult {
  return { ok: false, status, body };
}

export async function confirmInvoiceDraft(
  invoiceId: number,
  input: InvoiceConfirmCorrections,
  userId: number,
): Promise<InvoiceConfirmResult> {
  try {
    const corrections: Omit<InvoiceConfirmCorrections, "manualReviewConfirmed"> & { manualReviewConfirmed?: true } = { ...input };
    const manualReviewConfirmed = corrections.manualReviewConfirmed === true;
    delete corrections.manualReviewConfirmed;
    const preparation = await db.transaction(async (tx) => {
      // The application service takes this same row lock before creating its
      // snapshot. This serialises corrections against application creation:
      // either the correction lands first and is snapshotted, or the
      // application lands first and the correction is refused.
      const [invoice] = await tx
        .select()
        .from(invoicesTable)
        .where(eq(invoicesTable.id, invoiceId))
        .for("update");
      if (!invoice) return { outcome: "not_found" as const };
      if (invoice.status !== "draft") return { outcome: "not_draft" as const };
      if (invoice.manualIntakeReviewRequired && !manualReviewConfirmed) {
        return { outcome: "manual_review_required" as const };
      }

      if (changesApplicationProtectedInvoiceField(corrections)) {
        const [application] = await tx
          .select({ id: invoiceAcompteApplications.id })
          .from(invoiceAcompteApplications)
          .where(eq(invoiceAcompteApplications.invoiceId, invoice.id))
          .limit(1);
        if (application) return { outcome: "immutable" as const };
        if (await hasLiveCertificateSource(tx, invoice.id)) {
          return { outcome: "certificate_source_immutable" as const };
        }
      }

      const updates: Record<string, unknown> = {};
      const finalHt = corrections.amountHt != null
        ? roundCurrency(corrections.amountHt)
        : roundCurrency(Number(invoice.amountHt));
      const finalTtc = corrections.amountTtc != null
        ? roundCurrency(corrections.amountTtc)
        : roundCurrency(Number(invoice.amountTtc));
      if (
        invoice.manualIntakeReviewRequired
        && (finalHt <= 0 || finalTtc <= 0 || finalTtc < finalHt)
      ) {
        return { outcome: "manual_review_incomplete" as const };
      }

      if (corrections.amountHt != null) updates.amountHt = String(finalHt);
      if (corrections.amountTtc != null) updates.amountTtc = String(finalTtc);
      if (corrections.amountHt != null || corrections.amountTtc != null) {
        updates.tvaAmount = String(deriveTvaAmount(finalHt, finalTtc));
      }
      if (corrections.invoiceNumber != null) updates.invoiceNumber = corrections.invoiceNumber;
      if (corrections.dateIssued != null) updates.dateIssued = corrections.dateIssued;

      // Revalidate the stored document on every confirm, including an empty
      // corrections body. AI output remains evidence; final invoice values
      // are authoritative.
      const aiData = (invoice.aiExtractedData as Record<string, unknown> | null) ?? {};
      const { invoiceRequestAmounts } = await import("./invoice-request-amounts");
      const sourceEvidence = { documentType: "invoice", ...aiData } as ParsedDocument;
      invoiceRequestAmounts(sourceEvidence);
      const requestConflict = invoiceRequestConflict({
        aiExtractedData: sourceEvidence, amountHt: finalHt, amountTtc: finalTtc,
      });
      if (requestConflict) return { outcome: "request_conflict" as const, message: requestConflict };
      if (sourceEvidence.openingDepositSourceTotals && !aiData.openingDepositSourceTotals) {
        updates.aiExtractedData = sourceEvidence;
      }
      const canonicalParsed = {
        ...sourceEvidence,
        amountHt: finalHt,
        amountTtc: finalTtc,
        tvaAmount: deriveTvaAmount(finalHt, finalTtc),
        invoiceNumber: corrections.invoiceNumber ?? invoice.invoiceNumber,
        date: corrections.dateIssued ?? invoice.dateIssued ?? undefined,
      } as ParsedDocument;
      const revalidation = validateExtraction(canonicalParsed);
      const warnings: ValidationWarning[] = revalidation.warnings;
      updates.validationWarnings = warnings;
      updates.aiConfidence = revalidation.confidenceScore;

      const [revalidated] = await tx
        .update(invoicesTable)
        .set(updates as Partial<typeof invoicesTable.$inferInsert>)
        .where(eq(invoicesTable.id, invoice.id))
        .returning();
      return { outcome: "prepared" as const, invoice: revalidated, warnings };
    });

    if (preparation.outcome === "request_conflict") {
      return fail(409, { code: "invoice_request_conflict", message: preparation.message });
    }
    if (preparation.outcome === "not_found") return fail(404, { message: "Invoice not found" });
    if (preparation.outcome === "not_draft") return fail(400, { message: "Only draft invoices can be confirmed" });
    if (preparation.outcome === "manual_review_required") {
      return fail(409, {
        code: "manual_intake_review_required",
        message: "Explicitly confirm that you reviewed this manually submitted PDF before continuing.",
      });
    }
    if (preparation.outcome === "manual_review_incomplete") {
      return fail(422, {
        code: "manual_intake_review_incomplete",
        message: "Enter and verify positive HT and TTC amounts before confirming this manually submitted invoice.",
      });
    }
    if (preparation.outcome === "immutable") return fail(409, { ...IMMUTABLE_APPLICATION_BODY });
    if (preparation.outcome === "certificate_source_immutable") return fail(409, { ...IMMUTABLE_CERTIFICATE_SOURCE_BODY });

    const { invoice: revalidated, warnings: nextWarnings } = preparation;
    try {
      await reconcileAdvisories({ invoiceId }, nextWarnings);
    } catch (advErr) {
      const message = advErr instanceof Error ? advErr.message : String(advErr);
      console.error("[Invoice Confirm] Advisory reconciliation failed:", message);
      return fail(503, {
        code: "invoice_advisory_reconciliation_failed",
        message: "Invoice validation was saved, but its review advisories could not be reconciled. The invoice remains a draft; retry confirmation.",
        reviewRequired: true,
        invoice: revalidated,
      });
    }

    const blockingWarnings = nextWarnings.filter((warning) => warning.severity === "error");
    if (blockingWarnings.length > 0) {
      return fail(422, {
        code: "invoice_validation_failed",
        message: "Invoice validation found blocking errors. Review or correct them before confirming.",
        reviewRequired: true,
        warnings: blockingWarnings,
        invoice: revalidated,
      });
    }

    const preparedProtectedSnapshot = invoiceAcompteProtectedSnapshot(revalidated);
    const acompteApplication = await applyInvoiceAcompteDeduction(revalidated.id, preparedProtectedSnapshot);
    if (acompteApplication.outcome === "needs_review") {
      return fail(409, {
        code: acompteApplication.code,
        message: acompteApplication.message,
        reviewRequired: true,
        invoice: revalidated,
      });
    }

    // Advisory reconciliation and acompte application happen outside the
    // preparation transaction. Re-lock and compare the exact protected facts
    // before draft→pending so a concurrent edit cannot confirm stale input.
    const pendingTransition = await db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(invoicesTable)
        .where(eq(invoicesTable.id, revalidated.id))
        .for("update");
      if (!current) return { outcome: "not_found" as const };
      if (current.status !== "draft") return { outcome: "changed" as const };
      if (invoiceRequestConflict(current)) return { outcome: "changed" as const };
      if (
        JSON.stringify(invoiceAcompteProtectedSnapshot(current))
        !== JSON.stringify(preparedProtectedSnapshot)
      ) {
        return { outcome: "changed" as const };
      }
      const [invoice] = await tx
        .update(invoicesTable)
        .set({
          status: "pending",
          ...(current.manualIntakeReviewRequired
            ? {
                manualIntakeReviewRequired: false,
                manualIntakeReviewedAt: new Date(),
                manualIntakeReviewedByUserId: userId,
              }
            : {}),
        })
        .where(eq(invoicesTable.id, current.id))
        .returning();
      return { outcome: "updated" as const, invoice };
    });
    if (pendingTransition.outcome !== "updated") {
      return fail(409, {
        code: "invoice_confirmation_input_changed",
        message: "The invoice changed while confirmation was in progress. Review it and confirm again.",
        reviewRequired: true,
      });
    }
    const updated = pendingTransition.invoice;
    await storage.revokeDevisCheckTokenIfFullyInvoiced(updated.devisId);
    return { ok: true, status: 200, invoice: updated };
  } catch (err: unknown) {
    if (isInvoiceCertificateSourceDatabaseRefusal(err)) return fail(409, { ...IMMUTABLE_CERTIFICATE_SOURCE_BODY });
    const message = err instanceof Error ? err.message : String(err);
    return fail(500, { message: `Confirm failed: ${message}` });
  }
}
