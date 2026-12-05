/**
 * Task #450 — Situation traffic-light review.
 *
 * Mirrors the devis line-item review experience 1:1 (same table layout,
 * green/amber/red Approved/Questioned/Rejected buttons, editable % input and
 * per-line Notes field under each entry) so quotation review and situation
 * review feel identical to the architect. Shows previous validated % →
 * claimed % → approved % per line with advisory flags (regression, jump,
 * claim on a rejected devis line). Confirm requires every line resolved.
 */
import { useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, projectScopedKey, queryClient } from "@/lib/queryClient";
import { Link } from "wouter";
import type { Devis, Invoice, Situation } from "@shared/schema";
import type { DevisMoneyCoverage } from "@shared/devis-money-coverage";
import { ArrowRight, BadgeCheck, Check, ChevronDown, ChevronUp, FileText, Layers3, Link2, Loader2, AlertTriangle, Upload } from "lucide-react";
import { Amount } from "@/components/ui/amount";
import { PdfPopoutViewer } from "./PdfPopoutViewer";
import {
  MONEY_KIND_COLORS, moneyCard, moneyCardBody, moneyCardFooter, moneyCardTitle, moneyEmptyState,
  moneyFooterLink, moneyGroupCount, moneyGroupTitle, moneyIconTile, moneyPrimaryButton, moneySecondaryButton,
} from "./money-card-styles";
import { LinkifiedText } from "@/components/ui/linkified-text";

export interface SituationReviewLine {
  id: number;
  devisLineItemId: number;
  lineNumber: number;
  description: string;
  totalHt: string;
  previousPercent: number;
  claimedPercent: number | null;
  approvedPercent: number;
  cumulativeAmount: string;
  previousAmount: string;
  netAmount: string;
  checkStatus: string;
  checkNotes: string | null;
  documentPercent: number | null;
  documentAmount: number | null;
  flags: string[];
}

interface SituationDocumentCheck {
  documentTotalHt: number | null;
  unmatchedDocumentLines: { description: string; percentComplete: number | null; total: number | null }[];
}

export interface SituationReview {
  situation: Situation;
  lines: SituationReviewLine[];
  documentCheck?: SituationDocumentCheck;
}

const differs = (a: number, b: number) => Math.abs(a - b) > 0.005;

/** The PDF's printed total HT matches neither the reviewed cumulative nor this period's net. */
function totalMismatch(review: SituationReview): { lines: number; document: number } | null {
  const document = review.documentCheck?.documentTotalHt;
  if (document == null) return null;
  const cumulative = parseFloat(review.situation.cumulativeHt);
  const net = parseFloat(review.situation.netHt);
  return differs(document, cumulative) && differs(document, net) ? { lines: cumulative, document } : null;
}

export function DocumentReconciliation({ review, situationId }: { review: SituationReview; situationId: number }) {
  const mismatch = totalMismatch(review);
  const unmatched = review.documentCheck?.unmatchedDocumentLines ?? [];
  if (!mismatch && unmatched.length === 0) {
    if (review.documentCheck?.documentTotalHt == null) return null;
    return <p className="mb-2 flex items-center gap-1.5 text-[11px] text-emerald-700" data-testid={`text-situation-total-ok-${situationId}`}>
      <Check size={12} />Lines add up to the contractor's total of <Amount value={review.documentCheck.documentTotalHt} denomination="HT" />.
    </p>;
  }
  return <div role="alert" className="mb-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2.5 text-[12px] text-rose-900" data-testid={`alert-situation-total-mismatch-${situationId}`}>
    {mismatch && <p className="flex flex-wrap items-center gap-1 font-semibold">
      <AlertTriangle size={13} />Lines add up to <Amount value={mismatch.lines} denomination="HT" />, but the contractor's PDF shows{" "}
      <Amount value={mismatch.document} denomination="HT" /> (difference <Amount value={Math.round((mismatch.document - mismatch.lines) * 100) / 100} denomination="HT" />).
    </p>}
    {unmatched.length > 0 && <div className={mismatch ? "mt-1.5" : ""}>
      <p className={mismatch ? "" : "flex items-center gap-1 font-semibold"}>{!mismatch && <AlertTriangle size={13} />}
        {unmatched.length === 1 ? "This PDF line was" : "These PDF lines were"} not matched to a devis line, so {unmatched.length === 1 ? "it is" : "they are"} counted at 0 %:</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5" data-testid={`list-situation-unmatched-${situationId}`}>
        {unmatched.map((u, i) => <li key={i}>{u.description || "(no wording)"}
          {u.percentComplete != null && <> · {u.percentComplete}%</>}
          {u.total != null && <> · <Amount value={u.total} denomination="HT" /></>}</li>)}
      </ul>
      <p className="mt-1 text-[11px]">Find the matching devis line below and enter its approved %.</p>
    </div>}
  </div>;
}

