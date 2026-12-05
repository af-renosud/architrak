/**
 * Step 1 of the claim workspace: check the claim exactly like a devis is
 * checked — original PDF in the same pop-out viewer, line-by-line traffic
 * lights for situations, figures corrected in place, contractor questions
 * through the same question panel and portal, then one "Claim checked".
 */
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, BadgeCheck, CheckCircle2, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Amount } from "@/components/ui/amount";
import { BlockedAction, focusActionTarget } from "@/components/ui/blocked-action";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { AdvisoriesList } from "@/components/advisories/AdvisoriesList";
import { PdfPopoutViewer } from "@/components/devis/PdfPopoutViewer";
import { ContractorQuestionsPanel, type CheckWithMessages } from "@/components/devis/ContractorQuestionsPanel";
import {
  DocumentReconciliation, SituationLineRow, type SituationReview,
} from "@/components/devis/SituationsSection";
import { useInvoiceReviewAmounts } from "@/components/factures/invoice-review-amounts";
import { InvoiceAmountCalculationHint, InvoiceDepositContext } from "@/components/factures/InvoiceDepositContext";
import type {
  ClaimCheckedBody, ClaimCheckedResponse, ClaimWorkspaceInvoice, ClaimWorkspaceResponse, SituationInvoiceChoice,
} from "@shared/claim-workspace";
import { checkIssues, initialPreTicked } from "./claim-check-model";

export function claimWorkspaceKey(key: string) {
  return ["/api/claims", key];
}

interface InvoiceState {
  corrections: NonNullable<ClaimCheckedBody["invoice"]>;
  valid: boolean;
  manualReviewConfirmed: boolean;
  requestConflict: string | null;
}

