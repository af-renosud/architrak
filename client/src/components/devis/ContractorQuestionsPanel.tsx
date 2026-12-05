/**
 * The contractor-questions block shared by the devis check and the claim
 * check (invoices and situations): the "Prêt à envoyer" mirror, the general
 * question editor, "Envoyer à l'entreprise", withdrawn questions and the
 * conversation threads. The endpoints differ per subject; the behaviour
 * and the per-check routes (/api/devis-checks/:id/...) are the same.
 */
import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, type QueryKey } from "@tanstack/react-query";
import { Eye, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LinkifiedText } from "@/components/ui/linkified-text";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { renderQuestionHtml } from "@shared/question-format";
import { QuestionEditor } from "./QuestionEditor";

export type CheckMessage = { id: number; authorType: "architect" | "contractor" | "system"; authorName: string | null; body: string; createdAt: string | Date };
export type CheckWithMessages = {
  id: number; devisId: number; lineItemId: number | null; status: string; query: string; origin: string;
  invoiceId?: number | null; situationId?: number | null; messages: CheckMessage[];
};

export const CHECK_STATUS_LABEL: Record<string, string> = {
  open: "Brouillon",
  awaiting_contractor: "En attente entreprise",
  awaiting_architect: "Réponse reçue",
  resolved: "Clôturé",
  dropped: "Abandonné",
};

export const CHECK_STATUS_COLOR: Record<string, string> = {
  open: "bg-slate-100 text-slate-700 border-slate-300",
  awaiting_contractor: "bg-blue-50 text-blue-700 border-blue-200",
  awaiting_architect: "bg-amber-50 text-amber-700 border-amber-200",
  resolved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  dropped: "bg-slate-50 text-slate-400 border-slate-200",
};

export const UNRESOLVED_CHECK_STATUSES = ["open", "awaiting_contractor", "awaiting_architect"];