// Same palette as the devis LineItemWithCheck traffic-light rows.
const CHECK_COLORS: Record<string, { border: string; row: string }> = {
  green: { border: "border-l-emerald-500", row: "bg-emerald-50/30" },
  amber: { border: "border-l-amber-400", row: "bg-amber-50/40" },
  red: { border: "border-l-rose-500", row: "bg-rose-50/40" },
  unchecked: { border: "border-l-transparent", row: "" },
};

const FLAG_LABELS: Record<string, { label: string; title: string }> = {
  regression: { label: "Régression", title: "Claimed % is below the previously validated %" },
  jump: { label: "Saut", title: "Claimed % jumps more than 50 points above the previous %" },
  claim_on_rejected: { label: "Ligne rejetée", title: "Progress claimed on a line rejected during devis review" },
};

export function SituationLineRow({
  line,
  onUpdate,
  disabled,
  preTicked = false,
  onAsk,
  openQuestion = false,
}: {
  line: SituationReviewLine;
  onUpdate: (data: Record<string, string>) => Promise<unknown>;
  disabled: boolean;
  /** Claim workspace: the claimed % matches, so the line is ticked until the architect changes it. */
  preTicked?: boolean;
  /** Claim workspace: write a contractor question on this line (same as the devis line flag). */
  onAsk?: () => void;
  openQuestion?: boolean;
}) {
  const status = line.checkStatus || "unchecked";
  const notes = line.checkNotes || "";
  const colors = CHECK_COLORS[status] || CHECK_COLORS.unchecked;
  const [notesOpen, setNotesOpen] = useState(!!notes);

  const fireUpdate = (data: Record<string, string>) => {
    void Promise.resolve(onUpdate(data)).catch(() => {});
  };

  const toggleStatus = (newStatus: string) => {
    if (disabled) return;
    const next = status === newStatus ? "unchecked" : newStatus;
    fireUpdate({ checkStatus: next });
  };

  return (
    <>
      <tr className={`border-l-[3px] ${colors.border} ${colors.row} transition-colors duration-500`} data-testid={`row-situation-line-${line.id}`}>
        <td className="py-1.5 px-2 text-[11px] align-top">{line.lineNumber}</td>
        <td className="py-1.5 px-2 text-[11px] align-top">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="whitespace-pre-wrap">{line.description}</span>
            {line.flags.map((f) => {
              const meta = FLAG_LABELS[f];
              if (!meta) return null;
              return (
                <span
                  key={f}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[9px] font-bold uppercase tracking-widest"
                  title={meta.title}
                  data-testid={`badge-flag-${f}-${line.id}`}
                >
                  <AlertTriangle size={9} /> {meta.label}
                </span>
              );
            })}
            {preTicked && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9px] font-bold uppercase tracking-widest" title="Claimed % matches; ticked for you. Click the green box to untick." data-testid={`badge-preticked-${line.id}`}>
                <Check size={9} /> Matches
              </span>
            )}
            {openQuestion && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[9px] font-bold uppercase tracking-widest" data-testid={`badge-line-question-${line.id}`}>
                Question
              </span>
            )}
          </div>
        </td>
        <td className="py-1.5 px-2 text-[11px] text-right font-medium"><Amount value={parseFloat(line.totalHt)} denomination="HT" /></td>
        <td className="py-1.5 px-2 text-[11px] text-right text-muted-foreground" data-testid={`text-prev-percent-${line.id}`}>
          {line.previousPercent}%
        </td>
        <td className="py-1.5 px-2 text-[11px] text-right" data-testid={`text-claimed-percent-${line.id}`}>
          {line.claimedPercent != null ? (
            <span className={line.flags.length ? "text-rose-600 font-semibold" : ""}>{line.claimedPercent}%</span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </td>
        <td className="py-1.5 px-2 text-[11px] text-right align-top tabular-nums" data-testid={`text-situation-line-amount-${line.id}`}>
          <span className="font-medium"><Amount value={parseFloat(line.cumulativeAmount)} denomination="HT" /></span>
          {line.documentAmount != null && differs(line.documentAmount, parseFloat(line.cumulativeAmount)) && (
            <span className="block whitespace-nowrap text-[10px] font-semibold text-rose-600" title="Amount printed on the contractor's PDF for this line" data-testid={`text-situation-line-pdf-amount-${line.id}`}>
              PDF <Amount value={line.documentAmount} denomination="HT" />
            </span>
          )}
        </td>
        <td className="py-1.5 px-2">
          <div className="flex items-center justify-end gap-1">
            <Input
              type="number"
              className="h-6 w-16 text-[10px] text-right inline-block"
              defaultValue={line.approvedPercent}
              min={0}
              max={100}
              step={5}
              onBlur={(e) => { if (!disabled) fireUpdate({ percentComplete: e.target.value }); }}
              disabled={disabled}
              data-testid={`input-situation-line-percent-${line.id}`}
            />
            <div className="flex items-center gap-0.5 ml-1">
              <button
                className={`w-6 h-6 rounded-md border-2 transition-all flex items-center justify-center ${status === "green" ? "bg-emerald-500 border-emerald-600 ring-2 ring-emerald-300" : "border-emerald-400 hover:bg-emerald-50"} ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
                onClick={() => toggleStatus("green")}
                disabled={disabled}
                title="Approved"
                data-testid={`button-situation-check-green-${line.id}`}
              >
                {status === "green" && <Check size={12} className="text-white" />}
              </button>
              <button
                className={`w-6 h-6 rounded-md border-2 transition-all flex items-center justify-center ${status === "amber" ? "bg-amber-400 border-amber-500 ring-2 ring-amber-200" : "border-amber-400 hover:bg-amber-50"} ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
                onClick={() => toggleStatus("amber")}
                disabled={disabled}
                title="Questioned"
                data-testid={`button-situation-check-amber-${line.id}`}
              >
                {status === "amber" && <span className="text-white text-[10px] font-bold">?</span>}
              </button>
              <button
                className={`w-6 h-6 rounded-md border-2 transition-all flex items-center justify-center ${status === "red" ? "bg-rose-500 border-rose-600 ring-2 ring-rose-300" : "border-rose-400 hover:bg-rose-50"} ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
                onClick={() => toggleStatus("red")}
                disabled={disabled}
                title="Rejected"
                data-testid={`button-situation-check-red-${line.id}`}
              >
                {status === "red" && <span className="text-white text-[10px] font-bold">✕</span>}
              </button>
            </div>
            <button
              className={`w-6 h-6 rounded-md border transition-all flex items-center justify-center ml-0.5 ${notesOpen ? "bg-[#c1a27b]/10 border-[#c1a27b] text-[#c1a27b]" : notes ? "border-[#c1a27b]/50 text-[#c1a27b]" : "border-gray-200 text-gray-400 hover:text-[#c1a27b] hover:border-[#c1a27b]/50"}`}
              onClick={() => setNotesOpen(!notesOpen)}
              title={notesOpen ? "Hide notes" : "Show notes"}
              data-testid={`button-situation-toggle-notes-${line.id}`}
            >
              <FileText size={11} />
            </button>
            {onAsk && (
              <button
                className="h-6 px-1.5 rounded-md border border-amber-300 text-amber-800 text-[9px] font-bold uppercase tracking-widest hover:bg-amber-50 disabled:opacity-50"
                onClick={onAsk}
                disabled={disabled}
                title="Ask the contractor about this line"
                data-testid={`button-situation-line-ask-${line.id}`}
              >
                Ask
              </button>
            )}
          </div>
        </td>
      </tr>
      {notesOpen && (
        <tr className={`border-l-[3px] ${colors.border}`}>
          <td colSpan={7} className="px-2 pb-2 pt-0.5">
            <input
              type="text"
              className="w-full h-7 px-3 text-[11px] rounded-lg border-2 outline-hidden transition-colors bg-white disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ borderColor: "#c1a27b" }}
              placeholder="Notes"
              defaultValue={notes}
              onBlur={(e) => {
                if (disabled) return;
                if (e.target.value !== notes) {
                  fireUpdate({ checkNotes: e.target.value });
                }
              }}
              disabled={disabled}
              data-testid={`input-situation-line-notes-${line.id}`}
            />
          </td>
        </tr>
      )}
      {!notesOpen && notes && (
        <tr className={`border-l-[3px] ${colors.border}`}>
          <td colSpan={7} className="px-2 pb-1 pt-0">
            <p className="text-[10px] text-[#c1a27b] italic truncate cursor-pointer" onClick={() => setNotesOpen(true)} data-testid={`text-situation-note-preview-${line.id}`}>
              <LinkifiedText text={notes} />
            </p>
          </td>
        </tr>
      )}
    </>
  );
}

function SituationReviewPanel({ situationId, devisId, isArchived }: { situationId: number; devisId: number; isArchived: boolean }) {
  const { toast } = useToast();
  const { data: review, isLoading } = useQuery<SituationReview>({
    queryKey: ["/api/situations", situationId, "review"],
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/situations", situationId, "review"] });
    queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "situations"] });
  };

  const lineMutation = useMutation({
    mutationFn: async ({ lineId, data }: { lineId: number; data: Record<string, string> }) => {
      const res = await apiRequest("PATCH", `/api/situation-lines/${lineId}`, data);
      return res.json();
    },
    onSuccess: invalidate,
    onError: (err) => {
      toast({
        title: "Couldn't update line",
        description: err instanceof Error ? err.message : "Please try again.",
        variant: "destructive",
      });
    },
  });

  const confirmMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/situations/${situationId}/confirm`);
      return res.json();
    },
    onSuccess: () => {
      invalidate();
      toast({ title: "Situation confirmed", description: "This situation is now the baseline for the next one." });
    },
    onError: (err) => {
      toast({
        title: "Couldn't confirm situation",
        description: err instanceof Error ? err.message : "Please try again.",
        variant: "destructive",
      });
    },
  });

  if (isLoading || !review) {
    return <div className="py-4 text-center"><Loader2 size={16} className="animate-spin inline-block text-muted-foreground" /></div>;
  }

  const isDraft = review.situation.status === "draft";
  const disabled = isArchived || !isDraft;
  const unresolved = review.lines.filter((l) => (l.checkStatus || "unchecked") === "unchecked").length;

  return (
    <div>
      <DocumentReconciliation review={review} situationId={situationId} />
      <div className="overflow-x-auto">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="border-b border-[rgba(0,0,0,0.08)]">
              <th className="text-left py-1 px-2 font-black uppercase tracking-widest text-[8px]">#</th>
              <th className="text-left py-1 px-2 font-black uppercase tracking-widest text-[8px]">Description</th>
              <th className="text-right py-1 px-2 font-black uppercase tracking-widest text-[8px]">Total HT</th>
              <th className="text-right py-1 px-2 font-black uppercase tracking-widest text-[8px]">Prev %</th>
              <th className="text-right py-1 px-2 font-black uppercase tracking-widest text-[8px]">Claimed %</th>
              <th className="text-right py-1 px-2 font-black uppercase tracking-widest text-[8px]" title="Total HT × approved % (cumulative)">Amount</th>
              <th className="text-right py-1 px-2 font-black uppercase tracking-widest text-[8px]">Approved %</th>
            </tr>
          </thead>
          <tbody>
            {review.lines.map((line) => (
              <SituationLineRow
                key={line.id}
                line={line}
                disabled={disabled}
                onUpdate={(data) => lineMutation.mutateAsync({ lineId: line.id, data })}
              />
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between mt-3 pt-2 border-t border-[rgba(0,0,0,0.06)]">
        <div className="text-[10px] text-muted-foreground" data-testid={`text-situation-totals-${situationId}`}>
          Cumulé <Amount value={parseFloat(review.situation.cumulativeHt)} denomination="HT" /> · Précédent{" "}
          <Amount value={parseFloat(review.situation.previousHt)} denomination="HT" /> · Net{" "}
          <Amount value={parseFloat(review.situation.netHt)} denomination="HT" />
        </div>
        {isDraft && (
          <div className="flex items-center gap-2">
            {unresolved > 0 && (
              <span className="text-[10px] text-amber-600 font-semibold" data-testid={`text-situation-unresolved-${situationId}`}>
                {unresolved} line{unresolved > 1 ? "s" : ""} to resolve
              </span>
            )}
            <Button
              size="sm"
              className="h-7 px-3 text-[10px] font-bold uppercase tracking-widest"
              onClick={() => confirmMutation.mutate()}
              disabled={isArchived || unresolved > 0 || confirmMutation.isPending}
              data-testid={`button-confirm-situation-${situationId}`}
            >
              {confirmMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : "Confirm Situation"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Upload a situation PDF straight onto this devis: choosing the devis is the link.
 * Returns a trigger plus the hidden file input that must be rendered once.
 */
export function useSituationUpload(devisId: number) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`/api/devis/${devisId}/situations/upload`, { method: "POST", body: formData });
      const body = await res.json().catch(() => ({ message: "Upload failed" }));
      if (!res.ok) throw new Error(body.message || "Upload failed");
      return body as { outcome: "created" | "attached"; situationNumber: number; extractedNumber?: number | null };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "situations"] });
      const numberNote = data.outcome === "created" && data.extractedNumber != null && data.extractedNumber !== data.situationNumber
        ? ` The PDF says n°${data.extractedNumber}; check the numbering.`
        : "";
      toast({
        title: data.outcome === "created" ? `Situation n°${data.situationNumber} created for review` : `PDF attached to Situation n°${data.situationNumber}`,
        description: data.outcome === "created"
          ? `Review each line's claimed percentage in the Situations tab, then confirm.${numberNote}`
          : "The signed PDF is now attached to the existing situation record.",
      });
    },
    onError: (error: Error) => {
      toast({ title: "Situation upload failed", description: error.message, variant: "destructive" });
    },
  });
  const input = (
    <input
      ref={fileRef}
      type="file"
      accept=".pdf"
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) uploadMutation.mutate(file);
        e.target.value = "";
      }}
      data-testid={`input-situation-file-${devisId}`}
    />
  );
  return { choose: () => fileRef.current?.click(), input, isPending: uploadMutation.isPending };
}

