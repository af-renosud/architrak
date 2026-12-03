import { useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, FilePlus2, FileText, FolderInput, Inbox, Loader2, Receipt, Upload, X } from "lucide-react";
import type { Devis, Project } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { LuxuryCard } from "@/components/ui/luxury-card";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Amount } from "@/components/ui/amount";

export type InboxKind = "devis" | "facture" | "situation" | "honoraires";

export interface InboxItem {
  id: number;
  projectId: number;
  projectName: string;
  fileName: string;
  source: string;
  kind: InboxKind | null;
  filing: boolean;
  sender: string | null;
  subject: string | null;
  receivedAt: string;
  alreadyFiled: { kind: string; id: number } | null;
  suggestion: { contractorId: number; contractorName: string; devisIds: number[] } | null;
}

const KIND_LABELS: Record<InboxKind, string> = {
  devis: "Devis",
  facture: "Facture",
  situation: "Situation",
  honoraires: "Honoraires",
};

const KIND_STYLES: Record<InboxKind, string> = {
  devis: "bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:border-sky-800",
  facture: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800",
  situation: "bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-950 dark:text-violet-200 dark:border-violet-800",
  honoraires: "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:border-emerald-800",
};

const FILED_KIND_LABELS: Record<string, string> = { invoice: "Facture", situation: "Situation", devis: "Devis", architect_fee_invoice: "Honoraires" };

function inboxQueryKey(projectId?: number) {
  return projectId != null ? [`/api/projects/${projectId}/inbox`] : ["/api/inbox"];
}

function invalidateInbox() {
  return queryClient.invalidateQueries({
    predicate: (q) => {
      const key = q.queryKey[0];
      return typeof key === "string" && (key.startsWith("/api/inbox") || key === "/api/gmail/status" || /\/inbox$/.test(key) || key.startsWith("/api/projects/"));
    },
  });
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
}

/**
 * The document inbox: a backstop list of admitted Devis / Facture /
 * Situation / Honoraires PDFs. The architect files each one under the
 * quotation he chooses, creates a quotation, opens Honoraires, or dismisses
 * it. Nothing here approves or pays anything.
 */
