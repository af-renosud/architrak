import { useState, useRef, useEffect, useCallback } from "react";
import { BlockedAction, focusActionTarget, type ActionRequirement } from "@/components/ui/blocked-action";
import { PdfPopoutViewer } from "@/components/devis/PdfPopoutViewer";
import { InvoicePaymentDialog } from "@/components/certificats/InvoicePaymentDialog";
import { paymentStateReason, type PaymentWithEvidence } from "@/hooks/use-certificat-payment-context";
import "./invoice-pdf-popout.css";
import { BulkDocumentActions, BulkDocumentCheckbox } from "@/components/documents/BulkDocumentActions";
import { useBulkDocuments } from "@/hooks/use-bulk-documents";
import { canBulkDiscardInvoice } from "@/lib/bulk-document-eligibility";
import { LuxuryCard } from "@/components/ui/luxury-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { TechnicalLabel } from "@/components/ui/technical-label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ChevronDown, ChevronRight, FileText, Upload, FileUp, Loader2, Save, Calendar, Building2, Receipt, CheckCircle2, ShieldCheck, AlertTriangle, Trash2, Sparkles, ExternalLink, PieChart, FileStack, Award, BadgeCheck } from "lucide-react";
import { Link } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient, projectScopedKey } from "@/lib/queryClient";
import type { Invoice, Contractor, Devis } from "@shared/schema";
import { getInvoiceUploadErrorTitle } from "@shared/invoice-upload-errors";
import { invoiceRequestConflict } from "@shared/invoice-request-guard";
import { AdvisoriesList, AdvisoryBadge } from "@/components/advisories/AdvisoriesList";
import { TvaDerivedHint } from "@/components/ui/tva-derived-hint";
import { Amount } from "@/components/ui/amount";
import type { CertificatDeductionExplanation } from "@shared/certificat-preview";
import { formatCurrency as fmt } from "@/lib/utils";
import { InvoiceRequestConflictNotice } from "./InvoiceDepositContext";
import { InvoiceRequestResolutionDialog } from "./InvoiceRequestResolutionDialog";
import { InvoiceRequestResolutionHistory } from "./InvoiceRequestResolutionHistory";
import { LinkExistingCertificateDialog } from "./LinkExistingCertificateDialog";
import { openPendingTab, showPdfInTab } from "@/lib/pdf-blob-tab";
import { DocumentNotesButton, useDocumentNoteCounts } from "@/components/documents/DocumentNotes";

// Task #413 — fetch a generated PDF (slow: rendered on demand) and open it in
// a new tab, keeping a spinner on the button while it generates.
function usePdfDownload() {
  const { toast } = useToast();
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  const download = async (key: string, url: string, filename: string) => {
    setPendingKey(key);
    // Open the tab synchronously inside the click's user activation —
    // popup blockers reject window.open after an async wait.
    const tab = openPendingTab();
    try {
      const res = await fetch(url);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "PDF generation failed" }));
        throw new Error(err.message || "PDF generation failed");
      }
      showPdfInTab(await res.blob(), filename, tab);
    } catch (error) {
      if (tab && !tab.closed) tab.close();
      toast({
        title: "PDF generation failed",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setPendingKey(null);
    }
  };

  return { download, pendingKey };
}

// Task #496 — invoice→certificat links (live certs only) for the "Certifié" badge.
interface CertInvoiceLink {
  invoiceId: number;
  certificatId: number;
  certificateRef: string;
  certStatus: string;
}

interface CertificatPreview {
  issueDate: string;
  derivation: {
    mode: "situation" | "invoice";
    certificateTrack: "contractor_works" | "supplier_direct_payment";
    periodClaimHt: number;
    totalWorksHt: string;
    previousPayments: string;
    priorCertificateRef: string | null;
  };
  deductions: {
    retenueGarantie: string;
    cumulativeProrataDeduction: string;
    periodProrataDeduction: string;
    periodAcompteRecoupment: string;
    tvaRatePercent: string;
    tvaAutoliquidation: boolean;
    netToPayHt: string;
    tvaAmount: string;
    netToPayTtc: string;
  };
  nextRef: string;
  acompteRecovery?: CertificatDeductionExplanation["acompteRecovery"] | null;
  supplierReadiness: {
    supplierName: string;
    siret: string | null;
    contactName: string | null;
    contactEmail: string | null;
    assignmentStatus: string | null;
    assignmentValidFrom: string | null;
    assignmentValidUntil: string | null;
  } | null;
}

interface FacturesTabProps {
  projectId: string;
  contractors: Contractor[];
  isArchived?: boolean;
  onGoToIntake: () => void;
  initialExpandedInvoiceId?: number | null;
}

