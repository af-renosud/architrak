import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowDownRight, ArrowDownToLine, ArrowUpRight, BadgeCheck, FilePlus2, FileText, Plus } from "lucide-react";
import type { Avenant, Devis, Invoice, Situation } from "@shared/schema";
import type { DevisMoneyCoverage, MoneyCoverageLink } from "@shared/devis-money-coverage";
import { Amount } from "@/components/ui/amount";
import { StatusBadge } from "@/components/ui/status-badge";
import { DocumentNotesButton, useDocumentNoteCounts } from "@/components/documents/DocumentNotes";
import { projectScopedKey } from "@/lib/queryClient";
import { SituationsSection } from "./SituationsSection";
import { PdfPopoutViewer } from "./PdfPopoutViewer";
import {
  MONEY_KIND_COLORS, moneyCard, moneyCardBody, moneyCardFooter, moneyCardTitle, moneyEmptyState,
  moneyFooterLink, moneyGroupCount, moneyGroupTitle, moneyIconTile, moneyKindLabel, moneyPrimaryButton,
  moneySecondaryButton,
} from "./money-card-styles";

function formatDate(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString("fr-FR") : null;
}

function CertChip({ link, prefix, testId }: { link: MoneyCoverageLink; prefix: string; testId: string }) {
  const ref = link.certificateRef ?? `#${link.certificatId}`;
  return <span data-testid={testId} className="inline-flex items-center gap-1.5">
    <BadgeCheck size={13} className={link.issued ? "text-[#668572]" : "text-amber-600"} />
    {prefix} {ref}{link.issued ? "" : " (draft)"}
  </span>;
}

/**
 * Everything about money in and out under one quotation: invoices (deposit
 * included), situations and avenants. The project-wide Invoicing tab reads
 * the same records; each row links across.
 */
