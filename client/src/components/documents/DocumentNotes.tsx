import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { StickyNote, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { apiRequest, projectScopedKey, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { LinkifiedText } from "@/components/ui/linkified-text";

/**
 * Running internal notes on a quotation or invoice: a dated, signed thread
 * so the team can see why a document is waiting and what was agreed.
 * Internal only — never shown to clients or contractors.
 */

export interface DocumentNoteView {
  id: number;
  body: string | null;
  authorUserId: number;
  authorName: string;
  createdAt: string;
  deletedAt: string | null;
  canDelete: boolean;
}

export interface DocumentNoteCounts {
  devis: Record<number, number>;
  invoices: Record<number, number>;
}

type SubjectKind = "devis" | "invoice";

const NOTE_MAX = 5000;

function subjectPath(kind: SubjectKind, id: number) {
  return `/api/${kind === "devis" ? "devis" : "invoices"}/${id}/notes`;
}

function notesKey(kind: SubjectKind, id: number) {
  return [kind === "devis" ? "/api/devis" : "/api/invoices", String(id), "notes"];
}

export function useDocumentNoteCounts(projectId: number | string) {
  return useQuery<DocumentNoteCounts>({
    queryKey: projectScopedKey(projectId, "document-note-counts"),
  });
}

function formatWhen(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DocumentNotesButton({
  kind,
  subjectId,
  projectId,
  title,
  count,
  legacyNote,
}: {
  kind: SubjectKind;
  subjectId: number;
  projectId: number | string;
  title: string;
  count: number;
  /** The older single "Notes" field, shown read-only at the top of the thread. */
  legacyNote?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const total = count + (legacyNote?.trim() ? 1 : 0);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 gap-1 px-2"
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        title="Running notes for the team"
        data-testid={`button-notes-${kind}-${subjectId}`}
      >
        <StickyNote size={12} />
        <span className="text-[9px] font-bold uppercase tracking-widest">Notes</span>
        {total > 0 && (
          <span
            className="rounded-full bg-[#0B2545] px-1.5 text-[9px] font-bold text-white"
            data-testid={`count-notes-${kind}-${subjectId}`}
          >
            {total}
          </span>
        )}
      </Button>
      {open && (
        <DocumentNotesSheet
          kind={kind}
          subjectId={subjectId}
          projectId={projectId}
          title={title}
          legacyNote={legacyNote}
          onOpenChange={setOpen}
        />
      )}
    </>
  );
}

function DocumentNotesSheet({
  kind,
  subjectId,
  projectId,
  title,
  legacyNote,
  onOpenChange,
}: {
  kind: SubjectKind;
  subjectId: number;
  projectId: number | string;
  title: string;
  legacyNote?: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const [draft, setDraft] = useState("");
  const key = notesKey(kind, subjectId);
  const notes = useQuery<DocumentNoteView[]>({ queryKey: key, staleTime: 0 });

  const afterChange = (next?: DocumentNoteView[]) => {
    if (next) queryClient.setQueryData(key, next);
    else queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "document-note-counts") });
  };

  const add = useMutation({
    mutationFn: async (body: string) => {
      const res = await apiRequest("POST", subjectPath(kind, subjectId), { body });
      return (await res.json()) as DocumentNoteView[];
    },
    onSuccess: (next) => {
      setDraft("");
      afterChange(next);
    },
    // The draft is kept on failure so nothing typed is lost.
    onError: (error: Error) =>
      toast({ title: "Note not saved", description: error.message, variant: "destructive" }),
  });

  const withdraw = useMutation({
    mutationFn: async (noteId: number) => {
      await apiRequest("DELETE", `/api/document-notes/${noteId}`);
    },
    onSuccess: () => afterChange(),
    onError: (error: Error) =>
      toast({ title: "Note not removed", description: error.message, variant: "destructive" }),
  });

  const trimmed = draft.trim();
  const canSave = trimmed.length > 0 && trimmed.length <= NOTE_MAX && !add.isPending;
  const save = () => {
    if (canSave) add.mutate(trimmed);
  };

  return (
    <Sheet open onOpenChange={onOpenChange}>
      <SheetContent
        className="flex w-full flex-col gap-0 sm:max-w-md"
        onClick={(event) => event.stopPropagation()}
        data-testid={`sheet-notes-${kind}-${subjectId}`}
      >
        <SheetHeader className="pb-3">
          <SheetTitle className="text-[15px] font-black uppercase tracking-tight">Notes</SheetTitle>
          <SheetDescription className="text-[12px]">
            {title}. Internal running notes for the team. Clients and contractors never see them.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-2 overflow-y-auto pr-1" data-testid="list-document-notes">
          {legacyNote?.trim() && (
            <div className="rounded-md border border-dashed bg-muted/40 p-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                Earlier note (Edit references)
              </p>
              <p className="mt-1 whitespace-pre-wrap text-[12px]"><LinkifiedText text={legacyNote} /></p>
            </div>
          )}
          {notes.isLoading && <p className="text-[12px] text-muted-foreground">Loading notes…</p>}
          {notes.isError && (
            <p className="text-[12px] text-destructive">Notes could not be loaded. Close and try again.</p>
          )}
          {notes.data?.length === 0 && !legacyNote?.trim() && (
            <p className="text-[12px] text-muted-foreground">
              No notes yet. Add the first one below, for example why this document is on hold.
            </p>
          )}
          {notes.data?.map((note) => (
            <div
              key={note.id}
              className="rounded-md border bg-background p-2.5"
              data-testid={`note-${note.id}`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-[10px] text-muted-foreground">
                  <span className="font-semibold text-foreground">{note.authorName}</span> ·{" "}
                  {formatWhen(note.createdAt)}
                </p>
                {note.canDelete && (
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-destructive"
                    title="Remove my note"
                    onClick={() => {
                      if (window.confirm("Remove this note? The thread will show that a note was removed.")) {
                        withdraw.mutate(note.id);
                      }
                    }}
                    data-testid={`button-remove-note-${note.id}`}
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
              {note.deletedAt ? (
                <p className="mt-1 text-[11px] italic text-muted-foreground">
                  Note removed by its author on {formatWhen(note.deletedAt)}.
                </p>
              ) : (
                <p className="mt-1 whitespace-pre-wrap break-words text-[12px]"><LinkifiedText text={note.body} /></p>
              )}
            </div>
          ))}
        </div>

        <div className="space-y-2 border-t pt-3">
          <label htmlFor={`note-input-${kind}-${subjectId}`} className="sr-only">
            New note
          </label>
          <Textarea
            id={`note-input-${kind}-${subjectId}`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                save();
              }
            }}
            placeholder="e.g. On hold until the full budget is reviewed with the client next week."
            className="min-h-[90px] resize-y text-[12px]"
            maxLength={NOTE_MAX}
            data-testid={`input-note-${kind}-${subjectId}`}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-muted-foreground">Ctrl + Enter to add</span>
            <Button size="sm" onClick={save} disabled={!canSave} data-testid={`button-add-note-${kind}-${subjectId}`}>
              {add.isPending ? "Adding…" : "Add note"}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
