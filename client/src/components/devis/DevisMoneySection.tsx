import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowDownRight, ArrowUpRight, ExternalLink, FileText, Plus, Upload } from "lucide-react";
import type { Avenant, Devis, Invoice, Situation } from "@shared/schema";
import type { DevisMoneyCoverage, MoneyCoverageLink } from "@shared/devis-money-coverage";
import { Amount } from "@/components/ui/amount";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { DocumentNotesButton, useDocumentNoteCounts } from "@/components/documents/DocumentNotes";
import { projectScopedKey } from "@/lib/queryClient";
import { SituationsSection } from "./SituationsSection";
import { PdfPopoutViewer } from "./PdfPopoutViewer";

const heading = "text-[11px] font-black uppercase tracking-widest text-foreground";
const row = "flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl border border-[rgba(0,0,0,0.06)] bg-white/30";

function formatDate(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString("fr-FR") : null;
}

function CertChip({ link, prefix, testId }: { link: MoneyCoverageLink; prefix: string; testId: string }) {
  const ref = link.certificateRef ?? `#${link.certificatId}`;
  return <span data-testid={testId}
    className={`text-[10px] px-1.5 py-0.5 rounded ${link.issued ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
    {prefix} {ref}{link.issued ? "" : " (draft)"}
  </span>;
}

/**
 * Everything about money in and out under one quotation: invoices (deposit
 * included), situations and avenants. The project-wide Invoicing tab reads
 * the same records; each row links across.
 */
export function DevisMoneySection({ devis, projectId, invoices, avenants, isArchived, onOpenInvoiceUpload, onOpenAvenantDialog }: {
  devis: Devis;
  projectId: string;
  invoices: Invoice[] | undefined;
  avenants: Avenant[] | undefined;
  isArchived: boolean;
  onOpenInvoiceUpload: () => void;
  onOpenAvenantDialog: () => void;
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

  return <section className="space-y-4 rounded-2xl border border-[#0B2545]/15 bg-white/60 p-4" data-testid={`section-devis-money-${devis.id}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h4 className="text-[12px] font-black uppercase tracking-tight text-foreground">Invoices, situations &amp; avenants</h4>
        <p className="text-[10px] text-muted-foreground">Money in and out under this quotation. All quotations together:{" "}
          <Link href={invoicingHref()} className="underline underline-offset-2" data-testid={`link-devis-money-invoicing-${devis.id}`}>Invoicing</Link>.</p>
      </div>
    </div>

    <div className="space-y-2" data-testid={`devis-money-invoices-${devis.id}`}>
      <div className="flex items-center justify-between">
        <h5 className={heading}>Invoices ({sortedInvoices.length})</h5>
        <Button variant="outline" size="sm" onClick={onOpenInvoiceUpload} disabled={isArchived} data-testid={`button-upload-invoice-${devis.id}`}>
          <Upload size={12} />
          <span className="text-[8px] font-bold uppercase tracking-widest">Add invoice</span>
        </Button>
      </div>
      {depositWithoutInvoice.map(link => <div key={`deposit-${link.certificatId}`} className={row} data-testid={`row-deposit-certificat-${link.certificatId}`}>
        <div className="flex items-center gap-2">
          <span className="text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded bg-sky-50 text-sky-800">Deposit</span>
          <span className="text-[11px]">Certified without a deposit invoice</span>
        </div>
        <CertChip link={link} prefix="Certified in" testId={`chip-deposit-certificat-${link.certificatId}`} />
      </div>)}
      {sortedInvoices.length === 0 && depositWithoutInvoice.length === 0 &&
        <p className="text-[11px] text-muted-foreground text-center py-2">No invoices yet.</p>}
      {sortedInvoices.map(inv => {
        const situation = situationByInvoice.get(inv.id);
        const kind = inv.id === devis.acompteInvoiceId ? "Deposit" : situation ? `Situation n°${situation.situationNumber}` : "Invoice";
        const certified = coverage?.invoices.filter(l => l.invoiceId === inv.id) ?? [];
        const deductions = coverage?.depositDeductions.filter(l => l.invoiceId === inv.id) ?? [];
        return <div key={inv.id} className={row} data-testid={`row-invoice-${inv.id}`}>
          <div className="flex min-w-0 items-center gap-2">
            <span className={`text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded ${kind === "Deposit" ? "bg-sky-50 text-sky-800" : "bg-neutral-100 text-neutral-700"}`}>{kind}</span>
            <FileText size={12} className="text-muted-foreground shrink-0" />
            <span className="text-[11px] font-semibold">Facture {inv.invoiceNumber}</span>
            {formatDate(inv.dateIssued) && <span className="text-[10px] text-muted-foreground">{formatDate(inv.dateIssued)}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-semibold"><Amount value={parseFloat(inv.amountTtc)} denomination="TTC" /></span>
            <span className="text-[10px] text-muted-foreground"><Amount value={parseFloat(inv.amountHt)} denomination="HT" /></span>
            <StatusBadge status={inv.status} />
            {coverage && (certified.length > 0
              ? certified.map(link => <CertChip key={link.certificatId} link={link} prefix="Certified in" testId={`chip-invoice-certificat-${inv.id}-${link.certificatId}`} />)
              : <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-600" data-testid={`chip-invoice-uncertified-${inv.id}`}>Not yet certified</span>)}
            {deductions.map(link => <span key={`d-${link.certificatId}`} className="text-[10px] px-1.5 py-0.5 rounded bg-sky-50 text-sky-800" data-testid={`chip-invoice-deposit-deducted-${inv.id}`}>
              Deposit deducted <Amount value={parseFloat(link.appliedTtc)} denomination="TTC" /> in {link.certificateRef ?? `#${link.certificatId}`}
            </span>)}
            {inv.pdfPath && <button type="button" onClick={() => setPdfInvoice(inv)}
              className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-primary hover:underline" data-testid={`button-view-invoice-pdf-${inv.id}`}>
              <FileText size={10} /> View PDF</button>}
            <DocumentNotesButton kind="invoice" subjectId={inv.id} projectId={projectId} title={`Facture #${inv.invoiceNumber}`} count={noteCounts?.invoices[inv.id] ?? 0} />
            <Link href={invoicingHref(inv.id)} className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-primary hover:underline" data-testid={`link-invoice-invoicing-${inv.id}`}>
              Invoicing <ExternalLink size={10} />
            </Link>
          </div>
        </div>;
      })}
      {coverageQuery.isError && <p role="alert" className="text-[11px] text-amber-800">Certificate status could not be loaded.{" "}
        <button type="button" className="underline" onClick={() => void refetch()}>Retry</button></p>}
    </div>

    {isModeB && <div className="space-y-2" data-testid={`devis-money-situations-${devis.id}`}>
      <h5 className={heading}>Situations de travaux ({situations.length})</h5>
      <SituationsSection devisId={devis.id} isArchived={isArchived} />
    </div>}

    <div className="space-y-2" data-testid={`devis-money-avenants-${devis.id}`}>
      <div className="flex items-center justify-between">
        <h5 className={heading}>Avenants ({avenantCount})</h5>
        <Button variant="outline" size="sm" onClick={onOpenAvenantDialog} disabled={isArchived} data-testid={`button-add-avenant-${devis.id}`}>
          <Plus size={12} />
          <span className="text-[8px] font-bold uppercase tracking-widest">Avenant</span>
        </Button>
      </div>
      {avenants && avenants.length > 0 ? avenants.map(a => <div key={a.id} className={row} data-testid={`row-avenant-${a.id}`}>
        <div className="flex items-center gap-2">
          {a.type === "pv" ? <ArrowUpRight size={12} className="text-emerald-600" /> : <ArrowDownRight size={12} className="text-rose-500" />}
          <span className="text-[11px]">{a.descriptionFr}</span>
          {formatDate(a.dateSigned) && <span className="text-[10px] text-muted-foreground">{formatDate(a.dateSigned)}</span>}
        </div>
        <div className="flex items-center gap-2">
          <span className={`text-[12px] font-semibold ${a.type === "pv" ? "text-emerald-600" : "text-rose-500"}`}>
            {a.type === "pv" ? "+" : "-"}<Amount value={parseFloat(a.amountHt)} denomination="HT" />
          </span>
          <StatusBadge status={a.status} />
        </div>
      </div>) : <p className="text-[11px] text-muted-foreground text-center py-2">No avenants.</p>}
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