export function ContractorQuestionsPanel({
  scopeId, listKey, createUrl, sendUrl, previewUrl, isArchived, contractorEmail, lineLabel, onChanged, children,
}: {
  /** Test-id suffix; the devis passes its id so existing selectors are unchanged. */
  scopeId: string | number;
  listKey: QueryKey;
  createUrl: string;
  sendUrl: string;
  previewUrl?: string;
  isArchived: boolean;
  contractorEmail: string | null;
  /** Label of the line a line question belongs to. */
  lineLabel: (check: CheckWithMessages) => string;
  onChanged?: () => void;
  /** Rendered above the questions card (e.g. the devis token and signing panels). */
  children?: ReactNode;
}) {
  const { toast } = useToast();
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [editingQuestion, setEditingQuestion] = useState<CheckWithMessages | null>(null);
  const [questionDraft, setQuestionDraft] = useState("");
  const [savingQuestion, setSavingQuestion] = useState(false);

  const { data: checks = [], isLoading, isError: checksError, refetch: refetchChecks } = useQuery<CheckWithMessages[]>({
    queryKey: listKey,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: listKey });
    onChanged?.();
  };

  // A single editable general question. Multiple historical general checks
  // may exist, but only ONE 'open' general draft is editable at a time; it is
  // persisted on blur: PATCH if a draft exists, POST if not, drop if cleared.
  const openGeneralCheck = checks.find((c) => c.status === "open" && c.origin === "general") ?? null;
  const [generalDraft, setGeneralDraft] = useState<string>(openGeneralCheck?.query ?? "");
  const [generalDirty, setGeneralDirty] = useState(false);
  useEffect(() => {
    if (!generalDirty) {
      setGeneralDraft(openGeneralCheck?.query ?? "");
    }
  }, [openGeneralCheck?.id, openGeneralCheck?.query, generalDirty]);

  const createGeneralMutation = useMutation({
    mutationFn: async (query: string) => {
      const res = await apiRequest("POST", createUrl, { query });
      return res.json();
    },
    onSuccess: (created: CheckWithMessages) => {
      queryClient.setQueryData<CheckWithMessages[]>(listKey,
        (current = []) => [...current.filter(c => c.id !== created.id), { ...created, messages: created.messages ?? [] }]);
      setGeneralDirty(false);
      invalidate();
    },
    onError: (error: Error) => toast({ title: "Erreur", description: error.message, variant: "destructive" }),
  });

  const updateGeneralMutation = useMutation({
    mutationFn: async ({ checkId, query }: { checkId: number; query: string }) => {
      const res = await apiRequest("PATCH", `/api/devis-checks/${checkId}`, { query });
      return res.json();
    },
    onSuccess: () => { invalidate(); setGeneralDirty(false); },
    onError: (error: Error) => toast({ title: "Impossible d'enregistrer la question", description: error.message, variant: "destructive" }),
  });

  const sendMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", sendUrl, {});
      return res.json();
    },
    onSuccess: (data: { checksSent: number; reused: boolean }) => {
      invalidate();
      toast({
        title: data.reused ? "Email déjà envoyé" : "Email envoyé",
        description: `${data.checksSent} question(s) — l'entreprise reçoit le lien portail.`,
      });
    },
    onError: (error: Error) => toast({ title: "Erreur d'envoi", description: error.message, variant: "destructive" }),
  });

  const replyMutation = useMutation({
    mutationFn: async ({ checkId, body }: { checkId: number; body: string }) => {
      const res = await apiRequest("POST", `/api/devis-checks/${checkId}/messages`, { body });
      return res.json();
    },
    onSuccess: (_d, vars) => {
      setReplyDrafts((p) => ({ ...p, [vars.checkId]: "" }));
      invalidate();
    },
    onError: (error: Error) => toast({ title: "Erreur", description: error.message, variant: "destructive" }),
  });

  const resolveMutation = useMutation({
    mutationFn: async (checkId: number) => {
      const res = await apiRequest("POST", `/api/devis-checks/${checkId}/resolve`, {});
      return res.json();
    },
    onSuccess: () => { invalidate(); toast({ title: "Question clôturée" }); },
    onError: (error: Error) => toast({ title: "Erreur", description: error.message, variant: "destructive" }),
  });

  const dropMutation = useMutation({
    mutationFn: async (checkId: number) => {
      const res = await apiRequest("POST", `/api/devis-checks/${checkId}/drop`, {});
      return res.json();
    },
    onSuccess: () => { invalidate(); toast({ title: "Question abandonnée" }); },
    onError: (error: Error) => toast({ title: "Erreur", description: error.message, variant: "destructive" }),
  });

  const restoreMutation = useMutation({
    mutationFn: async (checkId: number) => {
      const res = await apiRequest("POST", `/api/devis-checks/${checkId}/restore`, {});
      return res.json();
    },
    onSuccess: invalidate,
    onError: (error: Error) => toast({ title: "Unable to restore question", description: error.message, variant: "destructive" }),
  });

  if (isLoading) return <div className="space-y-2"><p role="status" className="text-xs text-muted-foreground">Checking contractor questions…</p><Skeleton className="h-16 w-full" /></div>;
  if (checksError) return <div className="space-y-2"><p role="alert" className="text-xs text-destructive">Contractor questions are unavailable. Clearance is unknown; retry before sending.</p><Button variant="outline" onClick={() => void refetchChecks()}>Retry contractor questions</Button></div>;

  // Drafts going out next (status 'open') vs post-send conversations.
  const openLineChecks = checks.filter((c) => c.status === "open" && c.origin !== "general");
  const conversationChecks = checks.filter((c) => c.status === "awaiting_contractor" || c.status === "awaiting_architect" || c.status === "resolved");
  const openCount = openLineChecks.length + (openGeneralCheck ? 1 : 0);
  // Mirrors the backend bundle filter: every unresolved check joins the next round.
  const sendableCount = checks.filter((c) => UNRESOLVED_CHECK_STATUSES.includes(c.status)).length;

  const commitGeneralDraft = () => {
    const trimmed = generalDraft.trim();
    if (openGeneralCheck) {
      if (!trimmed) {
        if (window.confirm("Withdraw this saved question? It will not be sent, but you can restore it below.")) dropMutation.mutate(openGeneralCheck.id);
        else { setGeneralDraft(openGeneralCheck.query); setGeneralDirty(false); }
      } else if (trimmed !== openGeneralCheck.query) {
        updateGeneralMutation.mutate({ checkId: openGeneralCheck.id, query: trimmed });
      } else {
        setGeneralDirty(false);
      }
    } else if (trimmed) {
      createGeneralMutation.mutate(trimmed);
    } else {
      setGeneralDirty(false);
    }
  };

  return (
    <div className="space-y-3">
      {children}

      <div
        className="rounded-xl border-2 p-3 space-y-3 bg-white"
        style={{ borderColor: "#0B2545" }}
        data-testid={`section-checks-${scopeId}`}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            {openCount > 0 ? (
              <span
                className="px-2 py-0.5 rounded-full text-white text-[9px] font-bold uppercase tracking-widest"
                style={{ backgroundColor: "#0B2545" }}
                data-testid={`pill-pret-a-envoyer-${scopeId}`}
              >
                Prêt à envoyer
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[9px] font-bold uppercase tracking-widest">
                Aucune question en cours
              </span>
            )}
            <h3
              className="text-[12px] font-bold uppercase tracking-widest"
              style={{ color: "#0B2545" }}
              data-testid={`heading-checks-${scopeId}`}
            >
              Communications avec l'entreprise
            </h3>
            <span className="text-[11px] font-semibold text-slate-600" data-testid={`text-open-checks-count-${scopeId}`}>
              {openCount === 0 ? "" : `· ${openCount} question(s)`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {previewUrl && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-[9px] font-bold uppercase tracking-widest gap-1"
                      disabled={openCount === 0}
                      onClick={() => {
                        window.open(previewUrl, "_blank", "noopener,noreferrer");
                      }}
                      data-testid={`button-preview-portal-${scopeId}`}
                    >
                      <Eye size={12} />
                      Aperçu côté entreprise
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-[11px]">
                  {openCount === 0
                    ? "Ajoutez une question pour prévisualiser le portail"
                    : "Voir exactement ce que l'entreprise verra (lecture seule)"}
                </TooltipContent>
              </Tooltip>
            )}
            <Button
              size="sm"
              className="h-7 text-[9px] font-bold uppercase tracking-widest gap-1 text-white"
              style={{ backgroundColor: "#0B2545" }}
              disabled={isArchived || sendableCount === 0 || sendMutation.isPending}
              onClick={() => sendMutation.mutate()}
              data-testid={`button-send-checks-${scopeId}`}
            >
              <Send size={11} />
              {sendMutation.isPending ? "Envoi…" : `Envoyer à l'entreprise (${sendableCount})`}
            </Button>
          </div>
        </div>

        {openCount > 0 && (
          <p className="text-[10px] text-slate-500" data-testid={`text-send-target-${scopeId}`}>
            Voici ce qui partira à{" "}
            <span className="font-semibold text-slate-700">
              {contractorEmail || "(adresse entreprise manquante)"}
            </span>
            {" "}:
          </p>
        )}

        {openLineChecks.length > 0 && (
          <ul className="space-y-1.5" data-testid={`list-open-line-checks-${scopeId}`}>
            {openLineChecks.map((c) => (
              <li key={c.id} className="flex items-start gap-2 text-[11px]" data-testid={`mirror-line-check-${c.id}`}>
                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-[9px] font-bold uppercase tracking-widest text-rose-700">{lineLabel(c)}</div>
                  <div className="text-slate-700 whitespace-pre-wrap">{c.query}</div>
                </div>
                {!isArchived && <Button size="sm" variant="outline" onClick={() => { setEditingQuestion(c); setQuestionDraft(c.query); }}>View / edit</Button>}
              </li>
            ))}
          </ul>
        )}

        {!isArchived && (
          <div className="flex items-start gap-2" data-testid={`section-general-check-${scopeId}`}>
            <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
            <div className="flex-1">
              <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500 mb-0.5">
                Question générale (non liée à une ligne)
              </div>
              <QuestionEditor
                value={generalDraft}
                onChange={(value) => { setGeneralDraft(value); setGeneralDirty(true); }}
                onBlur={commitGeneralDraft}
                disabled={createGeneralMutation.isPending || updateGeneralMutation.isPending}
              />
            </div>
          </div>
        )}
        {isArchived && openGeneralCheck && (
          <div className="flex items-start gap-2 text-[11px]" data-testid={`mirror-general-check-${openGeneralCheck.id}`}>
            <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
            <div className="flex-1">
              <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Question générale</div>
              <div className="text-slate-700 [&_p]:mb-2 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6" dangerouslySetInnerHTML={{ __html: renderQuestionHtml(openGeneralCheck.query) }} />
            </div>
          </div>
        )}
      </div>

      <Dialog open={!!editingQuestion} onOpenChange={(open) => {
        if (!open && !savingQuestion && (questionDraft === editingQuestion?.query || window.confirm("Discard your unsaved question changes?"))) setEditingQuestion(null);
      }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit contractor question</DialogTitle><DialogDescription>Save changes before sending the questions to the contractor.</DialogDescription></DialogHeader>
          <Textarea value={questionDraft} onChange={(e) => setQuestionDraft(e.target.value)} maxLength={2000} disabled={savingQuestion} />
          <Button disabled={savingQuestion || !questionDraft.trim()} onClick={async () => {
            if (!editingQuestion) return;
            setSavingQuestion(true);
            try {
              await apiRequest("PATCH", `/api/devis-checks/${editingQuestion.id}`, { query: questionDraft.trim(), expectedQuery: editingQuestion.query });
              invalidate(); setEditingQuestion(null);
            } catch (err) {
              toast({ title: "Unable to save question", description: err instanceof Error ? err.message : "Please try again.", variant: "destructive" });
            } finally { setSavingQuestion(false); }
          }}>Save question</Button>
        </DialogContent>
      </Dialog>
      {checks.some((c) => c.status === "dropped") && <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-semibold">Withdrawn questions ({checks.filter((c) => c.status === "dropped").length})</summary>
        {checks.filter((c) => c.status === "dropped").map((c) => <div key={c.id} className="mt-3 flex gap-3 items-start">
          <div className="text-sm flex-1 [&_p]:mb-2 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6" dangerouslySetInnerHTML={{ __html: renderQuestionHtml(c.query) }} />
          {!isArchived && <Button size="sm" variant="outline" disabled={restoreMutation.isPending} onClick={() => restoreMutation.mutate(c.id)}>Restore question</Button>}
        </div>)}
      </details>}

      {conversationChecks.length > 0 && (
        <div className="space-y-2" data-testid={`section-conversations-${scopeId}`}>
          <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500 px-1">
            Conversations en cours
          </div>
          {conversationChecks.map((c) => (
            <div key={c.id} className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2" data-testid={`check-${c.id}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="text-[12px] text-slate-800 flex-1 [&_p]:mb-2 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6" dangerouslySetInnerHTML={{ __html: renderQuestionHtml(c.query) }} />
                <span className={`px-2 py-0.5 rounded-full border text-[9px] font-bold uppercase tracking-wide ${CHECK_STATUS_COLOR[c.status] || "bg-slate-100"}`} data-testid={`status-check-${c.id}`}>
                  {CHECK_STATUS_LABEL[c.status] || c.status}
                </span>
              </div>
              {c.messages.length > 0 && (
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {c.messages.map((m) => (
                    <div key={m.id} className={`text-[11px] rounded p-1.5 ${m.authorType === "contractor" ? "bg-emerald-50 border border-emerald-200" : "bg-slate-50 border border-slate-200"}`}>
                      <div className="text-[9px] font-semibold text-slate-500 mb-0.5">{m.authorType === "contractor" ? (m.authorName || "Entreprise") : "Vous"}</div>
                      <div className="whitespace-pre-wrap"><LinkifiedText text={m.body} /></div>
                    </div>
                  ))}
                </div>
              )}
              {c.status !== "resolved" && !isArchived && (
                <div className="flex flex-col gap-1.5">
                  <Textarea
                    className="text-[11px] min-h-[50px]"
                    placeholder="Ajouter un message…"
                    value={replyDrafts[c.id] ?? ""}
                    onChange={(e) => setReplyDrafts((p) => ({ ...p, [c.id]: e.target.value }))}
                    data-testid={`textarea-architect-reply-${c.id}`}
                  />
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[10px] text-slate-500">Sent question · add amendments as a follow-up</span>
                    <div className="flex items-center gap-1.5">
                      {c.status === "awaiting_architect" && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6 text-[9px] border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                          onClick={() => resolveMutation.mutate(c.id)}
                          disabled={resolveMutation.isPending}
                          data-testid={`button-resolve-check-${c.id}`}
                        >
                          Clôturer
                        </Button>
                      )}
                      <Button
                        size="sm"
                        className="h-6 text-[9px]"
                        onClick={() => {
                          const body = (replyDrafts[c.id] ?? "").trim();
                          if (!body) return;
                          replyMutation.mutate({ checkId: c.id, body });
                        }}
                        disabled={!((replyDrafts[c.id] ?? "").trim()) || replyMutation.isPending}
                        data-testid={`button-architect-reply-${c.id}`}
                      >
                        Répondre
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
