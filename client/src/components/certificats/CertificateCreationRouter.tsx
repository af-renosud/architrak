import { useState } from "react";
import { Link } from "wouter";
import { FileCheck2, FileWarning, PenLine } from "lucide-react";
import type { Contractor, Devis, Invoice } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { unappliedExtractedDeposit } from "@shared/deposit-terms";

/**
 * "New certificate" on the Certificats page. Deposits and invoices are
 * certified in their claim workspace, so this dialog links there. Manual
 * entry is a secondary, reasoned exception, only offered when no approved
 * invoice is waiting to be certified (the server enforces the same rule).
 */

export const MANUAL_EXCEPTION_REASON_MIN = 10;

export interface CertificateCreationOptions {
  /**
   * Deposit with no live deposit certificate yet: either pending (no invoice
   * needed) or already invoiced, in which case the approved facture d'acompte
   * supplies the figures.
   */
  deposit: { label: string; invoiceNumber: string | null } | null;
  /**
   * The quotation PDF announces a deposit that was never set up on the
   * quotation, so the deposit step cannot be offered yet.
   */
  depositNotSetUp: { label: string; wording: string | null } | null;
  /** Approved, unpaid, uncertified invoices on this quotation. */
  eligibleInvoices: Invoice[];
  /** Invoices on this quotation still waiting for review (draft or pending). */
  awaitingReview: Invoice[];
  isSupplier: boolean;
  /** Manual exception allowed: not a supplier and no eligible invoice. */
  manualAllowed: boolean;
}

/**
 * The deposit is shown as both its percentage and its resolved HT amount so
 * it can never be mistaken for the value of the whole quotation.
 */
export function depositLabel(
  devis: Pick<Devis, "acomptePercent" | "acompteAmountHt" | "amountHt">,
): string {
  const percent = devis.acomptePercent ? Number(devis.acomptePercent) : null;
  const amountHt =
    devis.acompteAmountHt != null
      ? Number(devis.acompteAmountHt)
      : percent != null && devis.amountHt
        ? Math.round(Number(devis.amountHt) * percent) / 100
        : null;
  const parts: string[] = [];
  if (percent != null) parts.push(`${percent.toLocaleString("fr-FR")}%`);
  if (amountHt != null && Number.isFinite(amountHt)) {
    parts.push(
      `${amountHt.toLocaleString("fr-FR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })} € HT`,
    );
  }
  return parts.length ? `Deposit ${parts.join(" · ")}` : "Deposit";
}

export function resolveCertificateCreationOptions(input: {
  devis: Devis;
  contractor: Pick<Contractor, "archidocPartnerType">;
  invoices: Invoice[];
  linkedInvoiceIds: ReadonlySet<number>;
  certificats: Array<{ acompteDevisId?: number | null; status: string }>;
}): CertificateCreationOptions {
  const { devis, contractor, invoices, linkedInvoiceIds, certificats } = input;
  const onThisQuotation = invoices.filter(
    (invoice) =>
      invoice.devisId === devis.id &&
      invoice.contractorId === devis.contractorId &&
      invoice.id !== devis.acompteInvoiceId,
  );
  const eligibleInvoices = onThisQuotation.filter(
    (invoice) =>
      invoice.status === "approved" &&
      invoice.datePaid == null &&
      !linkedInvoiceIds.has(invoice.id),
  );
  const depositInvoice =
    devis.acompteInvoiceId != null
      ? invoices.find((invoice) => invoice.id === devis.acompteInvoiceId) ?? null
      : null;
  const awaitingReview = [
    ...onThisQuotation,
    ...(depositInvoice && devis.acompteState === "invoiced" ? [depositInvoice] : []),
  ].filter((invoice) => invoice.status === "draft" || invoice.status === "pending");
  const isSupplier = contractor.archidocPartnerType === "supplier";
  const hasLiveDepositCert = certificats.some(
    (cert) => cert.acompteDevisId === devis.id && cert.status !== "superseded",
  );
  const depositOpen =
    devis.signOffStage === "client_signed_off" &&
    devis.status !== "void" &&
    !hasLiveDepositCert;
  const deposit =
    depositOpen && devis.acompteState === "pending"
      ? { label: depositLabel(devis), invoiceNumber: null }
      : depositOpen &&
          devis.acompteState === "invoiced" &&
          depositInvoice != null &&
          depositInvoice.status === "approved" &&
          !linkedInvoiceIds.has(depositInvoice.id)
        ? {
            label: `Deposit invoice ${depositInvoice.invoiceNumber} · ${Number(depositInvoice.amountHt).toLocaleString("fr-FR", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })} € HT`,
            invoiceNumber: depositInvoice.invoiceNumber,
          }
        : null;
  const unapplied = unappliedExtractedDeposit(devis);
  const depositNotSetUp = unapplied && !hasLiveDepositCert
    ? {
        label: depositLabel({
          acomptePercent: unapplied.percent != null ? String(unapplied.percent) : null,
          acompteAmountHt: unapplied.amountHt != null ? String(unapplied.amountHt) : null,
          amountHt: devis.amountHt,
        }),
        wording: unapplied.wording,
      }
    : null;
  return {
    deposit,
    depositNotSetUp,
    eligibleInvoices,
    awaitingReview,
    isSupplier,
    manualAllowed: !isSupplier && eligibleInvoices.length === 0,
  };
}