function SituationUploadButton({ devisId, isArchived }: { devisId: number; isArchived: boolean }) {
  const upload = useSituationUpload(devisId);
  return (
    <>
      <button
        type="button"
        className={moneySecondaryButton}
        onClick={upload.choose}
        disabled={isArchived || upload.isPending}
        data-testid={`button-upload-situation-${devisId}`}
      >
        {upload.isPending ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
        {upload.isPending ? "Reading PDF…" : "Upload situation"}
      </button>
      {upload.input}
    </>
  );
}

/** What the situation card needs to offer the step after confirmation. */
export interface SituationPaymentContext {
  devis: Devis;
  projectId: string;
  invoices: Invoice[];
  certifiedInvoices: DevisMoneyCoverage["invoices"];
  onCreateCertificat?: () => void;
  onOpenInvoiceUpload: () => void;
}

/**
 * The step after a confirmed situation. The architect decides whether the
 * contractor's situation is their invoice, or links the separate invoice
 * that follows; then the certificate is created from it.
 */
function SituationPaymentStep({ situation: s, allSituations, payment, isArchived }: {
  situation: Situation;
  allSituations: Situation[];
  payment: SituationPaymentContext;
  isArchived: boolean;
}) {
  const { toast } = useToast();
  const [chosenInvoiceId, setChosenInvoiceId] = useState<string>("");
  const { devis, projectId } = payment;
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/devis", devis.id, "situations"] });
    queryClient.invalidateQueries({ queryKey: ["/api/devis", devis.id, "invoices"] });
    queryClient.invalidateQueries({ queryKey: ["/api/devis", String(devis.id), "certificat-coverage"] });
    for (const segment of ["invoices", "fees", "financial-summary", "devis"]) {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, segment) });
    }
  };
  const action = useMutation({
    mutationFn: async (req: { path: string; body: Record<string, number> }) => {
      const res = await apiRequest("POST", `/api/situations/${s.id}/${req.path}`, req.body);
      return res.json();
    },
    onSuccess: refresh,
    onError: (err) => {
      refresh();
      toast({ title: "Couldn't update the situation", description: err instanceof Error ? err.message : "Please try again.", variant: "destructive" });
    },
  });

  const invoice = s.invoiceId != null ? payment.invoices.find((i) => i.id === s.invoiceId) : undefined;
  const certificate = invoice ? payment.certifiedInvoices.find((c) => c.invoiceId === invoice.id) : undefined;
  const linkedElsewhere = new Set(allSituations.filter((o) => o.id !== s.id && o.invoiceId != null).map((o) => o.invoiceId));
  const certified = new Set(payment.certifiedInvoices.map((c) => c.invoiceId));
  const candidates = payment.invoices.filter((i) =>
    i.id !== devis.acompteInvoiceId && !linkedElsewhere.has(i.id) && !certified.has(i.id)
    && i.status !== "void" && i.status !== "rejected");
  const netHt = parseFloat(s.netHt);
  const busy = action.isPending;
  const certificatsHref = `/projets/${projectId}?tab=certificats`;
  const invoiceHref = (id: number) => `/projets/${projectId}?tab=factures&invoice=${id}`;

  const shell = "border-t border-[#e5e8eb] bg-[#f4f7fa] px-5 py-3.5";
  const undo = (
    <button type="button" className="text-[11px] text-[#5d6b78] underline underline-offset-2 hover:text-[#0B2545] disabled:opacity-50"
      onClick={() => action.mutate({ path: "unlink-invoice", body: {} })} disabled={busy || isArchived}
      data-testid={`button-situation-unlink-invoice-${s.id}`}>
      Undo
    </button>
  );

  if (certificate) {
    return <div className={`${shell} flex flex-wrap items-center justify-between gap-2`} data-testid={`step-situation-certified-${s.id}`}>
      <span className="flex items-center gap-2 text-[12px] text-[#2f5d46]">
        <BadgeCheck size={15} />
        {certificate.issued
          ? <>Certified in <b>{certificate.certificateRef ?? "a certificate"}</b>. Payment is authorised.</>
          : <>Certificate <b>{certificate.certificateRef ?? "draft"}</b> is prepared; issue and send it to authorise payment.</>}
      </span>
      <Link href={certificatsHref} className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0B2545] hover:underline" data-testid={`link-situation-certificate-${s.id}`}>
        Open certificates <ArrowRight size={13} />
      </Link>
    </div>;
  }

  if (s.invoiceId != null) {
    const approved = invoice?.status === "approved";
    const amountDiffers = invoice != null && Math.abs(parseFloat(invoice.amountHt) - netHt) > 0.005;
    return <div className={shell} data-testid={`step-situation-invoiced-${s.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-[12px]">
          <p className="font-semibold text-[#0B2545]">Next step: certificate</p>
          <p className="mt-0.5 text-[#5d6b78]">
            {invoice
              ? <>Billed by invoice <Link href={invoiceHref(invoice.id)} className="font-medium underline underline-offset-2">{invoice.invoiceNumber}</Link> · <Amount value={parseFloat(invoice.amountHt)} denomination="HT" /></>
              : "Billed by an invoice on this devis"}
            {!approved && invoice && <> · <span className="font-semibold text-amber-700">approve the invoice first</span></>}
            {" "}· {undo}
          </p>
          {amountDiffers && <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-amber-700" data-testid={`text-situation-invoice-differs-${s.id}`}>
            <AlertTriangle size={12} />The invoice HT differs from this situation's net (<Amount value={netHt} denomination="HT" />). The certificate uses the situation's figure.
          </p>}
        </div>
        {approved ? (
          payment.onCreateCertificat && <button type="button" className={moneyPrimaryButton} onClick={payment.onCreateCertificat}
            disabled={isArchived} data-testid={`button-situation-create-certificate-${s.id}`}>
            Create certificate <ArrowRight size={14} />
          </button>
        ) : invoice && (
          <Link href={invoiceHref(invoice.id)} className={moneySecondaryButton} data-testid={`link-situation-approve-invoice-${s.id}`}>
            Review invoice <ArrowRight size={14} />
          </Link>
        )}
      </div>
    </div>;
  }

  return <div className={shell} data-testid={`step-situation-choose-invoice-${s.id}`}>
    <p className="text-[12px] font-semibold text-[#0B2545]">Next step: get the contractor paid</p>
    <p className="mt-0.5 text-[11px] text-[#5d6b78]">Choose how this contractor bills this period.</p>
    <div className="mt-2.5 grid gap-2.5 md:grid-cols-2">
      <div className="rounded-lg border border-[#d6dce1] bg-white p-3">
        <p className="text-[12px] font-medium">The situation is the invoice</p>
        <p className="mt-0.5 text-[11px] text-[#5d6b78]">Use this situation as the contractor's invoice: <Amount value={netHt} denomination="HT" /> this period.</p>
        <button type="button" className={`${moneyPrimaryButton} mt-2.5 w-full`}
          onClick={() => action.mutate({ path: "record-as-invoice", body: {} })}
          disabled={busy || isArchived || !(netHt > 0)} data-testid={`button-situation-record-invoice-${s.id}`}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}Use as invoice
        </button>
      </div>
      <div className="rounded-lg border border-[#d6dce1] bg-white p-3">
        <p className="text-[12px] font-medium">A separate invoice follows</p>
        {candidates.length > 0 ? <>
          <p className="mt-0.5 text-[11px] text-[#5d6b78]">Pick the contractor's invoice for this situation.</p>
          <div className="mt-2.5 flex gap-2">
            <select className="h-9 min-w-0 flex-1 rounded-lg border border-[#d6dce1] bg-white px-2 text-[12px]"
              value={chosenInvoiceId} onChange={(e) => setChosenInvoiceId(e.target.value)} disabled={busy || isArchived}
              data-testid={`select-situation-invoice-${s.id}`}>
              <option value="">Choose an invoice…</option>
              {candidates.map((i) => <option key={i.id} value={String(i.id)}>
                {i.invoiceNumber} · {parseFloat(i.amountHt).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € HT
              </option>)}
            </select>
            <button type="button" className={moneySecondaryButton} disabled={busy || isArchived || !chosenInvoiceId}
              onClick={() => action.mutate({ path: "link-invoice", body: { invoiceId: Number(chosenInvoiceId) } })}
              data-testid={`button-situation-link-invoice-${s.id}`}>
              <Link2 size={14} />Link
            </button>
          </div>
        </> : <>
          <p className="mt-0.5 text-[11px] text-[#5d6b78]">When the contractor's invoice arrives, upload it here, then link it to this situation.</p>
          <button type="button" className={`${moneySecondaryButton} mt-2.5 w-full`} onClick={payment.onOpenInvoiceUpload}
            disabled={isArchived} data-testid={`button-situation-upload-invoice-${s.id}`}>
            <Upload size={14} />Upload invoice
          </button>
        </>}
      </div>
    </div>
  </div>;
}

function SituationCard({ situation: s, devisId, isArchived, isOpen, onToggle, onViewPdf, allSituations, payment }: {
  situation: Situation;
  devisId: number;
  isArchived: boolean;
  isOpen: boolean;
  onToggle: () => void;
  onViewPdf: () => void;
  allSituations: Situation[];
  payment?: SituationPaymentContext;
}) {
  const isDraft = s.status === "draft";
  // Same cache entry as the review panel, so the open draft costs no extra request.
  const { data: review } = useQuery<SituationReview>({
    queryKey: ["/api/situations", s.id, "review"],
    enabled: isDraft,
  });
  const lineCount = review?.lines.length ?? 0;
  const flagged = review?.lines.filter((l) => l.flags.length > 0).length ?? 0;
  const unresolved = review?.lines.filter((l) => (l.checkStatus || "unchecked") === "unchecked").length ?? 0;
  const totalsDiffer = review ? totalMismatch(review) != null || (review.documentCheck?.unmatchedDocumentLines.length ?? 0) > 0 : false;
  const colors = MONEY_KIND_COLORS.situation;
  return (
    <article
      className={isDraft
        ? "overflow-hidden rounded-xl border-2 border-[#d5aa60] bg-white shadow-[0_3px_12px_#b78a4218]"
        : moneyCard}
      style={isDraft ? undefined : { borderLeftColor: colors.edge }}
      data-testid={`row-situation-${s.id}`}
    >
      {isDraft && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ead7b4] bg-[#fbf3e4] px-5 py-2.5" data-testid={`banner-situation-review-${s.id}`}>
          <span className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.02em] text-[#77541e]">
            <AlertTriangle size={14} />
            NEEDS YOUR REVIEW
          </span>
          {review && (
            <span className="text-[11px] text-[#866a3d]">
              {lineCount} line{lineCount === 1 ? "" : "s"} · {flagged} flagged · {unresolved} to resolve
              {totalsDiffer && <span className="ml-1 font-semibold text-rose-700" data-testid={`text-situation-totals-differ-${s.id}`}>· total differs from PDF</span>}
            </span>
          )}
        </div>
      )}
      <div
        className={`${moneyCardBody} cursor-pointer ${isDraft ? "bg-[#fffdf8] hover:bg-[#fcf5e9]" : "hover:bg-[#fdfcf9]"}`}
        onClick={onToggle}
      >
        <div className={`${moneyIconTile} ${colors.tile}`}><Layers3 size={22} strokeWidth={1.6} /></div>
        <div className="min-w-[180px] flex-1">
          <p className="mb-1 text-[11px] font-medium text-[#987744]">
            Situation de travaux{s.sourceFileName ? ` · ${s.sourceFileName}` : ""}
          </p>
          <h4 className={moneyCardTitle}>Situation nº{s.situationNumber}</h4>
        </div>
        <div className="mr-2 text-right">
          <p className="text-[20px] font-semibold tracking-[-0.5px] tabular-nums"><Amount value={parseFloat(s.netHt)} denomination="HT" /></p>
          <p className="mt-1 text-[11px] text-[#89939d]">Net this period</p>
        </div>
        <div className="flex w-[170px] flex-col items-stretch gap-2">
          <span
            className={`self-center rounded-full px-2.5 py-1 text-[10px] font-medium ${isDraft ? "bg-[#f7f0e4] text-[#9b7031]" : "bg-[#edf4ef] text-[#47715c]"}`}
            data-testid={`chip-situation-status-${s.id}`}
          >
            {isDraft ? "Draft" : "Confirmed"}
          </span>
          <button
            type="button"
            className={`${moneyPrimaryButton} ${isDraft ? "bg-[#8b5e1b] hover:bg-[#704813]" : ""}`}
            onClick={(e) => { e.stopPropagation(); onToggle(); }}
            aria-expanded={isOpen}
            data-testid={`button-toggle-situation-${s.id}`}
          >
            {isOpen ? "Close review" : isDraft ? "Review situation" : "View review"}
            {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>
      {isOpen && (
        <div className="border-t border-[#e5e8eb] bg-[#f9faf9] px-5 py-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-medium">Line-by-line review</span>
            {s.sourceStorageKey && (
              <button
                type="button"
                className={moneyPrimaryButton}
                onClick={onViewPdf}
                data-testid={`button-view-situation-pdf-${s.id}`}
              >
                <FileText size={14} />View PDF
              </button>
            )}
          </div>
          <SituationReviewPanel situationId={s.id} devisId={devisId} isArchived={isArchived} />
        </div>
      )}
      {!isDraft && payment && (
        <SituationPaymentStep situation={s} allSituations={allSituations} payment={payment} isArchived={isArchived} />
      )}
      {!isOpen && s.sourceStorageKey && (
        <div className={moneyCardFooter}>
          <span>Contractor's situation PDF attached</span>
          <button type="button" className={moneyFooterLink} onClick={onViewPdf} data-testid={`button-view-situation-pdf-${s.id}`}>
            <FileText size={13} />View PDF
          </button>
        </div>
      )}
    </article>
  );
}

export function SituationsSection({ devisId, isArchived, payment }: {
  devisId: number;
  isArchived: boolean;
  /** Enables the post-confirmation invoice and certificate step. */
  payment?: SituationPaymentContext;
}) {
  const { data: situations = [], isLoading } = useQuery<Situation[]>({
    queryKey: ["/api/devis", devisId, "situations"],
  });
  const [openId, setOpenId] = useState<number | null>(null);
  const [pdfSituation, setPdfSituation] = useState<Situation | null>(null);

  // Auto-open the latest draft (the one awaiting review).
  const draft = situations.find((s) => s.status === "draft");
  const effectiveOpenId = openId ?? draft?.id ?? null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h5 className={moneyGroupTitle}>Situations de travaux <span className={moneyGroupCount}>{situations.length}</span></h5>
        <SituationUploadButton devisId={devisId} isArchived={isArchived} />
      </div>
      {isLoading ? (
        <div className="py-4 text-center"><Loader2 size={16} className="animate-spin inline-block text-muted-foreground" /></div>
      ) : situations.length === 0 ? (
        <div className={moneyEmptyState} data-testid={`text-no-situations-${devisId}`}>
          <Layers3 size={23} strokeWidth={1.4} className="text-[#8c9aa6]" />
          <div>
            <p className="text-[13px] font-medium text-[#637482]">No situations yet</p>
            <p className="mt-1 text-[11px] text-[#8a949d]">Upload the contractor's situation PDF here; it is linked to this devis and opens for line-by-line review.</p>
          </div>
        </div>
      ) : situations.map((s) => (
        <SituationCard
          key={s.id}
          situation={s}
          devisId={devisId}
          isArchived={isArchived}
          isOpen={effectiveOpenId === s.id}
          onToggle={() => setOpenId(effectiveOpenId === s.id ? -1 : s.id)}
          onViewPdf={() => setPdfSituation(s)}
          allSituations={situations}
          payment={payment}
        />
      ))}
      {pdfSituation && (
        <PdfPopoutViewer
          devisCode={`Situation nº${pdfSituation.situationNumber}`}
          originalDocument
          pdfUrl={`/api/situations/${pdfSituation.id}/source`}
          downloadUrl={`/api/situations/${pdfSituation.id}/source?download=1`}
          downloadName={pdfSituation.sourceFileName ?? `situation-${pdfSituation.situationNumber}.pdf`}
          viewerId={`situation-${pdfSituation.id}`}
          onClose={() => setPdfSituation(null)}
        />
      )}
    </div>
  );
}