export function DevisMoneySection({ devis, projectId, invoices, avenants, isArchived, onOpenInvoiceUpload, onOpenAvenantDialog, onCreateCertificat }: {
  devis: Devis;
  projectId: string;
  invoices: Invoice[] | undefined;
  avenants: Avenant[] | undefined;
  isArchived: boolean;
  onOpenInvoiceUpload: () => void;
  onOpenAvenantDialog: () => void;
  onCreateCertificat?: (context: { contractorId: number; devisId: number }) => void;
}) {
  const isModeB = devis.invoicingMode === "mode_b";
  const coverageQuery = useQuery<DevisMoneyCoverage>({
    queryKey: ["/api/devis", String(devis.id), "certificat-coverage"],
  });
  // Certificate changes invalidate the project certificate list; follow it.
  const certsUpdatedAt = useQuery({ queryKey: projectScopedKey(projectId, "certificats") }).dataUpdatedAt;
  const invoicesKey = (invoices ?? []).map(i => `${i.id}:${i.status}`).join(",");
  const { refetch } = coverageQuery;
  useEffect(() => { void refetch(); }, [certsUpdatedAt, invoicesKey, refetch]);
  const { data: situations = [] } = useQuery<Situation[]>({
    queryKey: ["/api/devis", devis.id, "situations"],
    enabled: isModeB,
  });
  const { data: noteCounts } = useDocumentNoteCounts(projectId);
  const [pdfInvoice, setPdfInvoice] = useState<Invoice | null>(null);

  const coverage = coverageQuery.data;
  const situationByInvoice = new Map(situations.filter(s => s.invoiceId != null).map(s => [s.invoiceId!, s]));
  const sortedInvoices = [...(invoices ?? [])].sort((a, b) =>
    (a.dateIssued ?? "").localeCompare(b.dateIssued ?? "") || a.id - b.id);
  const invoicingHref = (invoiceId?: number) =>
    `/projets/${projectId}?tab=factures${invoiceId ? `&invoice=${invoiceId}` : ""}`;
  const depositWithoutInvoice = devis.acompteInvoiceId == null ? coverage?.depositCertificats ?? [] : [];
  const avenantCount = avenants?.length ?? 0;

  return <section className="space-y-7 rounded-2xl border border-[#0B2545]/15 bg-[#f7f6f3] p-5" data-testid={`section-devis-money-${devis.id}`}>
    <div>
      <h4 className="text-[20px] font-semibold tracking-[-0.6px] text-[#0B2545]">Invoices, situations &amp; avenants</h4>
      <p className="mt-1 text-[12px] text-muted-foreground">Money in and out under this quotation. All quotations together:{" "}
        <Link href={invoicingHref()} className="underline underline-offset-2" data-testid={`link-devis-money-invoicing-${devis.id}`}>Invoicing</Link>.</p>
    </div>

    <div className="space-y-3" data-testid={`devis-money-invoices-${devis.id}`}>
      <div className="flex items-center justify-between">
        <h5 className={moneyGroupTitle}>Invoices <span className={moneyGroupCount}>{sortedInvoices.length}</span></h5>
        <button type="button" className={moneySecondaryButton} onClick={onOpenInvoiceUpload} disabled={isArchived} data-testid={`button-upload-invoice-${devis.id}`}>
          <Plus size={14} />Add invoice
        </button>
      </div>
      {depositWithoutInvoice.map(link => <article key={`deposit-${link.certificatId}`} className={moneyCard}
        style={{ borderLeftColor: MONEY_KIND_COLORS.deposit.edge }} data-testid={`row-deposit-certificat-${link.certificatId}`}>
        <div className={moneyCardBody}>
          <div className={`${moneyIconTile} ${MONEY_KIND_COLORS.deposit.tile}`}><ArrowDownToLine size={22} strokeWidth={1.6} /></div>
          <div className="min-w-[180px] flex-1">
            <div className={moneyKindLabel}>Deposit</div>
            <div className={moneyCardTitle}>Certified without a deposit invoice</div>
          </div>
          <span className="text-[11px] text-[#85909a]"><CertChip link={link} prefix="Certified in" testId={`chip-deposit-certificat-${link.certificatId}`} /></span>
        </div>
      </article>)}
      {sortedInvoices.length === 0 && depositWithoutInvoice.length === 0 &&
        <div className={moneyEmptyState}><FilePlus2 size={23} strokeWidth={1.4} className="text-[#8c9aa6]" />
          <p className="text-[13px] font-medium text-[#637482]">No invoices yet.</p></div>}
      {sortedInvoices.map(inv => {
        const situation = situationByInvoice.get(inv.id);
        const isDeposit = inv.id === devis.acompteInvoiceId;
        const kind = isDeposit ? "Deposit" : situation ? `Situation n°${situation.situationNumber}` : "Invoice";
        const colors = isDeposit ? MONEY_KIND_COLORS.deposit : MONEY_KIND_COLORS.invoice;
        const certified = coverage?.invoices.filter(l => l.invoiceId === inv.id) ?? [];
        const deductions = coverage?.depositDeductions.filter(l => l.invoiceId === inv.id) ?? [];
        const openPdf = inv.pdfPath ? () => setPdfInvoice(inv) : undefined;
        return <article key={inv.id} className={moneyCard} style={{ borderLeftColor: colors.edge }} data-testid={`row-invoice-${inv.id}`}>
          <div className={`${moneyCardBody} ${openPdf ? "cursor-pointer" : ""}`} onClick={openPdf}>
            <div className={`${moneyIconTile} ${colors.tile}`}>
              {isDeposit ? <ArrowDownToLine size={22} strokeWidth={1.6} /> : <FileText size={22} strokeWidth={1.6} />}
            </div>
            <div className="min-w-[180px] flex-1">
              <div className={moneyKindLabel}>{kind}</div>
              <div className={moneyCardTitle}>Facture {inv.invoiceNumber}</div>
              {formatDate(inv.dateIssued) && <div className="mt-1 text-[11px] text-[#8a939b]">{formatDate(inv.dateIssued)}</div>}
            </div>
            <div className="mr-2 text-right">
              <p className="text-[20px] font-semibold tracking-[-0.5px] tabular-nums"><Amount value={parseFloat(inv.amountTtc)} denomination="TTC" /></p>
              <p className="mt-1 text-[12px] tabular-nums text-[#88929b]"><Amount value={parseFloat(inv.amountHt)} denomination="HT" /></p>
            </div>
            <div className="flex w-[140px] flex-col items-stretch gap-2">
              <span className="self-center"><StatusBadge status={inv.status} /></span>
              {openPdf
                ? <button type="button" className={moneyPrimaryButton} onClick={e => { e.stopPropagation(); openPdf(); }} data-testid={`button-view-invoice-pdf-${inv.id}`}>
                    <FileText size={14} />View PDF</button>
                : <span className="text-center text-[11px] text-muted-foreground">No PDF attached</span>}
            </div>
          </div>
          <div className={moneyCardFooter}>
            <div className="flex flex-wrap items-center gap-4">
              {coverage && (certified.length > 0
                ? certified.map(link => <CertChip key={link.certificatId} link={link} prefix="Certified in" testId={`chip-invoice-certificat-${inv.id}-${link.certificatId}`} />)
                : <span className="inline-flex items-center gap-1.5" data-testid={`chip-invoice-uncertified-${inv.id}`}><BadgeCheck size={13} className="text-[#a2aab1]" />Not yet certified</span>)}
              {deductions.map(link => <span key={`d-${link.certificatId}`} className="inline-flex items-center gap-1 text-sky-800" data-testid={`chip-invoice-deposit-deducted-${inv.id}`}>
                Deposit deducted <Amount value={parseFloat(link.appliedTtc)} denomination="TTC" /> in {link.certificateRef ?? `#${link.certificatId}`}
              </span>)}
            </div>
            <div className="flex items-center gap-5">
              <DocumentNotesButton kind="invoice" subjectId={inv.id} projectId={projectId} title={`Facture #${inv.invoiceNumber}`} count={noteCounts?.invoices[inv.id] ?? 0} />
              <Link href={invoicingHref(inv.id)} className={moneyFooterLink} data-testid={`link-invoice-invoicing-${inv.id}`}>
                Invoicing <ArrowUpRight size={13} />
              </Link>
            </div>
          </div>
        </article>;
      })}
      {coverageQuery.isError && <p role="alert" className="text-[11px] text-amber-800">Certificate status could not be loaded.{" "}
        <button type="button" className="underline" onClick={() => void refetch()}>Retry</button></p>}
    </div>

    {isModeB && <div data-testid={`devis-money-situations-${devis.id}`}>
      <SituationsSection devisId={devis.id} isArchived={isArchived}
        payment={{
          devis,
          projectId,
          invoices: invoices ?? [],
          certifiedInvoices: coverage?.invoices ?? [],
          onCreateCertificat: onCreateCertificat
            ? () => onCreateCertificat({ contractorId: devis.contractorId, devisId: devis.id })
            : undefined,
          onOpenInvoiceUpload,
        }} />
    </div>}

    <div className="space-y-3" data-testid={`devis-money-avenants-${devis.id}`}>
      <div className="flex items-center justify-between">
        <h5 className={moneyGroupTitle}>Avenants <span className={moneyGroupCount}>{avenantCount}</span></h5>
        <button type="button" className={moneySecondaryButton} onClick={onOpenAvenantDialog} disabled={isArchived} data-testid={`button-add-avenant-${devis.id}`}>
          <Plus size={14} />Add avenant
        </button>
      </div>
      {avenants && avenants.length > 0 ? avenants.map(a => {
        const colors = a.type === "pv" ? MONEY_KIND_COLORS.pv : MONEY_KIND_COLORS.mv;
        return <article key={a.id} className={moneyCard} style={{ borderLeftColor: colors.edge }} data-testid={`row-avenant-${a.id}`}>
          <div className={moneyCardBody}>
            <div className={`${moneyIconTile} ${colors.tile}`}>
              {a.type === "pv" ? <ArrowUpRight size={22} strokeWidth={1.6} /> : <ArrowDownRight size={22} strokeWidth={1.6} />}
            </div>
            <div className="min-w-[180px] flex-1">
              <div className={moneyKindLabel}>Avenant · {a.type === "pv" ? "Plus-value" : "Moins-value"}</div>
              <div className={moneyCardTitle}>{a.descriptionFr}</div>
              {formatDate(a.dateSigned) && <div className="mt-1 text-[11px] text-[#8a939b]">{formatDate(a.dateSigned)}</div>}
            </div>
            <p className={`text-[20px] font-semibold tracking-[-0.5px] tabular-nums ${a.type === "pv" ? "text-emerald-700" : "text-rose-600"}`}>
              {a.type === "pv" ? "+" : "-"}<Amount value={parseFloat(a.amountHt)} denomination="HT" />
            </p>
            <StatusBadge status={a.status} />
          </div>
        </article>;
      }) : <div className={moneyEmptyState}>
        <FilePlus2 size={23} strokeWidth={1.4} className="text-[#8c9aa6]" />
        <div>
          <p className="text-[13px] font-medium text-[#637482]">No avenants to this Devis</p>
          <p className="mt-1 text-[11px] text-[#8a949d]">Changes to the agreed scope appear here as PV or MV.</p>
        </div>
      </div>}
    </div>

    {pdfInvoice && <PdfPopoutViewer
      devisCode={`Facture ${pdfInvoice.invoiceNumber}`}
      originalDocument
      pdfUrl={`/api/invoices/${pdfInvoice.id}/pdf`}
      downloadUrl={`/api/invoices/${pdfInvoice.id}/pdf`}
      downloadName={`facture-${pdfInvoice.invoiceNumber}.pdf`}
      viewerId={`invoice-${pdfInvoice.id}`}
      onClose={() => setPdfInvoice(null)}
    />}
  </section>;
}