export function CertificateCreationRouter({
  open,
  onOpenChange,
  devis,
  contractorName,
  options,
  onManualException,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  devis: Devis;
  contractorName: string;
  options: CertificateCreationOptions;
  onManualException: (reason: string) => void;
}) {
  const [askingReason, setAskingReason] = useState(false);
  const [reason, setReason] = useState("");
  const quotation = devis.devisCode || devis.devisNumber || `Devis #${devis.id}`;
  const { deposit, depositNotSetUp, eligibleInvoices, awaitingReview, manualAllowed, isSupplier } = options;
  const trimmed = reason.trim();
  const reasonValid = trimmed.length >= MANUAL_EXCEPTION_REASON_MIN;
  const close = (next: boolean) => {
    if (!next) {
      setAskingReason(false);
      setReason("");
    }
    onOpenChange(next);
  };
  // Deposit and invoice certificates are checked, certified and sent in the
  // claim workspace; this dialog only points there. Manual entry stays here.
  const claims = [
    ...(deposit ? [{ key: `deposit:${devis.id}`, label: deposit.label }] : []),
    ...[...eligibleInvoices, ...awaitingReview].map((invoice) => ({
      key: `invoice:${invoice.id}`,
      label: `Facture ${invoice.invoiceNumber}${invoice.status === "approved" ? "" : " · to check"}`,
    })),
  ];

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-lg" data-testid="dialog-certificate-router">
        <DialogHeader>
          <DialogTitle className="text-[16px] font-black uppercase tracking-tight">
            New certificate
          </DialogTitle>
          <DialogDescription>
            {quotation} · {contractorName}. Deposits and invoices are certified from their
            claim: check it, check the certificate, then issue and send.
          </DialogDescription>
        </DialogHeader>

        {!askingReason ? (
          <div className="space-y-3">
            {claims.length > 0 && (
              <div className="space-y-2 rounded-lg border border-[#0B2545]/20 bg-[#0B2545]/5 px-3 py-3" data-testid="router-claims">
                <p className="text-[12px] font-semibold">Open the claim to certify</p>
                {claims.map((claim) => (
                  <Link
                    key={claim.key}
                    href={`/claims/${claim.key}`}
                    onClick={() => close(false)}
                    className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2 text-[12px] hover:bg-accent"
                    data-testid={`link-router-claim-${claim.key}`}
                  >
                    <span className="truncate">{claim.label}</span>
                    <FileCheck2 size={12} className="shrink-0" />
                  </Link>
                ))}
              </div>
            )}

            {depositNotSetUp && (
              <div
                className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 dark:bg-amber-950/30"
                data-testid="router-deposit-not-set-up"
              >
                <FileWarning size={14} className="mt-0.5 shrink-0 text-amber-700" />
                <div className="min-w-0 text-[11px] text-amber-900 dark:text-amber-200">
                  <p className="font-semibold">
                    The quotation PDF asks for a deposit ({depositNotSetUp.label.replace(/^Deposit ?/, "") || "amount not read"}), but it is not set up on this quotation.
                  </p>
                  {depositNotSetUp.wording && (
                    <p className="mt-0.5 italic">“{depositNotSetUp.wording}”</p>
                  )}
                  <p className="mt-0.5">
                    To certify the deposit first, edit the quotation and tick “Acompte requis”.
                  </p>
                </div>
              </div>
            )}

            {claims.length === 0 && (
              <div
                className="flex items-start gap-2 rounded-lg border border-dashed px-3 py-3"
                data-testid="router-no-invoice"
              >
                <FileWarning size={14} className="mt-0.5 shrink-0 text-muted-foreground" />
                <p className="text-[11px] text-muted-foreground">
                  {isSupplier
                    ? "No supplier invoice yet. A supplier direct payment can only be certified from an invoice."
                    : "No deposit or invoice to certify yet on this quotation. Contractor invoices arrive by email or upload and appear in To certify once received."}
                </p>
              </div>
            )}

            {manualAllowed && (
              <div className="border-t pt-3">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-auto px-2 py-1 text-[11px] text-muted-foreground underline-offset-2 hover:underline"
                  onClick={() => setAskingReason(true)}
                  data-testid="button-router-manual-exception"
                >
                  <PenLine size={12} />
                  Certify without an invoice (exception)
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3" data-testid="router-manual-reason">
            <p className="text-[12px]">
              Certifying without an invoice means typing the figures by hand. Explain why no
              invoice is available. The reason is kept with the certificate.
            </p>
            <label htmlFor="input-manual-exception-reason" className="block text-xs font-semibold">
              Reason (required)
            </label>
            <Textarea
              id="input-manual-exception-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g. Contractor's invoice delayed; situation agreed on site on 12/11."
              className="resize-none"
              maxLength={1000}
              data-testid="input-manual-exception-reason"
            />
            {!reasonValid && trimmed.length > 0 && (
              <p className="text-[11px] text-destructive">
                Write at least {MANUAL_EXCEPTION_REASON_MIN} characters.
              </p>
            )}
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setAskingReason(false)}>
                Back
              </Button>
              <Button
                disabled={!reasonValid}
                onClick={() => {
                  onManualException(trimmed);
                  setAskingReason(false);
                  setReason("");
                }}
                data-testid="button-router-manual-continue"
              >
                Continue to manual entry
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