export function FacturesTab({ projectId, contractors, isArchived = false, onGoToIntake, initialExpandedInvoiceId = null }: FacturesTabProps) {
  const { toast } = useToast();
  const { download: downloadPdf, pendingKey: pdfPendingKey } = usePdfDownload();
  const { data: noteCounts } = useDocumentNoteCounts(projectId);
  const [expandedInvoice, setExpandedInvoice] = useState<number | null>(null);
  const [pdfInvoice, setPdfInvoice] = useState<Invoice | null>(null);
  const closeInvoicePdf = useCallback(() => setPdfInvoice(null), []);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [selectedDevisId, setSelectedDevisId] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: invoices, isLoading } = useQuery<Invoice[]>({
    queryKey: projectScopedKey(projectId, "invoices"),
  });

  const openedDeepLink = useRef<string | null>(null);
  useEffect(() => {
    if (initialExpandedInvoiceId == null) {
      openedDeepLink.current = null;
      return;
    }
    if (initialExpandedInvoiceId == null || !invoices?.some((invoice) => invoice.id === initialExpandedInvoiceId)) return;
    const key = `${projectId}:${initialExpandedInvoiceId}`;
    if (openedDeepLink.current === key) return;
    openedDeepLink.current = key;
    setExpandedInvoice(initialExpandedInvoiceId);
    const timer = window.setTimeout(() => {
      document.getElementById(`facture-${initialExpandedInvoiceId}`)?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [projectId, initialExpandedInvoiceId, invoices]);

  const { data: devisList } = useQuery<Devis[]>({
    queryKey: projectScopedKey(projectId, "devis"),
  });

  // Task #496 — which invoices are already certified (live certs only).
  const { data: certLinks, isError: certLinksError, refetch: refetchCertLinks } = useQuery<CertInvoiceLink[]>({
    queryKey: projectScopedKey(projectId, "certificat-invoice-links"),
  });
  const certLinkByInvoice = new Map((certLinks ?? []).map((l) => [l.invoiceId, l]));
  const [linkInvoiceId, setLinkInvoiceId] = useState<number | null>(null);
  const [paymentInvoice, setPaymentInvoice] = useState<{ invoice: Invoice; certificatId: number } | null>(null);
  const { data: projectPayments, error: projectPaymentsError } = useQuery<PaymentWithEvidence[]>({
    queryKey: projectScopedKey(projectId, "certificat-payments"),
  });
  const [resolutionInvoice, setResolutionInvoice] = useState<Invoice | null>(null);

  const certificateStatusRequirements: ActionRequirement[] = certLinks == null || certLinksError ? [{
    id: "certificate-status", kind: certLinksError ? "technical" : "waiting",
    message: certLinksError ? "Linked certificate status is unavailable." : "Checking linked certificate status.",
    onResolve: () => { void refetchCertLinks(); }, linkLabel: "Retry certificate status",
  }] : [];
  const revealInvoice = (invoiceId: number, testId: string) => {
    setExpandedInvoice(invoiceId);
    requestAnimationFrame(() => requestAnimationFrame(() => focusActionTarget(`[data-testid="${testId}"]`)));
  };
  const readOnlyRequirements: ActionRequirement[] = isArchived ? [{ id: "archived", kind: "readonly", message: "This project is archived. Restore the project before making changes." }] : [];
  const contractorMap = new Map(contractors.map(c => [c.id, c.name]));
  const devisMap = new Map((devisList ?? []).map(d => [d.id, d]));
  const canDiscard = (invoice: Invoice) => certLinks != null && devisList != null && canBulkDiscardInvoice(
    invoice, isArchived, certLinkByInvoice.has(invoice.id), (devisList ?? []).some((d) => d.acompteInvoiceId === invoice.id),
  );
  const bulk = useBulkDocuments({
    items: (invoices ?? []).map((invoice) => ({ id: invoice.id, name: `Facture ${invoice.invoiceNumber}`, eligible: canDiscard(invoice) })),
    scope: `invoices:${projectId}:${isArchived}`,
    execute: (id) => apiRequest("DELETE", `/api/invoices/${id}`),
    onSettled: async () => {
      await Promise.all(["invoices", "financial-summary", "accounting-status", "devis-readiness", "intake", "certificat-invoice-links"].map((list) =>
        queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, list) })));
      await queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] === "/api/devis" && query.queryKey[2] === "invoices" });
    },
  });

  const uploadMutation = useMutation({
    mutationFn: async ({ file, devisId }: { file: File; devisId: number }) => {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`/api/devis/${devisId}/invoices/upload`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Upload failed" }));
        const e = new Error(err.message || "Upload failed") as Error & { code?: string };
        e.code = err.code;
        throw e;
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "invoices") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      setUploadDialogOpen(false);
      setSelectedDevisId(null);
      const ext = data.extraction;
      const postPersistenceWarning = data.postPersistenceWarning as
        | { message?: string; reviewRequired?: boolean }
        | undefined;
      if (postPersistenceWarning?.reviewRequired) {
        toast({
          title: "Invoice created — review required",
          description: `${data.fileName} — ${postPersistenceWarning.message ?? "A required post-upload review is still pending."}`,
          variant: "destructive",
        });
      } else if (ext.confidence === "low") {
        toast({ title: "Invoice uploaded — review needed", description: `${data.fileName} — amounts could not be extracted automatically. Please check the invoice record.`, variant: "destructive" });
      } else {
        toast({ title: "Invoice uploaded successfully", description: `${data.fileName} — ${fmt(ext.amountHt)} HT / ${fmt(ext.amountTtc)} TTC detected` });
      }
    },
    onError: (error: Error & { code?: string }) => {
      const title = getInvoiceUploadErrorTitle(error.code);
      toast({ title, description: error.message, variant: "destructive" });
    },
  });

  const totalHt = (invoices ?? []).reduce((s, i) => s + parseFloat(i.amountHt), 0);
  const totalTtc = (invoices ?? []).reduce((s, i) => s + parseFloat(i.amountTtc), 0);
  const draftCount = (invoices ?? []).filter(i => i.status === "draft").length;
  const pendingCount = (invoices ?? []).filter(i => i.status === "pending").length;
  const paidCount = (invoices ?? []).filter(i => i.status === "paid").length;

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-16 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        <LuxuryCard data-testid="card-factures-count">
          <TechnicalLabel>Total Factures</TechnicalLabel>
          <p className="text-[20px] font-light text-foreground mt-1" data-testid="text-factures-count">{invoices?.length ?? 0}</p>
        </LuxuryCard>
        <LuxuryCard data-testid="card-factures-total">
          <TechnicalLabel>Total Amount</TechnicalLabel>
          <p className="text-[16px] font-semibold text-foreground mt-1"><Amount value={totalTtc} denomination="TTC" /></p>
          <p className="text-[10px] text-muted-foreground"><Amount value={totalHt} denomination="HT" /></p>
        </LuxuryCard>
        {draftCount > 0 && (
          <LuxuryCard data-testid="card-factures-draft">
            <TechnicalLabel>Draft (AI Review)</TechnicalLabel>
            <p className="text-[20px] font-light text-blue-600 mt-1" data-testid="text-factures-draft">{draftCount}</p>
          </LuxuryCard>
        )}
        <LuxuryCard data-testid="card-factures-pending">
          <TechnicalLabel>Pending</TechnicalLabel>
          <p className="text-[20px] font-light text-amber-600 mt-1">{pendingCount}</p>
        </LuxuryCard>
        <LuxuryCard data-testid="card-factures-paid">
          <TechnicalLabel>Paid</TechnicalLabel>
          <p className="text-[20px] font-light text-emerald-600 mt-1">{paidCount}</p>
        </LuxuryCard>
      </div>

      <div className="flex items-center justify-end gap-2 flex-wrap">
        <Button
          variant="outline"
          className="border-[#0B2545]/20 text-[#0B2545] hover:bg-[#0B2545]/5"
          onClick={() => downloadPdf("project-overview", `/api/projects/${projectId}/overview-pdf`, `situation-projet-${projectId}.pdf`)}
          disabled={pdfPendingKey !== null}
          data-testid="button-project-overview-pdf"
        >
          {pdfPendingKey === "project-overview" ? <Loader2 size={14} className="animate-spin" /> : <PieChart size={14} />}
          <span className="text-[9px] font-bold uppercase tracking-widest">
            {pdfPendingKey === "project-overview" ? "Generating..." : "Financial Overview PDF"}
          </span>
        </Button>
        <Button onClick={() => onGoToIntake()} disabled={isArchived} data-testid="button-upload-facture">
          <Upload size={14} />
          <span className="text-[9px] font-bold uppercase tracking-widest">Upload Invoice</span>
        </Button>
      </div>

      {(!!invoices?.length || bulk.result) && <BulkDocumentActions selection={bulk} action="Discard drafts" disabled={isArchived}
            eligibilityHint="Draft invoices only; paid, certified and linked deposit evidence is excluded."
            description="Permanently delete these draft invoice records. This cannot be undone. This does not void quotations or delete the original intake evidence." />}
      {invoices && invoices.length > 0 ? (
        <div className="space-y-3">
          {invoices.map((inv) => {
            const requestConflict = invoiceRequestConflict(inv);
            const dv = devisMap.get(inv.devisId);
            const contractor = contractors.find((c) => c.id === inv.contractorId);
            const isSupplier = contractor?.archidocPartnerType === "supplier";
            return (
              <div key={inv.id} id={`facture-${inv.id}`}>
                <LuxuryCard data-testid={`card-facture-${inv.id}`}>
                  <div
                    className="flex items-center justify-between gap-3 flex-wrap cursor-pointer"
                    onClick={() => setExpandedInvoice(expandedInvoice === inv.id ? null : inv.id)}
                    data-testid={`row-facture-toggle-${inv.id}`}
                  >
                    <div className="flex items-center gap-3 flex-wrap min-w-0 flex-1">
                      <BulkDocumentCheckbox selection={bulk} id={inv.id} name={`draft invoice ${inv.invoiceNumber}`} eligible={canDiscard(inv)} />
                      {expandedInvoice === inv.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[16px] font-black text-[#0B2545] tracking-tight" data-testid={`text-facture-number-${inv.id}`}>
                            Facture #{inv.invoiceNumber}
                          </span>
                          <span onClick={(event) => event.stopPropagation()}>
                            <DocumentNotesButton
                              kind="invoice"
                              subjectId={inv.id}
                              projectId={projectId}
                              title={`Facture #${inv.invoiceNumber}`}
                              count={noteCounts?.invoices[inv.id] ?? 0}
                            />
                          </span>
                        </div>
                        <p className="text-[12px] text-foreground mt-0.5 truncate">
                          {contractorMap.get(inv.contractorId) ?? `Contractor #${inv.contractorId}`}
                        </p>
                        <span className="text-[10px] text-muted-foreground">
                          <Link href={`/projets/${projectId}?tab=devis&devis=${inv.devisId}&group=after`}
                            onClick={(event) => event.stopPropagation()}
                            className="underline underline-offset-2 hover:text-foreground"
                            title="Open in quotation"
                            data-testid={`link-facture-open-quotation-${inv.id}`}>
                            {dv ? dv.devisCode : `Devis #${inv.devisId}`}
                          </Link>
                          {inv.dateIssued && ` · ${new Date(inv.dateIssued).toLocaleDateString("fr-FR")}`}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 flex-wrap">
                      {(() => {
                        const link = certLinkByInvoice.get(inv.id);
                        const reason = link
                          ? paymentStateReason(link.certStatus, isArchived)
                          : "Un certificat émis lié à cette facture est requis. Créez puis émettez le certificat pour utiliser son journal partagé.";
                        const linkedPayments = (projectPayments ?? []).filter((payment) => payment.invoiceAllocations?.some((allocation) => allocation.invoiceId === inv.id));
                        const recorded = linkedPayments.reduce((sum, payment) => sum + (payment.invoiceAllocations ?? []).filter((allocation) => allocation.invoiceId === inv.id).reduce((total, allocation) => total + Number(allocation.amount), 0), 0);
                        const evidenceCount = linkedPayments.filter((payment) => payment.evidenceFileName).length;
                        return <div className="flex flex-wrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
                          <div className="flex flex-col items-start gap-1">
                            <BlockedAction actionLabel="Before recording a client payment" requirements={[
                              ...certificateStatusRequirements,
                              ...readOnlyRequirements,
                              ...(reason && !isArchived && !certificateStatusRequirements.length ? [{
                                id: "certificate", message: link ? "This certificate is not open for payment recording. Review its status and shared ledger." : "An issued certificate linked to this invoice is required. Create and issue it before recording payment.",
                                ...(link ? { href: `/certificats?projectId=${projectId}&certificatId=${link.certificatId}`, linkLabel: "Go to certificate" } : dv?.acompteInvoiceId === inv.id || inv.datePaid != null ? {} : { href: `/claims/invoice:${inv.id}`, linkLabel: "Open claim" }),
                              }] : []),
                            ]} variant="outline" size="sm" className="h-8 text-[10px] gap-1.5" title={reason ?? "Ouvrir le journal partagé du certificat"} onClick={() => { if (link) setPaymentInvoice({ invoice: inv, certificatId: link.certificatId }); }} data-testid={`button-record-client-payment-${inv.id}`}>
                              <Receipt size={12} /> Enregistrer un paiement client
                            </BlockedAction>
                            {reason && <span className="max-w-64 text-[9px] leading-snug text-muted-foreground" data-testid={`payment-unavailable-${inv.id}`}>{reason}</span>}
                          </div>
                          {linkedPayments.length > 0 && <Badge variant="outline" className="border-[#c1a27b]/50 bg-[#c1a27b]/10 text-[#0B2545] text-[10px]" data-testid={`badge-invoice-client-payment-${inv.id}`}>Paiement client enregistré : {fmt(recorded)} TTC · {evidenceCount ? `${evidenceCount} justificatif${evidenceCount > 1 ? "s" : ""} PDF` : "sans justificatif"}</Badge>}
                          {projectPaymentsError && <span className="text-[9px] text-destructive">Journal indisponible — ouvrez le paiement pour réessayer.</span>}
                        </div>;
                      })()}
                      {(() => {
                        // Task #496 — prominent one-click certificat action.
                        const link = certLinkByInvoice.get(inv.id);
                        const isAcompteInvoice = dv?.acompteInvoiceId === inv.id;
                        if (link) {
                          return (
                            <Link
                              href={`/certificats?projectId=${projectId}&certificatId=${link.certificatId}`}
                              onClick={(e) => e.stopPropagation()}
                              data-testid={`badge-certified-facture-${inv.id}`}
                            >
                              <Badge className="bg-emerald-700/10 text-emerald-800 border border-emerald-700/30 hover:bg-emerald-700/20 gap-1 cursor-pointer">
                                <BadgeCheck size={12} />
                                Certifié — {link.certificateRef}
                              </Badge>
                            </Link>
                          );
                        }
                        if (isAcompteInvoice || inv.datePaid != null) return null;
                        if (inv.status === "draft" || inv.status === "pending") {
                          return (
                            <Link
                              href={`/claims/invoice:${inv.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#0B2545] px-4 text-white shadow-sm hover:bg-[#0B2545]/90"
                              data-testid={`link-facture-check-claim-${inv.id}`}
                            >
                              <ShieldCheck size={13} />
                              <span className="text-[10px] font-bold uppercase tracking-widest">Check claim</span>
                            </Link>
                          );
                        }
                        if (inv.status !== "approved") return null;
                        return (
                          <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/claims/invoice:${inv.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#0B2545] px-4 text-white shadow-sm hover:bg-[#0B2545]/90"
                            data-testid={`link-facture-open-claim-${inv.id}`}
                          >
                            <Award size={13} />
                            <span className="text-[10px] font-bold uppercase tracking-widest">{isSupplier ? "Open claim · paiement direct" : "Open claim · certify"}</span>
                          </Link>
                          <BlockedAction
                            actionLabel="Before linking to an existing certificate"
                            requirements={[
                              ...readOnlyRequirements,
                              ...certificateStatusRequirements,
                              ...(requestConflict ? [{ id: "conflict", message: "Resolve the invoice request conflict before linking a certificate.", onResolve: () => revealInvoice(inv.id, `button-resolve-invoice-request-${inv.id}`), linkLabel: "Go to request conflict" }] : []),
                            ]}
                            variant="outline"
                            size="sm"
                            className="h-8 text-[10px] border-[#0B2545]/20 text-[#0B2545]"
                            onClick={(event) => { event.stopPropagation(); setLinkInvoiceId(inv.id); }}
                            data-testid={`button-link-existing-certificate-${inv.id}`}
                          >
                            Lier à un certificat existant
                          </BlockedAction>
                          </div>
                        );
                      })()}
                      {inv.pdfPath && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 px-3 gap-1.5 border-[#0B2545]/20 text-[#0B2545] hover:bg-[#0B2545]/5"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPdfInvoice(inv);
                          }}
                          data-testid={`button-view-pdf-facture-${inv.id}`}
                        >
                          <FileText size={12} />
                          <span className="text-[9px] font-bold uppercase tracking-widest">View PDF</span>
                        </Button>
                      )}
                      {inv.pdfPath && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 px-3 gap-1.5 border-[#c1a27b]/40 text-[#8a6d43] hover:bg-[#c1a27b]/10"
                          onClick={(e) => {
                            e.stopPropagation();
                            downloadPdf(`invoice-package-${inv.id}`, `/api/invoices/${inv.id}/pdf-with-overview`, `facture-${inv.invoiceNumber}-avec-situation.pdf`);
                          }}
                          disabled={pdfPendingKey !== null}
                          data-testid={`button-client-package-facture-${inv.id}`}
                          title="Invoice + one-page project financial overview, ready to send to the client"
                        >
                          {pdfPendingKey === `invoice-package-${inv.id}` ? <Loader2 size={12} className="animate-spin" /> : <FileStack size={12} />}
                          <span className="text-[9px] font-bold uppercase tracking-widest">
                            {pdfPendingKey === `invoice-package-${inv.id}` ? "Generating..." : "Client PDF"}
                          </span>
                        </Button>
                      )}
                      {inv.driveWebViewLink && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 px-3 gap-1.5 border-emerald-700/30 text-emerald-800 hover:bg-emerald-700/5"
                          onClick={(e) => {
                            e.stopPropagation();
                            window.open(inv.driveWebViewLink as string, "_blank", "noopener,noreferrer");
                          }}
                          data-testid={`button-view-drive-facture-${inv.id}`}
                          title="Open in Renosud shared Drive"
                        >
                          <ExternalLink size={12} />
                          <span className="text-[9px] font-bold uppercase tracking-widest">Drive</span>
                        </Button>
                      )}
                      <div className="text-right">
                        <span className="text-[14px] font-semibold text-foreground" data-testid={`text-facture-ttc-${inv.id}`}>
                          <Amount value={parseFloat(inv.amountTtc)} denomination="TTC" />
                        </span>
                        <span className="text-[10px] text-muted-foreground" data-testid={`text-facture-ht-${inv.id}`}>
                          <Amount value={parseFloat(inv.amountHt)} denomination="HT" />
                        </span>
                      </div>
                      <AdvisoryBadge subject={{ type: "invoice", id: inv.id }} />
                      <StatusBadge status={inv.status} />
                    </div>
                  </div>
                  {requestConflict && ["draft", "pending", "approved"].includes(inv.status) && (
                    <div className="mt-3 flex justify-end">
                      <Button variant="outline" size="sm" disabled={isArchived || inv.datePaid != null} onClick={() => setResolutionInvoice(inv)} data-testid={`button-resolve-invoice-request-${inv.id}`}>
                        Resolve request with audited decision
                      </Button>
                    </div>
                  )}
                  {(inv.status === "pending" || inv.status === "approved") && (
                    <div className={requestConflict ? "mt-3" : undefined}>
                      <InvoiceRequestConflictNotice message={requestConflict} testId={`conflict-invoice-${inv.id}`} />
                    </div>
                  )}
                </LuxuryCard>

                {expandedInvoice === inv.id && (
                  <InvoiceDetailInline
                    invoice={inv}
                    projectId={projectId}
                    devis={dv}
                    contractorName={contractorMap.get(inv.contractorId) ?? `#${inv.contractorId}`}
                    isArchived={isArchived}
                    onResolveRequest={() => setResolutionInvoice(inv)}
                  />
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <LuxuryCard data-testid="card-empty-factures">
          <p className="text-[12px] text-muted-foreground text-center py-6">
            No invoices for this project yet. Upload an invoice PDF to get started.
          </p>
        </LuxuryCard>
      )}

      {pdfInvoice && (
        <PdfPopoutViewer
          devisCode={`Facture ${pdfInvoice.invoiceNumber}`}
          originalDocument
          pdfUrl={`/api/invoices/${pdfInvoice.id}/pdf`}
          downloadUrl={`/api/invoices/${pdfInvoice.id}/pdf`}
          downloadName={`facture-${pdfInvoice.invoiceNumber}.pdf`}
          viewerId={`invoice-${pdfInvoice.id}`}
          onClose={closeInvoicePdf}
        />
      )}

      {paymentInvoice && <InvoicePaymentDialog certificatId={paymentInvoice.certificatId} invoiceId={paymentInvoice.invoice.id} invoiceNumber={paymentInvoice.invoice.invoiceNumber} onClose={() => setPaymentInvoice(null)} />}
      {linkInvoiceId != null && <LinkExistingCertificateDialog
        key={linkInvoiceId}
        invoiceId={linkInvoiceId}
        projectId={projectId}
        unavailable={isArchived || certificateStatusRequirements.length > 0 || certLinkByInvoice.has(linkInvoiceId) || !(invoices ?? []).some((invoice) => invoice.id === linkInvoiceId && invoice.status === "approved" && invoice.datePaid == null && !invoiceRequestConflict(invoice))}
        onClose={() => setLinkInvoiceId(null)}
      />}

      {resolutionInvoice && (
        <InvoiceRequestResolutionDialog invoice={resolutionInvoice} onClose={() => setResolutionInvoice(null)} />
      )}

      <Dialog open={uploadDialogOpen} onOpenChange={(open) => { if (!uploadMutation.isPending) setUploadDialogOpen(open); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[16px] font-black uppercase tracking-tight">Upload Invoice PDF</DialogTitle>
            <DialogDescription className="text-[11px]">Select the Devis this invoice relates to, then upload the contractor's invoice PDF.</DialogDescription>
          </DialogHeader>
          {uploadMutation.isPending ? (
            <div className="flex flex-col items-center justify-center py-8 gap-3">
              <Loader2 className="h-8 w-8 animate-spin text-[#0B2545]" />
              <p className="text-[11px] text-muted-foreground text-center">Processing PDF... Extracting invoice details</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="text-[11px] font-semibold text-foreground block mb-1.5">Devis</label>
                <select
                  className="w-full border rounded-xl px-3 py-2 text-[12px] bg-white"
                  value={selectedDevisId ?? ""}
                  onChange={(e) => setSelectedDevisId(e.target.value ? Number(e.target.value) : null)}
                  data-testid="select-devis-for-upload"
                >
                  <option value="">Select a Devis...</option>
                  {(devisList ?? []).filter(d => d.status !== "void").map(d => (
                    <option key={d.id} value={d.id}>
                      {d.devisCode} — {contractorMap.get(d.contractorId) ?? `#${d.contractorId}`} — {fmt(parseFloat(d.amountTtc))} TTC
                    </option>
                  ))}
                </select>
              </div>
              {selectedDevisId && (
                <div
                  className="border-2 border-dashed border-[#c1a27b]/40 rounded-2xl p-8 text-center cursor-pointer hover:border-[#c1a27b] hover:bg-[#c1a27b]/5 transition-all"
                  onClick={() => fileInputRef.current?.click()}
                  data-testid="dropzone-facture-upload"
                >
                  <FileUp className="h-8 w-8 mx-auto mb-2 text-[#c1a27b]" />
                  <p className="text-[12px] font-semibold text-foreground">Click to select invoice PDF</p>
                  <p className="text-[10px] text-muted-foreground mt-1">PDF files only — the AI will extract invoice number, amounts, and date</p>
                </div>
              )}
              {!selectedDevisId && (
                <p className="text-[10px] text-muted-foreground text-center py-4">Please select a Devis above first</p>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file && selectedDevisId) uploadMutation.mutate({ file, devisId: selectedDevisId });
                  if (e.target) e.target.value = "";
                }}
                data-testid="input-facture-file"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface ValidationWarning {
  field: string;
  expected: number | string | boolean;
  actual: number | string | boolean | undefined;
  message: string;
  severity: "error" | "warning";
}

function ConfidenceIndicator({ score }: { score: number }) {
  const color = score >= 80 ? "text-emerald-600" : score >= 50 ? "text-amber-600" : "text-rose-600";
  const bgColor = score >= 80 ? "bg-emerald-100" : score >= 50 ? "bg-amber-100" : "bg-rose-100";
  const label = score >= 80 ? "High" : score >= 50 ? "Medium" : "Low";
  return (
    <div className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md ${bgColor}`} data-testid="indicator-ai-confidence">
      <Sparkles size={12} className={color} />
      <span className={`text-[11px] font-semibold ${color}`}>{label} ({score}%)</span>
    </div>
  );
}

/**
 * Draft invoice summary. Confirming and approving now happen together in the
 * claim workspace ("Claim checked"), with the PDF beside the figures; this
 * panel keeps the extraction warnings, request resolution and Discard.
 */
function DraftReviewPanel({ invoice, projectId, isArchived = false, onResolveRequest }: {
  invoice: Invoice;
  projectId: string;
  isArchived?: boolean;
  onResolveRequest: () => void;
}) {
  const { toast } = useToast();
  const warnings = (invoice.validationWarnings as ValidationWarning[] | null) ?? [];
  const confidence = invoice.aiConfidence ?? 50;
  const requestConflict = invoiceRequestConflict(invoice);

  const discardMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", `/api/invoices/${invoice.id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "invoices") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      toast({ title: "Draft discarded", description: "The draft invoice has been deleted" });
    },
    onError: (error: Error) => {
      toast({ title: "Delete failed", description: error.message, variant: "destructive" });
    },
  });

  return (
    <div className="p-4 rounded-xl border-2 border-blue-200 bg-blue-50/30 space-y-4" data-testid={`panel-draft-review-${invoice.id}`}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          <Sparkles size={16} className="text-blue-600" />
          <div>
            <p className="text-[13px] font-semibold text-blue-800">AI-Extracted Invoice — Check Required</p>
            <p className="text-[10px] text-blue-600 mt-0.5">Check the figures against the PDF in the claim workspace, then mark the claim checked.</p>
          </div>
        </div>
        <ConfidenceIndicator score={confidence} />
      </div>

      {warnings.length > 0 && (
        <div className="space-y-1.5" data-testid={`list-validation-warnings-${invoice.id}`}>
          {warnings.map((w, idx) => (
            <div
              key={idx}
              className={`flex items-start gap-2 p-2 rounded-md text-[11px] ${w.severity === "error" ? "bg-rose-50 text-rose-700 border border-rose-200" : "bg-amber-50 text-amber-700 border border-amber-200"}`}
              data-testid={`warning-${w.field}-${idx}`}
            >
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
          Persisted Advisories
        </p>
        <AdvisoriesList subject={{ type: "invoice", id: invoice.id }} />
      </div>

      <InvoiceRequestConflictNotice message={requestConflict} testId={`conflict-draft-invoice-${invoice.id}`} />
      {requestConflict && (
        <Button variant="outline" size="sm" disabled={isArchived || discardMutation.isPending} onClick={onResolveRequest}>
          Resolve request with audited decision
        </Button>
      )}

      <div className="flex items-center justify-end gap-2 flex-wrap">
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 text-rose-600 border-rose-200"
          onClick={() => discardMutation.mutate()}
          disabled={discardMutation.isPending || isArchived}
          data-testid={`button-discard-draft-${invoice.id}`}
        >
          {discardMutation.isPending ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
          <span className="text-[9px] font-bold uppercase tracking-widest">
            {discardMutation.isPending ? "Deleting..." : "Discard"}
          </span>
        </Button>
        <Link
          href={`/claims/invoice:${invoice.id}`}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-primary-foreground hover:bg-primary/90"
          data-testid={`link-check-claim-draft-${invoice.id}`}
        >
          <CheckCircle2 size={12} />
          <span className="text-[9px] font-bold uppercase tracking-widest">Check claim</span>
        </Link>
      </div>
    </div>
  );
}

function InvoiceDetailInline({ invoice, projectId, devis, contractorName, isArchived = false, onResolveRequest }: {
  invoice: Invoice;
  projectId: string;
  devis?: Devis;
  contractorName: string;
  isArchived?: boolean;
  onResolveRequest: () => void;
}) {
  const { toast } = useToast();
  const [notes, setNotes] = useState(invoice.notes ?? "");
  const [notesEditing, setNotesEditing] = useState(false);
  const requestConflict = invoiceRequestConflict(invoice);

  const updateNotesMutation = useMutation({
    mutationFn: async (newNotes: string) => {
      await apiRequest("PATCH", `/api/invoices/${invoice.id}`, { notes: newNotes });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "invoices") });
      setNotesEditing(false);
      toast({ title: "Notes saved" });
    },
    onError: (error: Error) => {
      toast({ title: "Failed to save notes", description: error.message, variant: "destructive" });
    },
  });

  // Task #346 — reopen a confirmed (pending, not yet approved) invoice for
  // another review round; the draft review panel reappears with current values.
  const [reopenConfirmOpen, setReopenConfirmOpen] = useState(false);
  const reopenMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/invoices/${invoice.id}/reopen`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "invoices") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      toast({ title: "Draft reopened", description: "The invoice is back in Draft — review and confirm it again when ready." });
      setReopenConfirmOpen(false);
    },
    onError: (error: Error) => {
      setReopenConfirmOpen(false);
      toast({ title: "Cannot reopen", description: error.message, variant: "destructive" });
    },
  });

  return (
    <div className="ml-4 mt-2 space-y-4 border-l-2 border-[#c1a27b]/30 pl-4 pb-2">
      <InvoiceRequestResolutionHistory invoiceId={invoice.id} />
      <div className="space-y-1.5" data-testid={`section-advisories-invoice-${invoice.id}`}>
        <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
          Extraction Advisories
        </p>
        <AdvisoriesList subject={{ type: "invoice", id: invoice.id }} />
      </div>

      {invoice.status === "draft" && (
        <DraftReviewPanel
          key={JSON.stringify((invoice.aiExtractedData as Record<string, unknown> | null)?._requestResolution ?? null)}
          invoice={invoice}
          projectId={projectId}
          isArchived={isArchived}
          onResolveRequest={onResolveRequest}
        />
      )}

      {invoice.status === "pending" && (
        <div className="p-4 rounded-xl border-2 border-amber-200 bg-amber-50/50 flex items-center justify-between gap-3">
          <div>
            <p className="text-[13px] font-semibold text-amber-800">Pending Approval</p>
            <p className="text-[10px] text-amber-600 mt-0.5">Check the claim in its workspace; marking it checked approves the invoice and records the commission.</p>
          </div>
          <Button
            variant="outline"
            onClick={() => setReopenConfirmOpen(true)}
            disabled={reopenMutation.isPending || isArchived}
            className="gap-1.5"
            data-testid={`button-reopen-review-invoice-${invoice.id}`}
          >
            <span className="text-[10px] font-bold uppercase tracking-widest">Reopen Review</span>
          </Button>
          <Link
            href={`/claims/invoice:${invoice.id}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-emerald-600 px-4 text-white hover:bg-emerald-700"
            data-testid={`link-check-claim-pending-${invoice.id}`}
          >
            <ShieldCheck size={14} />
            <span className="text-[10px] font-bold uppercase tracking-widest">Check claim</span>
          </Link>
        </div>
      )}

      <AlertDialog open={reopenConfirmOpen} onOpenChange={setReopenConfirmOpen}>
        <AlertDialogContent data-testid={`dialog-reopen-review-invoice-${invoice.id}`}>
          <AlertDialogHeader>
            <AlertDialogTitle>Reopen this invoice for review?</AlertDialogTitle>
            <AlertDialogDescription>
              Invoice {invoice.invoiceNumber} will move back to Draft so you can amend the extracted
              values and confirm again. Your current values are preserved. Approved invoices cannot
              be reopened (their commission has already been calculated).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid={`button-reopen-cancel-invoice-${invoice.id}`}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                reopenMutation.mutate();
              }}
              disabled={reopenMutation.isPending}
              data-testid={`button-reopen-confirm-invoice-${invoice.id}`}
            >
              {reopenMutation.isPending ? "Reopening..." : "Reopen review"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {invoice.status === "approved" && (
        <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50 flex items-center gap-2">
          <CheckCircle2 size={16} className="text-emerald-600" />
          <p className="text-[12px] font-semibold text-emerald-700">Approved — commission calculated and added to Honoraires</p>
        </div>
      )}

      {invoice.status !== "draft" && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl border border-[rgba(0,0,0,0.05)] bg-white/50">
              <TechnicalLabel>Amount HT</TechnicalLabel>
              <p className="text-[15px] font-semibold text-foreground mt-1" data-testid={`text-detail-ht-${invoice.id}`}>
                <Amount value={parseFloat(invoice.amountHt)} denomination="HT" />
              </p>
            </div>
            <div className="p-3 rounded-xl border border-[rgba(0,0,0,0.05)] bg-white/50">
              <TechnicalLabel>TVA (derived)</TechnicalLabel>
              <p className="text-[15px] font-semibold text-foreground mt-1" data-testid={`text-detail-tva-${invoice.id}`}>
                <Amount value={parseFloat(invoice.amountTtc) - parseFloat(invoice.amountHt)} denomination="TVA" />
              </p>
            </div>
            <div className="p-3 rounded-xl border border-[rgba(0,0,0,0.05)] bg-white/50">
              <TechnicalLabel>Amount TTC</TechnicalLabel>
              <p className="text-[15px] font-semibold text-[#0B2545] mt-1" data-testid={`text-detail-ttc-${invoice.id}`}>
                <Amount value={parseFloat(invoice.amountTtc)} denomination="TTC" />
              </p>
            </div>
            <div className="p-3 rounded-xl border border-[rgba(0,0,0,0.05)] bg-white/50">
              <TechnicalLabel>Status</TechnicalLabel>
              <div className="mt-2"><StatusBadge status={invoice.status} /></div>
            </div>
          </div>
          <TvaDerivedHint
            amountHt={invoice.amountHt}
            amountTtc={invoice.amountTtc}
            testId={`text-invoice-detail-tva-derived-${invoice.id}`}
          />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl border border-[rgba(0,0,0,0.05)] bg-white/50">
              <div className="flex items-center gap-1.5 mb-1">
                <Building2 size={10} className="text-muted-foreground" />
                <TechnicalLabel>Contractor</TechnicalLabel>
              </div>
              <p className="text-[12px] font-medium text-foreground">{contractorName}</p>
            </div>
            <div className="p-3 rounded-xl border border-[rgba(0,0,0,0.05)] bg-white/50">
              <div className="flex items-center gap-1.5 mb-1">
                <Receipt size={10} className="text-muted-foreground" />
                <TechnicalLabel>Related Devis</TechnicalLabel>
              </div>
              <p className="text-[12px] font-medium text-foreground">
                {devis ? `${devis.devisCode} — ${devis.descriptionFr}` : `Devis #${invoice.devisId}`}
              </p>
            </div>
            <div className="p-3 rounded-xl border border-[rgba(0,0,0,0.05)] bg-white/50">
              <div className="flex items-center gap-1.5 mb-1">
                <Calendar size={10} className="text-muted-foreground" />
                <TechnicalLabel>Dates</TechnicalLabel>
              </div>
              <div className="text-[11px] space-y-0.5">
                {invoice.dateIssued ? (
                  <p className="font-medium text-foreground">Issued: {new Date(invoice.dateIssued).toLocaleDateString("fr-FR")}</p>
                ) : (
                  <p className="text-muted-foreground italic">No issue date</p>
                )}
                {invoice.dateSent && <p className="text-foreground">Sent: {new Date(invoice.dateSent).toLocaleDateString("fr-FR")}</p>}
                {invoice.datePaid && <p className="text-emerald-600 font-medium">Paid: {new Date(invoice.datePaid).toLocaleDateString("fr-FR")}</p>}
              </div>
            </div>
          </div>
        </>
      )}

      <div className="p-3 rounded-xl border border-[rgba(0,0,0,0.05)] bg-white/50">
        <div className="flex items-center justify-between mb-2">
          <TechnicalLabel>Notes</TechnicalLabel>
          {!notesEditing && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[9px] font-bold uppercase tracking-widest"
              onClick={() => setNotesEditing(true)}
              disabled={isArchived}
              data-testid={`button-edit-notes-${invoice.id}`}
            >
              Edit
            </Button>
          )}
        </div>
        {notesEditing ? (
          <div className="space-y-2">
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="text-[12px] min-h-[80px]"
              placeholder="Add notes about this invoice..."
              data-testid={`textarea-notes-${invoice.id}`}
            />
            <div className="flex gap-2 justify-end">
              <Button variant="outline" size="sm" className="h-7 text-[9px]" onClick={() => { setNotes(invoice.notes ?? ""); setNotesEditing(false); }}>
                Cancel
              </Button>
              <Button
                size="sm"
                className="h-7 text-[9px] gap-1"
                onClick={() => updateNotesMutation.mutate(notes)}
                disabled={updateNotesMutation.isPending}
                data-testid={`button-save-notes-${invoice.id}`}
              >
                <Save size={10} />
                {updateNotesMutation.isPending ? "Saving..." : "Save"}
              </Button>
            </div>
          </div>
        ) : (
          <p className={`text-[12px] ${notes ? "text-foreground" : "text-muted-foreground italic"}`}>
            {notes || "No notes yet. Click Edit to add notes."}
          </p>
        )}
      </div>
    </div>
  );
}