export function DocumentInbox({ projectId, isArchived = false }: { projectId?: number; isArchived?: boolean }) {
  const { data: items, isLoading } = useQuery<InboxItem[]>({ queryKey: inboxQueryKey(projectId), refetchInterval: 60_000 });
  const [filingItem, setFilingItem] = useState<InboxItem | null>(null);
  const [dismissing, setDismissing] = useState<InboxItem | null>(null);
  const { toast } = useToast();

  const createQuotation = useMutation({
    mutationFn: async (item: InboxItem) => (await apiRequest("POST", `/api/inbox/${item.id}/create-quotation`, {})).json() as Promise<{ devisId: number }>,
    onSuccess: async (result, item) => {
      await invalidateInbox();
      toast({ title: "Quotation created", description: "Open it under Quotations to review the extracted lines." });
      window.location.assign(`/projets/${item.projectId}?tab=devis&devis=${result.devisId}`);
    },
    onError: (error: Error) => toast({ title: "Could not create the quotation", description: error.message, variant: "destructive" }),
  });

  const sendToFees = useMutation({
    mutationFn: async (item: InboxItem) => (await apiRequest("POST", `/api/inbox/${item.id}/send-to-fee-review`, {})).json() as Promise<{ feeInvoiceId: number }>,
    onSuccess: async () => {
      await invalidateInbox();
      await queryClient.invalidateQueries({ queryKey: ["/api/architect-fee-invoices"] });
      toast({ title: "Sent to fee review", description: "Bind it to a milestone or fee, or dismiss it, under Honoraires → detected invoices." });
    },
    onError: (error: Error) => toast({ title: "Could not send to fee review", description: error.message, variant: "destructive" }),
  });

  const dismiss = useMutation({
    mutationFn: async (item: InboxItem) => apiRequest("POST", `/api/inbox/${item.id}/dismiss`, {}),
    onSuccess: async () => {
      setDismissing(null);
      await invalidateInbox();
      toast({ title: "Dismissed", description: "The document was removed from the inbox." });
    },
    onError: (error: Error) => toast({ title: "Could not dismiss", description: error.message, variant: "destructive" }),
  });

  return (
    <div className="space-y-4" data-testid="document-inbox">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <p className="text-sm text-muted-foreground" data-testid="text-inbox-explainer">
            Backstop for documents that arrive by email. The usual route is uploading inside the right devis.
            Only Devis, Factures, Situations and Honoraires naming one of your live projects appear here.
          </p>
        </div>
        {!isArchived && <ManualUploadButton projectId={projectId} />}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}
        </div>
      ) : !items || items.length === 0 ? (
        <LuxuryCard className="flex flex-col items-center gap-2 py-12 text-center" data-testid="inbox-empty">
          <Inbox size={28} className="text-muted-foreground" aria-hidden="true" />
          <p className="text-sm font-semibold">Nothing waiting</p>
          <p className="text-xs text-muted-foreground">New Devis, Factures, Situations and Honoraires from email will appear here.</p>
        </LuxuryCard>
      ) : (
        <ul className="space-y-3" data-testid="list-inbox-items">
          {items.map((item) => (
            <li key={item.id}>
              <InboxCard
                item={item}
                showProject={projectId == null}
                readOnly={isArchived}
                busy={item.filing
                  || (createQuotation.isPending && createQuotation.variables?.id === item.id)
                  || (sendToFees.isPending && sendToFees.variables?.id === item.id)}
                onFile={() => setFilingItem(item)}
                onCreateQuotation={() => createQuotation.mutate(item)}
                onSendToFees={() => sendToFees.mutate(item)}
                onDismiss={() => setDismissing(item)}
              />
            </li>
          ))}
        </ul>
      )}

      {filingItem && <FileUnderQuotationDialog item={filingItem} onClose={() => setFilingItem(null)} />}

      <Dialog open={dismissing != null} onOpenChange={(open) => { if (!open) setDismissing(null); }}>
        <DialogContent data-testid="dialog-dismiss-inbox">
          <DialogHeader>
            <DialogTitle>Dismiss this document?</DialogTitle>
            <DialogDescription>
              {dismissing?.fileName} leaves the inbox and will not come back from email. The PDF itself is kept.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDismissing(null)} data-testid="button-cancel-dismiss">Cancel</Button>
            <Button
              variant="destructive"
              onClick={() => dismissing && dismiss.mutate(dismissing)}
              disabled={dismiss.isPending}
              data-testid="button-confirm-dismiss"
            >
              {dismiss.isPending ? "Dismissing..." : "Dismiss"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function InboxCard({ item, showProject, readOnly, busy, onFile, onCreateQuotation, onSendToFees, onDismiss }: {
  item: InboxItem;
  showProject: boolean;
  readOnly: boolean;
  busy: boolean;
  onFile: () => void;
  onCreateQuotation: () => void;
  onSendToFees: () => void;
  onDismiss: () => void;
}) {
  const kind = item.kind;
  return (
    <LuxuryCard className="p-4" data-testid={`card-inbox-${item.id}`}>
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <FileText size={20} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {kind ? (
                <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${KIND_STYLES[kind]}`} data-testid={`badge-kind-${item.id}`}>
                  {KIND_LABELS[kind]}
                </span>
              ) : (
                <span className="rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground" data-testid={`badge-kind-${item.id}`}>
                  Document
                </span>
              )}
              <a
                href={`/api/intake-documents/${item.id}/download?inline=1`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-w-0 items-center gap-1 truncate text-sm font-semibold hover:underline"
                data-testid={`link-inbox-pdf-${item.id}`}
              >
                <span className="truncate">{item.fileName}</span>
                <ExternalLink size={12} aria-hidden="true" className="shrink-0" />
              </a>
            </div>
            <p className="text-xs text-muted-foreground" data-testid={`text-inbox-meta-${item.id}`}>
              {item.sender ?? "Unknown sender"} · {formatDate(item.receivedAt)}
              {showProject && (
                <>
                  {" · "}
                  <Link href={`/projets/${item.projectId}?tab=intake`} className="font-medium text-foreground hover:underline">
                    {item.projectName}
                  </Link>
                </>
              )}
            </p>
            {item.subject && <p className="truncate text-xs text-muted-foreground">“{item.subject}”</p>}
            {item.suggestion && (
              <p className="text-xs" data-testid={`text-inbox-suggestion-${item.id}`}>
                Looks like <span className="font-semibold">{item.suggestion.contractorName}</span>
              </p>
            )}
            {item.alreadyFiled && (
              <p className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400" data-testid={`text-inbox-already-filed-${item.id}`}>
                <CheckCircle2 size={12} aria-hidden="true" />
                This identical PDF was already filed ({FILED_KIND_LABELS[item.alreadyFiled.kind] ?? item.alreadyFiled.kind} #{item.alreadyFiled.id}).
              </p>
            )}
          </div>
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            {busy && <Loader2 size={16} className="animate-spin text-muted-foreground" aria-label="Filing" />}
            {(kind === "facture" || kind === "situation" || kind === null) && (
              <Button size="sm" onClick={onFile} disabled={busy} data-testid={`button-file-${item.id}`}>
                <FolderInput size={14} />
                File under quotation…
              </Button>
            )}
            {(kind === "devis" || kind === null) && (
              <Button size="sm" variant={kind === "devis" ? "default" : "outline"} onClick={onCreateQuotation} disabled={busy} data-testid={`button-create-quotation-${item.id}`}>
                <FilePlus2 size={14} />
                Create quotation
              </Button>
            )}
            {kind === "honoraires" && (
              <>
                <Button size="sm" onClick={onSendToFees} disabled={busy} data-testid={`button-send-to-fees-${item.id}`}>
                  <Receipt size={14} />
                  Send to fee review
                </Button>
                <Button size="sm" variant="outline" asChild data-testid={`button-open-honoraires-${item.id}`}>
                  <Link href={`/projets/${item.projectId}?tab=honoraires`}>Open Honoraires</Link>
                </Button>
              </>
            )}
            <Button size="sm" variant="ghost" onClick={onDismiss} disabled={busy} data-testid={`button-dismiss-${item.id}`}>
              <X size={14} />
              Dismiss
            </Button>
          </div>
        )}
      </div>
    </LuxuryCard>
  );
}

interface ContractorLite { id: number; name: string }

function FileUnderQuotationDialog({ item, onClose }: { item: InboxItem; onClose: () => void }) {
  const { toast } = useToast();
  const { data: devisList, isLoading } = useQuery<Devis[]>({ queryKey: [`/api/projects/${item.projectId}/devis`] });
  const { data: contractors } = useQuery<ContractorLite[]>({ queryKey: ["/api/contractors"] });
  const contractorName = useMemo(() => new Map((contractors ?? []).map((c) => [c.id, c.name])), [contractors]);
  const candidates = useMemo(() => {
    const live = (devisList ?? []).filter((d) => d.status !== "void" && d.signOffStage !== "void");
    const suggested = new Set(item.suggestion?.devisIds ?? []);
    return [...live].sort((a, b) => Number(suggested.has(b.id)) - Number(suggested.has(a.id)));
  }, [devisList, item.suggestion]);
  const [devisId, setDevisId] = useState<string>(() => item.suggestion?.devisIds.length === 1 ? String(item.suggestion.devisIds[0]) : "");
  const [as, setAs] = useState<"invoice" | "situation">(item.kind === "situation" ? "situation" : "invoice");

  const file = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/inbox/${item.id}/file`, { devisId: Number(devisId), as })).json() as Promise<{ filedAs: string; devisId: number }>,
    onSuccess: async (result) => {
      await invalidateInbox();
      toast({
        title: as === "situation" ? "Situation filed" : "Facture filed",
        description: as === "situation" ? "A draft situation is ready for line review on the devis." : "The invoice is ready for review on the devis.",
      });
      onClose();
      window.location.assign(`/projets/${item.projectId}?tab=devis&devis=${result.devisId}`);
    },
    onError: (error: Error) => toast({ title: "Could not file the document", description: error.message, variant: "destructive" }),
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !file.isPending) onClose(); }}>
      <DialogContent className="max-w-lg" data-testid="dialog-file-under-quotation">
        <DialogHeader>
          <DialogTitle>File under quotation</DialogTitle>
          <DialogDescription>
            {item.fileName} goes through the same step as uploading it inside the devis. Nothing is approved or paid.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold" htmlFor="inbox-file-as">File as</label>
            <Select value={as} onValueChange={(value) => setAs(value === "situation" ? "situation" : "invoice")}>
              <SelectTrigger id="inbox-file-as" data-testid="select-file-as"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="invoice">Facture</SelectItem>
                <SelectItem value="situation">Situation</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold" htmlFor="inbox-file-devis">Quotation</label>
            {isLoading ? (
              <Skeleton className="h-9 w-full" />
            ) : candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">This project has no quotations yet.</p>
            ) : (
              <Select value={devisId} onValueChange={setDevisId}>
                <SelectTrigger id="inbox-file-devis" data-testid="select-file-devis"><SelectValue placeholder="Choose a devis" /></SelectTrigger>
                <SelectContent>
                  {candidates.map((d) => (
                    <SelectItem key={d.id} value={String(d.id)} data-testid={`option-devis-${d.id}`}>
                      <span className="font-semibold">{d.devisCode}</span>
                      {" · "}{contractorName.get(d.contractorId) ?? "Contractor"}
                      {" · "}{d.descriptionFr.length > 48 ? `${d.descriptionFr.slice(0, 48)}…` : d.descriptionFr}
                      {" · "}<Amount value={Number(d.amountTtc)} denomination="TTC" />
                      {item.suggestion?.devisIds.includes(d.id) ? " · suggested" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={file.isPending} data-testid="button-cancel-file">Cancel</Button>
          <Button onClick={() => file.mutate()} disabled={!devisId || file.isPending} data-testid="button-confirm-file">
            {file.isPending ? <><Loader2 size={14} className="animate-spin" /> Reading the PDF…</> : "File"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ManualUploadButton({ projectId }: { projectId?: number }) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<InboxKind>("facture");
  const [targetProject, setTargetProject] = useState<string>(projectId != null ? String(projectId) : "");
  const [selected, setSelected] = useState<File | null>(null);
  const { data: projects } = useQuery<Project[]>({ queryKey: ["/api/projects"], enabled: projectId == null && open });

  const upload = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error("Choose a PDF first.");
      const form = new FormData();
      form.append("file", selected);
      form.append("kind", kind);
      return apiRequest("POST", `/api/projects/${targetProject}/intake/upload`, form);
    },
    onSuccess: async () => {
      await invalidateInbox();
      toast({ title: "Added to the inbox" });
      setOpen(false);
      setSelected(null);
    },
    onError: (error: Error) => toast({ title: "Upload failed", description: error.message, variant: "destructive" }),
  });

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="button-inbox-upload">
        <Upload size={14} />
        Upload a document
      </Button>
      <Dialog open={open} onOpenChange={(next) => { if (!upload.isPending) setOpen(next); }}>
        <DialogContent className="max-w-md" data-testid="dialog-inbox-upload">
          <DialogHeader>
            <DialogTitle>Upload a document</DialogTitle>
            <DialogDescription>Prefer uploading inside the right devis. Use this when you are not sure where it belongs yet.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {projectId == null && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold" htmlFor="inbox-upload-project">Project</label>
                <Select value={targetProject} onValueChange={setTargetProject}>
                  <SelectTrigger id="inbox-upload-project" data-testid="select-upload-project"><SelectValue placeholder="Choose a project" /></SelectTrigger>
                  <SelectContent>
                    {(projects ?? []).filter((p) => !p.archivedAt).map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>{p.name} · {p.clientName}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold" htmlFor="inbox-upload-kind">Kind</label>
              <Select value={kind} onValueChange={(value) => setKind(value as InboxKind)}>
                <SelectTrigger id="inbox-upload-kind" data-testid="select-upload-kind"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(KIND_LABELS) as InboxKind[]).map((k) => <SelectItem key={k} value={k}>{KIND_LABELS[k]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <input
                ref={inputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => setSelected(e.target.files?.[0] ?? null)}
                data-testid="input-inbox-file"
              />
              <Button variant="outline" size="sm" onClick={() => inputRef.current?.click()} data-testid="button-choose-file">
                Choose PDF
              </Button>
              {selected && <p className="truncate text-xs text-muted-foreground">{selected.name}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={upload.isPending}>Cancel</Button>
            <Button onClick={() => upload.mutate()} disabled={!selected || !targetProject || upload.isPending} data-testid="button-confirm-upload">
              {upload.isPending ? "Uploading..." : "Upload"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