function InvoiceFields({ invoice, disabled, onChange }: {
  invoice: ClaimWorkspaceInvoice;
  disabled: boolean;
  onChange: (state: InvoiceState) => void;
}) {
  const review = useInvoiceReviewAmounts(invoice.aiExtractedData, invoice.amountHt, invoice.amountTtc);
  const [number, setNumber] = useState(invoice.invoiceNumber);
  const [date, setDate] = useState(invoice.dateIssued ?? "");
  const [manual, setManual] = useState(false);
  const editable = invoice.status === "draft" && !disabled;

  useEffect(() => {
    const corrections: NonNullable<ClaimCheckedBody["invoice"]> = {};
    if (review.amountHt !== invoice.amountHt) corrections.amountHt = parseFloat(review.amountHt);
    if (review.amountTtc !== invoice.amountTtc) corrections.amountTtc = parseFloat(review.amountTtc);
    if (number.trim() && number !== invoice.invoiceNumber) corrections.invoiceNumber = number.trim();
    if (date && date !== (invoice.dateIssued ?? "")) corrections.dateIssued = date;
    if (invoice.manualIntakeReviewRequired && manual) corrections.manualReviewConfirmed = true;
    onChange({ corrections, valid: review.validAmounts, manualReviewConfirmed: manual, requestConflict: review.requestConflict });
    // onChange is a stable state setter wrapper from the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review.amountHt, review.amountTtc, review.validAmounts, review.requestConflict, number, date, manual, invoice]);

  return (
    <section className="space-y-3 rounded-xl border border-border p-4" data-testid="section-claim-invoice">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-[#0B2545]">Facture {invoice.invoiceNumber}</p>
        <span className="text-[10px] uppercase tracking-widest text-muted-foreground">{invoice.status === "draft" ? "Read by AI — check against the PDF" : invoice.status}</span>
      </div>
      {invoice.manualIntakeReviewRequired && invoice.status === "draft" && (
        <label className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
          <Checkbox checked={manual} onCheckedChange={(v) => setManual(v === true)} disabled={!editable} data-testid="checkbox-claim-manual-review" />
          <span>I reviewed this manually submitted PDF and verified the invoice number, target devis, HT and TTC.</span>
        </label>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-[10px] font-semibold">Amount HT
          <Input type="number" step="0.01" min="0" value={review.amountHt} disabled={!editable}
            onChange={(e) => review.editAmount(e.target.value, "ht")} className="mt-1 text-[12px]" data-testid="input-claim-invoice-ht" />
        </label>
        <label className="text-[10px] font-semibold">Amount TTC
          <Input type="number" step="0.01" min="0" value={review.amountTtc} disabled={!editable}
            onChange={(e) => review.editAmount(e.target.value, "ttc")} className="mt-1 text-[12px]" data-testid="input-claim-invoice-ttc" />
        </label>
        <div className="sm:col-span-2"><InvoiceAmountCalculationHint review={review} invoiceId={invoice.id} /></div>
        <div className="sm:col-span-2"><InvoiceDepositContext review={review} invoiceId={invoice.id} disabled={!editable} /></div>
        <label className="text-[10px] font-semibold">Invoice number
          <Input value={number} disabled={!editable} onChange={(e) => setNumber(e.target.value)} className="mt-1 text-[12px]" data-testid="input-claim-invoice-number" />
        </label>
        <label className="text-[10px] font-semibold">Date issued
          <Input type="date" value={date} disabled={!editable} onChange={(e) => setDate(e.target.value)} className="mt-1 text-[12px]" data-testid="input-claim-invoice-date" />
        </label>
      </div>
      <div className="space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Advisories</p>
        <AdvisoriesList subject={{ type: "invoice", id: invoice.id }} />
      </div>
    </section>
  );
}

export function ClaimCheckStep({ ws, onChecked }: { ws: ClaimWorkspaceResponse; onChecked: (res: ClaimCheckedResponse) => void }) {
  const { toast } = useToast();
  const [pdfOpen, setPdfOpen] = useState(ws.pdf != null);
  const [invoiceState, setInvoiceState] = useState<InvoiceState | null>(null);
  const [choice, setChoice] = useState<SituationInvoiceChoice | null>(null);
  const [proceedReason, setProceedReason] = useState("");
  const [askLine, setAskLine] = useState<{ id: number; label: string } | null>(null);
  const [lineQuestion, setLineQuestion] = useState("");
  const situationId = ws.situation?.id;
  const situationDraft = ws.situation?.status === "draft";
  const alreadyChecked = (ws.claim?.status === "checked" && !ws.depositCheckPending) || ws.certificat != null;
  const readOnly = ws.project.archived || alreadyChecked;

  const reviewKey = ["/api/situations", situationId, "review"];
  const { data: review } = useQuery<SituationReview>({ queryKey: reviewKey, enabled: situationId != null });
  const questionsKey = ["/api/claims", ws.key, "questions"];
  const { data: questions = [] } = useQuery<CheckWithMessages[]>({ queryKey: questionsKey });

  const [preTicked, setPreTicked] = useState<Set<number> | null>(null);
  useEffect(() => {
    if (review && preTicked === null) setPreTicked(initialPreTicked(review.lines));
  }, [review, preTicked]);
  const ticked = preTicked ?? new Set<number>();

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: claimWorkspaceKey(ws.key) });
    queryClient.invalidateQueries({ queryKey: reviewKey });
  };

  const lineMutation = useMutation({
    mutationFn: async ({ lineId, data }: { lineId: number; data: Record<string, string> }) =>
      (await apiRequest("PATCH", `/api/situation-lines/${lineId}`, data)).json(),
    onSuccess: refresh,
    onError: (err: Error) => toast({ title: "Couldn't update line", description: err.message, variant: "destructive" }),
  });

  const updateLine = (lineId: number, data: Record<string, string>) => {
    // Any change to a pre-ticked line takes it out of the pre-ticked set.
    if (ticked.has(lineId)) {
      setPreTicked(new Set(Array.from(ticked).filter((id) => id !== lineId)));
      if (data.checkStatus === "unchecked") return Promise.resolve();
    }
    return lineMutation.mutateAsync({ lineId, data });
  };

  const lineQuestionMutation = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/claims/${ws.key}/questions`, { query: lineQuestion.trim(), situationLineId: askLine?.id })).json(),
    onSuccess: () => {
      setAskLine(null);
      setLineQuestion("");
      queryClient.invalidateQueries({ queryKey: questionsKey });
      refresh();
    },
    onError: (err: Error) => toast({ title: "Question not saved", description: err.message, variant: "destructive" }),
  });

  const openLineIds = useMemo(() => new Set(questions
    .filter((q) => q.origin === "situation_line" && ["open", "awaiting_contractor", "awaiting_architect"].includes(q.status))
    .map((q) => q.lineItemId)), [questions]);

  const lines = review?.lines ?? [];
  const issues = checkIssues({
    ws, lines, preTicked: ticked,
    invoiceFieldsValid: invoiceState?.valid ?? true,
    manualReviewConfirmed: invoiceState?.manualReviewConfirmed ?? false,
    localRequestConflict: invoiceState ? invoiceState.requestConflict : undefined,
    invoiceChoiceMade: choice != null && (choice.mode !== "link" || choice.invoiceId > 0),
  });
  const blocking = issues.filter((i) => i.blocking);
  const needsReason = ws.openQuestions > 0;
  const reasonOk = !needsReason || proceedReason.trim().length >= 10;

  const checkedMutation = useMutation({
    mutationFn: async () => {
      const body: ClaimCheckedBody = { version: ws.version };
      if (needsReason) body.proceedReason = proceedReason.trim();
      if (ws.invoice?.status === "draft" && invoiceState && Object.keys(invoiceState.corrections).length) body.invoice = invoiceState.corrections;
      if (situationDraft && ticked.size) body.acceptLineIds = Array.from(ticked);
      if (choice) body.invoiceChoice = choice;
      return (await apiRequest("POST", `/api/claims/${ws.key}/checked`, body)).json() as Promise<ClaimCheckedResponse>;
    },
    onSuccess: (res) => {
      toast({ title: "Claim checked", description: res.invoiceId ? "The architect's fee (honoraires) entry was recorded." : "Saved." });
      onChecked(res);
    },
    onError: (err: Error) => {
      refresh();
      toast({ title: "Claim not checked", description: err.message, variant: "destructive" });
    },
  });

  const lineLabel = (c: CheckWithMessages) => {
    const line = lines.find((l) => l.devisLineItemId === c.lineItemId);
    return line ? `Ligne ${line.lineNumber} · ${line.description.slice(0, 40)}${line.description.length > 40 ? "…" : ""}` : "Ligne";
  };

  return (
    <div className="space-y-4" data-testid="step-claim-check">
      <div className="flex flex-wrap items-center gap-2">
        {ws.pdf && (
          <Button variant="outline" size="sm" onClick={() => setPdfOpen(true)} data-testid="button-claim-open-pdf">
            <FileText size={12} /> Original PDF
          </Button>
        )}
        {!ws.pdf && <span className="text-[11px] text-muted-foreground">No PDF on file for this claim.</span>}
      </div>

      {ws.situation && review && (
        <section className="rounded-xl border border-border p-4" data-testid="section-claim-situation">
          <p className="mb-2 text-[13px] font-semibold text-[#0B2545]">Situation n°{ws.situation.situationNumber} · line by line</p>
          {situationDraft && ticked.size > 0 && (
            <p className="mb-2 text-[11px] text-emerald-700" data-testid="text-preticked-count">
              {ticked.size} line{ticked.size > 1 ? "s" : ""} match the claimed % and {ticked.size > 1 ? "are" : "is"} ticked for you. Only the others need attention.
            </p>
          )}
          <DocumentReconciliation review={review} situationId={ws.situation.id} />
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="border-b border-[rgba(0,0,0,0.08)]">
                  {["#", "Description", "Total HT", "Prev %", "Claimed %", "Amount", "Approved %"].map((h, i) => (
                    <th key={h} className={`${i < 2 ? "text-left" : "text-right"} py-1 px-2 font-black uppercase tracking-widest text-[8px]`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {review.lines.map((line) => (
                  <SituationLineRow
                    key={line.id}
                    line={ticked.has(line.id) ? { ...line, checkStatus: "green" } : line}
                    preTicked={ticked.has(line.id)}
                    disabled={readOnly || !situationDraft}
                    openQuestion={openLineIds.has(line.devisLineItemId)}
                    onAsk={readOnly || ws.questionsBlocked ? undefined : () => setAskLine({ id: line.id, label: `Ligne ${line.lineNumber}` })}
                    onUpdate={(data) => updateLine(line.id, data)}
                  />
                ))}
              </tbody>
            </table>
          </div>
          {askLine && (
            <div className="mt-3 space-y-2 rounded-lg border border-amber-300 bg-amber-50/60 p-3" data-testid="form-line-question">
              <p className="text-[11px] font-semibold">Question to the contractor · {askLine.label}</p>
              <Textarea value={lineQuestion} onChange={(e) => setLineQuestion(e.target.value)} rows={3} className="text-[12px]" data-testid="input-line-question" />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setAskLine(null)}>Cancel</Button>
                <Button size="sm" disabled={!lineQuestion.trim() || lineQuestionMutation.isPending} onClick={() => lineQuestionMutation.mutate()} data-testid="button-save-line-question">
                  Save question
                </Button>
              </div>
            </div>
          )}
          <p className="mt-2 text-[10px] text-muted-foreground" data-testid="text-claim-situation-totals">
            Cumulé <Amount value={parseFloat(review.situation.cumulativeHt)} denomination="HT" /> · Précédent{" "}
            <Amount value={parseFloat(review.situation.previousHt)} denomination="HT" /> · Net{" "}
            <Amount value={parseFloat(review.situation.netHt)} denomination="HT" />
          </p>
        </section>
      )}

      {ws.invoice && <InvoiceFields invoice={ws.invoice} disabled={readOnly} onChange={setInvoiceState} />}

      {ws.situation && ws.situation.invoiceId == null && !ws.invoice && !readOnly && (
        <section className="space-y-2 rounded-xl border border-border p-4" data-testid="group-claim-invoice-choice">
          <p className="text-[13px] font-semibold text-[#0B2545]">Which invoice bills this situation?</p>
          <label className="flex items-center gap-2 text-[12px]">
            <input type="radio" name="invoice-choice" checked={choice?.mode === "situation_is_invoice"} onChange={() => setChoice({ mode: "situation_is_invoice" })} data-testid="radio-situation-is-invoice" />
            The situation is the invoice
          </label>
          {ws.linkableInvoices.map((inv) => (
            <label key={inv.id} className="flex items-center gap-2 text-[12px]">
              <input type="radio" name="invoice-choice" checked={choice?.mode === "link" && choice.invoiceId === inv.id} onChange={() => setChoice({ mode: "link", invoiceId: inv.id })} data-testid={`radio-link-invoice-${inv.id}`} />
              Separate invoice: Facture {inv.invoiceNumber} · <Amount value={parseFloat(inv.amountHt)} denomination="HT" />
            </label>
          ))}
          <label className="flex items-center gap-2 text-[12px]">
            <input type="radio" name="invoice-choice" checked={choice?.mode === "later"} onChange={() => setChoice({ mode: "later" })} data-testid="radio-invoice-later" />
            A separate invoice will follow (check the situation now, certify when it arrives)
          </label>
        </section>
      )}

      {ws.deposit && (
        <section className="rounded-xl border border-border p-4 text-[12px]" data-testid="section-claim-deposit">
          <p className="font-semibold text-[#0B2545]">Deposit (acompte) on Devis {ws.devis.label}</p>
          {ws.deposit.amountHt != null
            ? <p>Amount: <Amount value={parseFloat(ws.deposit.amountHt)} denomination="HT" /></p>
            : <p className="text-amber-800">No deposit amount set yet.</p>}
        </section>
      )}

      <div id="claim-questions" data-testid="claim-questions">
        {ws.questionsBlocked ? (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-[12px] text-amber-900" data-testid="text-claim-questions-blocked">{ws.questionsBlocked}</p>
        ) : (
        <ContractorQuestionsPanel
          scopeId={`claim-${ws.key.replace(":", "-")}`}
          listKey={questionsKey}
          createUrl={`/api/claims/${ws.key}/questions`}
          sendUrl={`/api/claims/${ws.key}/questions/send`}
          isArchived={ws.project.archived}
          contractorEmail={ws.devis.contractorEmail}
          lineLabel={lineLabel}
          onChanged={refresh}
        />
        )}
      </div>

      {issues.length > 0 && (
        <ul className="space-y-1" data-testid="list-claim-issues">
          {issues.map((issue) => (
            <li key={issue.id} className={`flex items-start gap-2 rounded-md px-2 py-1.5 text-[11px] ${issue.blocking ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-800"}`} data-testid={`issue-${issue.id}`}>
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              <span className="flex-1">{issue.message}</span>
              {issue.target && (
                <button className="underline" onClick={() => focusActionTarget(issue.target ?? "")}>Show</button>
              )}
            </li>
          ))}
        </ul>
      )}

      {alreadyChecked ? (
        <p className="flex items-center gap-2 text-[12px] font-semibold text-emerald-700" data-testid="text-claim-already-checked">
          <BadgeCheck size={14} /> Claim checked.
        </p>
      ) : (
        <div className="space-y-3 rounded-xl border-2 border-[#0B2545]/20 p-4">
          {ws.fee && (
            <p className="text-[11px] text-muted-foreground" data-testid="text-claim-fee">
              Checking records the architect's fee (honoraires): {ws.fee.ratePercent} % of <Amount value={parseFloat(ws.fee.baseHt)} denomination="HT" /> = <Amount value={parseFloat(ws.fee.amountHt)} denomination="HT" />.
            </p>
          )}
          {needsReason && (
            <label className="block text-[11px] font-semibold">
              Contractor questions are still open. To go ahead anyway, give a reason (kept in the audit):
              <Textarea value={proceedReason} onChange={(e) => setProceedReason(e.target.value)} rows={2} className="mt-1 text-[12px]" data-testid="input-claim-proceed-reason" />
            </label>
          )}
          <div className="flex justify-end">
            <BlockedAction
              actionLabel="Before marking this claim checked"
              requirements={[
                ...blocking.map((i) => ({ id: i.id, message: i.message, ...(i.target ? { onResolve: () => focusActionTarget(i.target ?? ""), linkLabel: "Show" } : {}) })),
                ...(!reasonOk ? [{ id: "reason", message: "Give a reason (10 characters or more) to go ahead with open questions.", onResolve: () => focusActionTarget('[data-testid="input-claim-proceed-reason"]'), linkLabel: "Write reason" }] : []),
              ]}
              disabled={checkedMutation.isPending || lineMutation.isPending}
              onClick={() => checkedMutation.mutate()}
              className="gap-1.5 bg-[#0B2545] text-white hover:bg-[#0B2545]/90"
              data-testid="button-claim-checked"
            >
              {checkedMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
              Claim checked
            </BlockedAction>
          </div>
        </div>
      )}

      {pdfOpen && ws.pdf && (
        <PdfPopoutViewer
          devisCode={ws.claim?.documentLabel ?? ws.pdf.name}
          originalDocument
          pdfUrl={ws.pdf.url}
          downloadUrl={ws.pdf.downloadUrl}
          downloadName={ws.pdf.name}
          viewerId={`claim-${ws.key.replace(":", "-")}`}
          onClose={() => setPdfOpen(false)}
        />
      )}
    </div>
  );
}
