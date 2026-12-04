import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { quotationAmountsUnavailable } from "@shared/quotation-amount-availability";
import "./quotation-list-layout.css";
import { ProjectLinkEmail } from "./ProjectLinkEmail";
import type { QuotationReplacementHistory as ReplacementHistoryEntry } from "@shared/quotation-replacement";
import { ReplaceQuotationDialog } from "./ReplaceQuotationDialog";
import { ClientBudgetAuditDetail, ClientBudgetControls } from "./ClientBudgetControls";
import { quotationCommitmentStatus, type QuotationCommitmentEvidence } from "@shared/quotation-commitment";
import { QuotationReplacementHistory } from "./QuotationReplacementHistory";
import { QuotationVersionGroup } from "./QuotationVersionGroup";
import { filterQuotationVersionGroups, groupQuotationVersions, isReplacedQuotation } from "./quotation-version-groups";
import { replacementBlockedReason, useQuotationReplacementHistory } from "./use-quotation-replacement";
import { CLIENT_LINK_MESSAGE_MAX_LENGTH } from "@shared/client-link-limits";
import { QuotationNextActionFlag } from "./QuotationNextActionFlag";
import { QuotationNextActionsSummary } from "./QuotationNextActionsSummary";
import { useQuotationNextActions, type QuotationNextActionsController } from "@/hooks/use-quotation-next-actions";
import { useQuotationOpeningScroll } from "@/hooks/use-quotation-opening-scroll";
import { matchesNextActionFilter, nextActionEligible } from "@/lib/quotation-next-actions";
import { ActionChecklist, BlockedAction, RequirementList, type ActionRequirement } from "@/components/ui/blocked-action";
import { fetchOpenQuotationChecks, quotationRequirement, readinessRequirements, stageRequirements } from "./action-requirements";
import { BulkDocumentActions, BulkDocumentCheckbox } from "@/components/documents/BulkDocumentActions";
import { useBulkDocuments, type BulkDocumentsSelection } from "@/hooks/use-bulk-documents";
import { canBulkVoidDevis } from "@/lib/bulk-document-eligibility";
import { LuxuryCard } from "@/components/ui/luxury-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { TechnicalLabel } from "@/components/ui/technical-label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Receipt, FilePlus2, ListOrdered, Languages, ClipboardCheck } from "lucide-react";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Plus, ChevronDown, ChevronRight, FileText, ArrowUpRight, ArrowDownRight, Upload, Loader2, ExternalLink, Check, Ban, AlertTriangle, Eye, EyeOff, ShieldCheck, ShieldAlert, ShieldX, Trash2, X, Tag, Settings as SettingsIcon, Wand2, Pencil, UserCog, Copy, Send, MessageSquare, RefreshCw } from "lucide-react";
import { Link } from "wouter";
import { getDevisUploadErrorTitle } from "@shared/devis-upload-errors";
import { getInvoiceUploadErrorTitle } from "@shared/invoice-upload-errors";
import { useQuery, useMutation, useIsMutating } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient, ApiError, projectScopedKey } from "@/lib/queryClient";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertDevisLineItemSchema, insertAvenantSchema, insertLotSchema } from "@shared/schema";
import type { Devis, Contractor, Lot, LotCatalog, DevisLineItem, Avenant, Invoice, DevisRefEdit } from "@shared/schema";
import { formatLotDescription } from "@shared/lot-label";
import {
  composeDevisCode,
  tryParseDevisCode,
  validateDevisCodeParts,
  DEVIS_CODE_MAX_LOT_REF,
  DEVIS_CODE_MAX_DESCRIPTION,
} from "@shared/devis-code";
import { z } from "zod";
import { AdvisoriesList, AdvisoryBadge } from "@/components/advisories/AdvisoriesList";
import { DevisTranslationSection } from "@/components/devis/DevisTranslationSection";
import { SituationsSection, useSituationUpload } from "@/components/devis/SituationsSection";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PdfPopoutViewer } from "@/components/devis/PdfPopoutViewer";
import { SignedPdfQuickLink } from "@/components/devis/SignedPdfQuickLink";
import { ContractorCopyCardStatus } from "@/components/devis/ContractorCopyCardStatus";
import { GenerateDepositCertificateButton } from "@/components/devis/GenerateDepositCertificateButton";
import { ContractorSelect } from "@/components/ui/contractor-select";
import { TvaDerivedHint } from "@/components/ui/tva-derived-hint";
import {
  partitionDraftWarnings,
  focusContractorSelect,
  ContractorAdvisoryBanner,
  GenericValidationWarningsList,
  LineFragmentWarningBanner,
  type DraftValidationWarning,
  type FragmentLineItemLike,
} from "@/components/devis/draft-warnings";
import { SigningPanel, OPEN_SIGNING_SEND_EVENT } from "@/components/devis/SigningPanel";
import { canRestoreSignedStage, requiresStageReopenConfirmation } from "@shared/devis-stage-recovery";
import { StageRecoveryDialog, type StageRecoveryRequest } from "@/components/devis/StageRecoveryDialog";
import { QuestionEditor } from "./QuestionEditor";
import { renderQuestionHtml } from "@shared/question-format";
import { DevisAfterSigning } from "@/components/devis/DevisAfterSigning";
import { SupportingPdfsPanel } from "@/components/devis/SupportingPdfsPanel";
import { ClientWorksheetPanel } from "@/components/devis/ClientWorksheetPanel";
import { QuotationChecksPanel } from "@/components/devis/QuotationChecksPanel";
import { ClientConversationPanel } from "@/components/devis/ClientConversationPanel";
import { countDevisSignOff } from "@/components/devis/devis-counters";
import { devisCardClassName, signedDevisFirst } from "@/components/devis/devis-card-style";
import { DuplicateExtractionCorrection } from "@/components/devis/DuplicateExtractionCorrection";
import { ExtractionRowCorrection } from "@/components/devis/ExtractionRowCorrection";
import { QuotationExtractionReview } from "@/components/devis/QuotationExtractionReview";
import { ArchitectQuotationEditor } from "@/components/devis/ArchitectQuotationEditor";
import { DevisWorkflow, WorkflowSection, WorkflowNotice, VisitedDetail, PreservedTabsContent, useWorkflowSectionVisible } from "@/components/devis/DevisWorkflow";
import { useDevisWorkflowStatus } from "@/components/devis/use-devis-workflow-status";

import { Amount } from "@/components/ui/amount";
import { formatCurrency as fmt } from "@/lib/utils";
import { normalizeRef } from "@shared/intake-dedup";
import { DuplicateExtractionHistory } from "@/components/devis/DuplicateExtractionHistory";
import { ClientSealedCopies, type ClientCopySummary } from "@/components/devis/ClientSealedCopies";
import { commitmentLabel, type FinancialSummary as ProjectFinancialSummary } from "@/lib/financial-summary";
import { unappliedExtractedDeposit } from "@shared/deposit-terms";
import { DocumentNotesButton, useDocumentNoteCounts } from "@/components/documents/DocumentNotes";

export type LotCodeValue = {
  lotCatalogId: number | null;
  lotRefText: string;
  lotSequence: number | null;
  lotDescription: string;
};

type LotCodeUpdater = LotCodeValue | ((prev: LotCodeValue) => LotCodeValue);

interface LotCodeComposerProps {
  projectId: string;
  excludeDevisId?: number;
  value: LotCodeValue;
  /**
   * Accepts either a flat replacement or an updater fn (à la
   * `useState`). Async paths (next-number fetch, 409 re-suggest)
   * **must** use the updater form so they merge against the latest
   * state instead of clobbering edits the user made while the request
   * was in flight.
   */
  onChange: (next: LotCodeUpdater) => void;
  /** Suggested next sequence to honour (e.g. after a 409). */
  forcedNextLotSequence?: number | null;
  testIdPrefix?: string;
}

/**
 * Three-part composer for the structured devis-code (Task #176).
 *
 * The architect either picks a lot from the firm-wide catalog or toggles
 * "Custom" to type a free-text reference. Either way, when the lot ref
 * settles we ask the server for the next available sequence number for
 * `(projectId, lotRef)` and pre-fill it. The composed string
 * `{LOTREF}.{N}.{description}` is rendered live so reviewers see exactly
 * what will be persisted into `devisCode`.
 *
 * Catalog-vs-custom detection on the way IN: if the initial value's
 * `lotRefText` matches a catalog entry case-insensitively we surface the
 * catalog ID so the dropdown shows the picked entry; otherwise we drop
 * into custom mode.
 */
function LotCodeComposer({ projectId, excludeDevisId, value, onChange, forcedNextLotSequence = null, testIdPrefix = "lot-code" }: LotCodeComposerProps) {
  // Server's most recently advertised next-available sequence, scoped to a
  // specific lot ref. We track the ref alongside the number so a stale
  // suggestion for a previous lot can never be mistakenly displayed against
  // the current one. Cleared whenever the lot ref changes.
  const [suggestion, setSuggestion] = useState<{ lotRef: string; nextLotSequence: number } | null>(null);
  const { data: catalog = [] } = useQuery<LotCatalog[]>({
    queryKey: ["/api/lot-catalog"],
  });
  const sortedCatalog = [...catalog].sort((a, b) =>
    (a.code ?? "").localeCompare(b.code ?? "", undefined, { numeric: true, sensitivity: "base" }),
  );

  const matchedCatalogId = (() => {
    if (value.lotCatalogId != null) return value.lotCatalogId;
    if (!value.lotRefText) return null;
    const hit = catalog.find((c) => (c.code ?? "").toLowerCase() === value.lotRefText.toLowerCase());
    return hit?.id ?? null;
  })();
  const [customMode, setCustomMode] = useState<boolean>(() => {
    if (value.lotRefText && matchedCatalogId == null) return true;
    return false;
  });

  // Once the catalog query resolves we may discover the initial lotRefText
  // actually matches a catalog entry — flip out of custom mode in that case
  // (one-shot per catalog change).
  useEffect(() => {
    if (catalog.length === 0) return;
    if (value.lotRefText && customMode) {
      const hit = catalog.find((c) => (c.code ?? "").toLowerCase() === value.lotRefText.toLowerCase());
      if (hit) {
        setCustomMode(false);
        onChange((prev) => ({ ...prev, lotCatalogId: hit.id, lotRefText: hit.code }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog.length]);

  const fetchNext = useCallback(async (lotRef: string) => {
    if (!lotRef.trim()) return;
    const params = new URLSearchParams({ lotRef });
    if (excludeDevisId) params.set("excludeDevisId", String(excludeDevisId));
    const res = await fetch(`/api/projects/${projectId}/devis/next-lot-number?${params}`, { credentials: "include" });
    if (!res.ok) return;
    const body: { nextLotSequence: number } = await res.json();
    const refKey = lotRef.trim().toUpperCase();
    // Cache the suggestion (keyed by ref) so the hint can be rendered
    // even after the user manually overrides the value, and the
    // "Reset to next" link knows what to restore.
    setSuggestion({ lotRef: refKey, nextLotSequence: body.nextLotSequence });
    // Functional update so we merge against the latest state — by the
    // time this resolves the user may have changed the description or
    // toggled the catalog selection, and a flat replace would clobber
    // those edits (notably `lotCatalogId`).
    onChange((prev) => {
      // Don't override a sequence the user typed manually while we were
      // fetching, and don't write a stale sequence onto a lot ref that
      // has since changed.
      if (prev.lotRefText.trim().toUpperCase() !== refKey) return prev;
      if (prev.lotSequence != null) return prev;
      return { ...prev, lotSequence: body.nextLotSequence };
    });
  }, [projectId, excludeDevisId, onChange]);

  // Auto-suggest the next sequence whenever a lot ref is supplied without
  // a sequence — covers the AI-prefilled draft-review case where the
  // lotRefText comes from the extraction (no user click on the catalog
  // dropdown / no blur on the custom input). The `autoFetchedRef` guard
  // ensures we issue the suggestion fetch exactly once per (lotRef)
  // change so manual overrides aren't clobbered.
  const autoFetchedRef = useRef<string | null>(null);
  useEffect(() => {
    const ref = value.lotRefText.trim();
    if (!ref) {
      autoFetchedRef.current = null;
      return;
    }
    if (value.lotSequence != null) return;
    if (autoFetchedRef.current === ref.toUpperCase()) return;
    autoFetchedRef.current = ref.toUpperCase();
    void fetchNext(ref);
  }, [value.lotRefText, value.lotSequence, fetchNext]);

  // Honour a server-suggested next sequence (e.g. after a 409 collision
  // the parent re-suggests via `forcedNextLotSequence`). Reuses the same
  // auto-fetch debouncing key so this counts as a fresh suggestion.
  useEffect(() => {
    if (forcedNextLotSequence == null) return;
    const refKey = value.lotRefText.trim().toUpperCase();
    onChange((prev) => ({ ...prev, lotSequence: forcedNextLotSequence }));
    autoFetchedRef.current = refKey || null;
    if (refKey) setSuggestion({ lotRef: refKey, nextLotSequence: forcedNextLotSequence });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forcedNextLotSequence]);

  const handleCatalogPick = (idStr: string) => {
    const id = Number(idStr);
    const entry = catalog.find((c) => c.id === id);
    if (!entry) return;
    // Reset the sequence so the auto-fetch effect re-runs against the
    // newly-picked lot — the in-flight fetch (if any) for the previous
    // lot is skipped via the `lotRefText` mismatch guard in `fetchNext`.
    onChange((prev) => ({ ...prev, lotCatalogId: id, lotRefText: entry.code, lotSequence: null }));
  };

  const handleToggleCustom = () => {
    const goingCustom = !customMode;
    setCustomMode(goingCustom);
    if (goingCustom) {
      onChange((prev) => ({ ...prev, lotCatalogId: null }));
    } else {
      onChange((prev) => ({ ...prev, lotCatalogId: null, lotRefText: "", lotSequence: null }));
    }
  };

  const handleCustomBlur = () => {
    if (customMode && value.lotRefText.trim()) {
      void fetchNext(value.lotRefText.trim());
    }
  };

  const errors = validateDevisCodeParts({
    lotRef: value.lotRefText,
    lotSequence: value.lotSequence ?? undefined,
    description: value.lotDescription,
  });
  const errorByField = (field: "lotRef" | "lotSequence" | "description") =>
    errors.find((e) => e.field === field)?.message;

  const previewReady = errors.length === 0;
  const preview = previewReady
    ? composeDevisCode({
        lotRef: value.lotRefText,
        lotSequence: value.lotSequence as number,
        description: value.lotDescription,
      })
    : "—";

  return (
    <div className="space-y-2 rounded border border-border/60 bg-muted/20 p-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <TechnicalLabel>Devis Code (structured)</TechnicalLabel>
        <button
          type="button"
          className="text-[9px] uppercase tracking-widest text-muted-foreground hover:text-foreground underline"
          onClick={handleToggleCustom}
          data-testid={`${testIdPrefix}-toggle-custom`}
        >
          {customMode ? "Pick from catalog" : "Use custom reference"}
        </button>
      </div>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-2">
        <div className="space-y-1">
          <span className="text-[9px] uppercase tracking-widest text-muted-foreground">Lot</span>
          {customMode ? (
            <Input
              value={value.lotRefText}
              onChange={(e) => {
                const v = e.target.value.slice(0, DEVIS_CODE_MAX_LOT_REF);
                // Reset sequence so the auto-fetch effect picks the
                // suggestion for the newly-typed lot ref.
                onChange((prev) => ({ ...prev, lotRefText: v, lotSequence: null }));
              }}
              onBlur={handleCustomBlur}
              placeholder="e.g. FD"
              maxLength={DEVIS_CODE_MAX_LOT_REF}
              className="text-[11px] uppercase"
              data-testid="select-lot-ref"
            />
          ) : (
            <Select
              value={matchedCatalogId != null ? String(matchedCatalogId) : ""}
              onValueChange={handleCatalogPick}
            >
              <SelectTrigger className="text-[11px]" data-testid="select-lot-ref">
                <SelectValue placeholder="Select lot…" />
              </SelectTrigger>
              <SelectContent>
                {sortedCatalog.map((c) => (
                  <SelectItem key={c.id} value={String(c.id)} className="text-[11px]">
                    <span className="font-mono font-bold">{c.code}</span>
                    <span className="text-muted-foreground"> · {formatLotDescription(c) || ""}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {errorByField("lotRef") && (
            <p className="text-[9px] text-rose-600" data-testid={`${testIdPrefix}-error-lot-ref`}>{errorByField("lotRef")}</p>
          )}
        </div>
        <div className="space-y-1">
          <span className="text-[9px] uppercase tracking-widest text-muted-foreground">Number</span>
          <Input
            type="number"
            min={1}
            value={value.lotSequence ?? ""}
            onChange={(e) => {
              const n = e.target.value === "" ? null : Number(e.target.value);
              onChange((prev) => ({ ...prev, lotSequence: n }));
            }}
            placeholder="auto"
            className="text-[11px]"
            title={
              suggestion && suggestion.lotRef === value.lotRefText.trim().toUpperCase()
                ? `Server suggested next free number: ${suggestion.nextLotSequence}`
                : undefined
            }
            data-testid="input-lot-number"
          />
          {(() => {
            // Only render the hint when the cached suggestion is for the
            // *current* lot ref — otherwise we'd be showing a stale number
            // for a different lot.
            if (!suggestion) return null;
            if (suggestion.lotRef !== value.lotRefText.trim().toUpperCase()) return null;
            const matches = value.lotSequence === suggestion.nextLotSequence;
            if (matches) {
              return (
                <p
                  className="text-[9px] text-muted-foreground"
                  data-testid={`${testIdPrefix}-next-hint`}
                >
                  next free: <span className="font-mono">{suggestion.nextLotSequence}</span>
                </p>
              );
            }
            return (
              <p className="text-[9px] text-muted-foreground">
                <button
                  type="button"
                  className="underline hover:text-foreground"
                  onClick={() => {
                    onChange((prev) => ({ ...prev, lotSequence: suggestion.nextLotSequence }));
                  }}
                  data-testid={`${testIdPrefix}-reset-to-next`}
                >
                  Reset to next: <span className="font-mono">{suggestion.nextLotSequence}</span>
                </button>
              </p>
            );
          })()}
          {errorByField("lotSequence") && (
            <p className="text-[9px] text-rose-600" data-testid={`${testIdPrefix}-error-lot-number`}>{errorByField("lotSequence")}</p>
          )}
        </div>
      </div>
      <div className="space-y-1">
        <span className="text-[9px] uppercase tracking-widest text-muted-foreground">Description</span>
        <Input
          value={value.lotDescription}
          onChange={(e) => {
            // Devis description is always uppercase by convention —
            // force the casing on every keystroke so both the initial
            // devis setup and the Edit References modal stay
            // consistent.
            const v = e.target.value.toUpperCase().slice(0, DEVIS_CODE_MAX_DESCRIPTION);
            onChange((prev) => ({ ...prev, lotDescription: v }));
          }}
          placeholder="e.g. HOUSE FACADE"
          maxLength={DEVIS_CODE_MAX_DESCRIPTION}
          className="text-[11px] uppercase"
          data-testid="input-lot-description"
        />
        {errorByField("description") && (
          <p className="text-[9px] text-rose-600" data-testid={`${testIdPrefix}-error-description`}>{errorByField("description")}</p>
        )}
      </div>
      <div className="flex items-baseline justify-between gap-2 border-t border-border/40 pt-1.5">
        <span className="text-[9px] uppercase tracking-widest text-muted-foreground">Preview</span>
        <span
          className={`text-[11px] font-mono ${previewReady ? "text-foreground font-semibold" : "text-muted-foreground italic"}`}
          data-testid="text-devis-code-preview"
        >
          {preview}
        </span>
      </div>
    </div>
  );
}

/** True when every part of a `LotCodeValue` is filled and well-formed. */
function isLotCodeValueComplete(v: LotCodeValue): v is LotCodeValue & { lotSequence: number } {
  return (
    !!v.lotRefText.trim() &&
    typeof v.lotSequence === "number" &&
    v.lotSequence >= 1 &&
    !!v.lotDescription.trim() &&
    validateDevisCodeParts({
      lotRef: v.lotRefText,
      lotSequence: v.lotSequence,
      description: v.lotDescription,
    }).length === 0
  );
}

/**
 * Build a `LotCodeValue` from an existing devis row.
 *
 * Reads ONLY the structured columns — legacy free-text `devisCode` values
 * are intentionally NOT reverse-parsed (Task #176 explicitly excludes
 * automated backfill). Legacy rows surface as an empty composer that the
 * architect must fill in deliberately, which then writes the structured
 * columns going forward.
 *
 * For freshly-created structured rows we also pull the description out
 * of `devisCode` (the third dot-segment) so the editor renders the
 * persisted text rather than a blank field.
 */
function lotCodeValueFromDevis(d: Pick<Devis, "devisCode" | "lotCatalogId" | "lotRefText" | "lotSequence">): LotCodeValue {
  if (d.lotRefText && d.lotSequence) {
    const parsed = tryParseDevisCode(d.devisCode);
    return {
      lotCatalogId: d.lotCatalogId ?? null,
      lotRefText: d.lotRefText,
      lotSequence: d.lotSequence,
      lotDescription: (parsed?.description ?? "").toUpperCase(),
    };
  }
  return { lotCatalogId: null, lotRefText: "", lotSequence: null, lotDescription: "" };
}

const avenantFormSchema = insertAvenantSchema.extend({
  descriptionFr: z.string().min(1, "Description is required"),
  amountHt: z.string().min(1, "Required"),
  amountTtc: z.string().min(1, "Required"),
});

const lineItemFormSchema = insertDevisLineItemSchema.extend({
  description: z.string().min(1, "Required"),
  quantity: z.string().min(1, "Required"),
  unitPriceHt: z.string().min(1, "Required"),
  totalHt: z.string().min(1, "Required"),
});

function InvoiceUploadDialog({
  devisId,
  projectId,
  open,
  onOpenChange,
}: {
  devisId: number;
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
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
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "invoices"] });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "invoices") });
      onOpenChange(false);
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
        toast({ title: "Invoice uploaded successfully", description: `${data.fileName} — ${fmt(ext.amountHt)} HT detected` });
      }
    },
    onError: (error: Error & { code?: string }) => {
      const title = getInvoiceUploadErrorTitle(error.code);
      toast({ title, description: error.message, variant: "destructive" });
    },
  });

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!uploadMutation.isPending) onOpenChange(o); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[16px] font-black uppercase tracking-tight">Upload Invoice PDF</DialogTitle>
          <DialogDescription className="text-[11px]">Upload the contractor's invoice for this devis. It is recorded against this devis; the system reads the amounts and details automatically.</DialogDescription>
        </DialogHeader>
        {uploadMutation.isPending ? (
          <div className="flex flex-col items-center justify-center py-8 gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-[#0B2545]" />
            <p className="text-[11px] text-muted-foreground text-center">Processing PDF... Extracting invoice details</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div
              className="border-2 border-dashed border-[#c1a27b]/40 rounded-2xl p-8 text-center cursor-pointer hover:border-[#c1a27b] hover:bg-[#c1a27b]/5 transition-all"
              onClick={() => fileRef.current?.click()}
              data-testid={`dropzone-invoice-upload-${devisId}`}
            >
              <Upload className="h-8 w-8 mx-auto mb-2 text-[#c1a27b]" />
              <p className="text-[12px] font-semibold text-foreground">Click to select invoice PDF</p>
              <p className="text-[10px] text-muted-foreground mt-1">PDF files only — the AI will extract invoice number, amounts, and date</p>
            </div>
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
              data-testid={`input-invoice-file-${devisId}`}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AvenantDialog({
  devisId,
  projectId,
  open,
  onOpenChange,
}: {
  devisId: number;
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const form = useForm<z.infer<typeof avenantFormSchema>>({
    resolver: zodResolver(avenantFormSchema),
    defaultValues: {
      devisId,
      avenantNumber: "",
      type: "pv",
      descriptionFr: "",
      descriptionUk: null,
      amountHt: "0.00",
      amountTtc: "0.00",
      dateSigned: null,
      status: "draft",
      pvmvRef: null,
    },
  });

  const defaultAvenantValues = {
    devisId,
    avenantNumber: "",
    type: "pv" as const,
    descriptionFr: "",
    descriptionUk: null,
    amountHt: "0.00",
    amountTtc: "0.00",
    dateSigned: null,
    status: "draft" as const,
    pvmvRef: null,
  };

  useEffect(() => {
    if (open) {
      form.reset(defaultAvenantValues);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const createMutation = useMutation({
    mutationFn: async (data: z.infer<typeof avenantFormSchema>) => {
      const res = await apiRequest("POST", `/api/devis/${devisId}/avenants`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "avenants"] });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      onOpenChange(false);
      form.reset(defaultAvenantValues);
      toast({ title: "Avenant created successfully" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[16px] font-black uppercase tracking-tight">New Avenant</DialogTitle>
          <DialogDescription className="text-[11px]">Add a plus-value or moins-value variation</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit((d) => createMutation.mutate(d))} className="space-y-4">
            <FormField control={form.control} name="type" render={({ field }) => (
              <FormItem>
                <FormLabel><TechnicalLabel>Type</TechnicalLabel></FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl><SelectTrigger data-testid="select-avenant-type"><SelectValue /></SelectTrigger></FormControl>
                  <SelectContent>
                    <SelectItem value="pv">Plus-value (PV)</SelectItem>
                    <SelectItem value="mv">Moins-value (MV)</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="descriptionFr" render={({ field }) => (
              <FormItem>
                <FormLabel><TechnicalLabel>Description</TechnicalLabel></FormLabel>
                <FormControl><Textarea {...field} className="resize-none" data-testid="input-avenant-desc" /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
            <div className="grid grid-cols-2 gap-4">
              <FormField control={form.control} name="amountHt" render={({ field }) => (
                <FormItem>
                  <FormLabel><TechnicalLabel>Amount HT</TechnicalLabel></FormLabel>
                  <FormControl><Input {...field} type="number" step="0.01" data-testid="input-avenant-ht" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="amountTtc" render={({ field }) => (
                <FormItem>
                  <FormLabel><TechnicalLabel>Amount TTC</TechnicalLabel></FormLabel>
                  <FormControl><Input {...field} type="number" step="0.01" data-testid="input-avenant-ttc" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </div>
            <TvaDerivedHint
              amountHt={form.watch("amountHt")}
              amountTtc={form.watch("amountTtc")}
              testId="text-avenant-tva-derived"
            />
            <Button type="submit" className="w-full" disabled={createMutation.isPending} data-testid="button-submit-avenant">
              <span className="text-[9px] font-bold uppercase tracking-widest">
                {createMutation.isPending ? "Creating..." : "Create Avenant"}
              </span>
            </Button>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

interface DevisRowProps {
  replacementHistory: ReplacementHistoryEntry[];
  nextActions: QuotationNextActionsController;
  onExpandForAction: () => void;
  bulkSelection?: BulkDocumentsSelection;
  d: Devis;
  projectId: string;
  contractors: Contractor[];
  lots: Lot[];
  isArchived: boolean;
  expanded: boolean;
  openChecks: number;
  readiness?: DevisReadiness;
  onToggle: () => void;
  onEditRefs: (d: Devis) => void;
  onReviewDraft: (d: Devis) => void;
  onGoToIntake: () => void;
  onCreateCertificat?: (context: { contractorId: number; devisId: number }) => void;
  /** Task #593 — another non-void, non-superseded devis in the project sharing this devis' normalized reference. */
  sameRefPeer?: Devis | null;
}

/**
 * Task #215 — compact "Acompte" status pill rendered inline on the
 * devis row when the deposit gate is active. Shows the lifecycle
 * state and exposes a one-click "Mark paid" action for an invoice-linked
 * deposit. The full spec/override edit
 * lives in EditDevisRefsDialog; this badge is the at-a-glance signal
 * + the most common ops action.
 */
function AcompteBadge({ devis }: { devis: Devis }) {
  const { toast } = useToast();
  const state = devis.acompteState ?? "none";
  const blocking = state === "pending" || state === "invoiced";
  // A C1 is not proof of payment. The broad action is invoice-only; deposits
  // without a supplier invoice use the explicit audited confirmation flow or
  // certificat-ledger reconciliation.
  // Query runs for every state where a live acompte certificat may exist
  // (pending: cert just created, paid/applied: deposit marked paid via cert).
  // Generation is pending-only; mark-paid is invoice-linked only.
  const { data: projectCerts } = useQuery<Array<{ id: number; acompteDevisId?: number | null; status?: string; certificateRef?: string }>>({
    queryKey: projectScopedKey(devis.projectId, "certificats"),
    enabled: state === "pending" || state === "paid" || state === "applied",
  });
  const liveAcompteCert = (projectCerts ?? []).find(
    (c) => c.acompteDevisId === devis.id && c.status !== "superseded",
  );
  const hasLiveAcompteCert = !!liveAcompteCert;
  const canMarkPaid = state === "invoiced";
  // Deposit certificate generation, only on a client-signed devis
  // whose deposit is still pending.
  const canGenerateCert = state === "pending" && devis.signOffStage === "client_signed_off";
  const tone =
    state === "paid" || state === "applied"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : blocking
        ? "bg-amber-50 text-amber-800 border-amber-200"
        : "bg-muted text-muted-foreground border-border";
  const label =
    devis.acomptePercent
      ? `Acompte ${Number(devis.acomptePercent).toLocaleString("fr-FR")}%`
      : devis.acompteAmountHt
        ? `Acompte ${Number(devis.acompteAmountHt).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
        : "Acompte";

  const generateCert = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/devis/${devis.id}/acompte/generate-certificat`, {});
      return res.json();
    },
    onSuccess: (cert: { id?: number; certificateRef?: string }) => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(devis.projectId, "devis") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(devis.projectId, "certificats") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(devis.projectId, "financial-summary") });
      const certUrl = cert.id
        ? `/certificats?projectId=${devis.projectId}&certificatId=${cert.id}`
        : `/certificats?projectId=${devis.projectId}`;
      toast({
        title: "Certificat d'acompte créé",
        description: cert.certificateRef
          ? `${cert.certificateRef} — brouillon, sans facture fournisseur. Le paiement sera rapproché du registre du certificat ou confirmé avec une preuve auditable.`
          : "Certificat d'acompte créé sans facture fournisseur. Le certificat seul ne prouve pas le paiement.",
        action: (
          <ToastAction altText="Voir le certificat" onClick={() => { window.location.href = certUrl; }}>
            Voir →
          </ToastAction>
        ),
      });
    },
    onError: (err: Error) => {
      toast({ title: "Échec", description: err.message, variant: "destructive" });
    },
  });

  const markPaid = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/devis/${devis.id}/acompte/mark-paid`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(devis.projectId, "devis") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(devis.projectId, "certificats") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(devis.projectId, "financial-summary") });
      toast({ title: "Acompte marqué payé" });
    },
    onError: (err: Error) => {
      toast({ title: "Échec", description: err.message, variant: "destructive" });
    },
  });

  return (
    <>
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${tone}`}
      data-testid={`badge-acompte-${devis.id}`}
      onClick={(e) => e.stopPropagation()}
    >
      <span data-testid={`text-acompte-state-${devis.id}`}>{label} · {state}</span>
      {liveAcompteCert && (
        <a
          href={`/certificats?projectId=${devis.projectId}&certificatId=${liveAcompteCert.id}`}
          className="rounded bg-white/60 px-1 text-[10px] font-bold hover:bg-white"
          onClick={(e) => e.stopPropagation()}
          title={`Voir le certificat d'acompte${liveAcompteCert.certificateRef ? ` ${liveAcompteCert.certificateRef}` : ""}`}
          data-testid={`link-acompte-cert-view-${devis.id}`}
        >
          {liveAcompteCert.certificateRef ?? "Voir certificat"} →
        </a>
      )}
      {canMarkPaid && (
        <button
          type="button"
          className="rounded bg-white/60 px-1 text-[10px] font-bold hover:bg-white"
          onClick={(e) => { e.stopPropagation(); markPaid.mutate(); }}
          disabled={markPaid.isPending}
          title="Marquer payé depuis la date de paiement enregistrée sur la facture d'acompte liée"
          data-testid={`button-acompte-mark-paid-${devis.id}`}
        >
          {markPaid.isPending ? "…" : "Payé"}
        </button>
      )}
    </span>
    {canGenerateCert && !hasLiveAcompteCert && (
      <GenerateDepositCertificateButton
        devisId={devis.id}
        quotation={[devis.devisCode, devis.devisNumber].filter(Boolean).join(" · ")}
        deposit={label}
        onConfirm={() => generateCert.mutateAsync()}
      />
    )}
    </>
  );
}

function FeeOverrideBadge({ devis }: { devis: Devis }) {
  if (devis.feePercentageOverride == null) return null;
  const pct = Number(devis.feePercentageOverride);
  if (!Number.isFinite(pct)) return null;
  const isZero = pct === 0;
  const tone = isZero
    ? "border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
    : "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300";
  const label = isZero ? "No commission" : `Commission ${pct}%`;
  const title = isZero
    ? "This devis carries no architect commission (override = 0%). Project default does not apply."
    : `Per-devis commission override (${pct}%) — overrides the project default for this devis only.`;
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${tone}`}
      data-testid={`badge-fee-override-${devis.id}`}
      title={title}
      onClick={(e) => e.stopPropagation()}
    >
      {label}
    </span>
  );
}

/**
 * Task #374 — at-a-glance readiness payload returned by the batch
 * GET /api/projects/:projectId/devis-readiness endpoint (one call per
 * list render, keyed by devis id).
 */
interface DevisReadiness {
  devisId: number;
  stage: string;
  invoicingMode: string;
  translationStatus: string;
  openContractorChecks: number;
  openClientChecks: number;
  envelopeStatus: string | null;
  signature: string;
  sent: boolean;
  readyToSend: boolean;
  blockers: string[];
  insuranceOk: boolean;
  insuranceOverridden: boolean;
  insuranceReason: string | null;
}

type StepTone = "navy" | "emerald" | "green" | "amber" | "red" | "muted";

const STEP_TONE_CLASSES: Record<StepTone, string> = {
  navy: "border-[#0B2545]/25 bg-[#0B2545]/5 text-[#0B2545] dark:text-blue-300",
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400",
  // Task #387 — "checked internally" confirmation: a lighter green than
  // `emerald` (Approved) so the internal check reads as a positive step
  // that is NOT yet full approval.
  green: "border-green-300 bg-green-100 text-green-800 dark:border-green-800 dark:bg-green-950/40 dark:text-green-300",
  amber: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  red: "border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400",
  muted: "border-border bg-muted/50 text-muted-foreground",
};

function ReadinessStep({ name, value, tone, testid, tooltip, icon }: {
  name: string;
  value: string;
  tone: StepTone;
  testid: string;
  tooltip?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  const chip = (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 ${STEP_TONE_CLASSES[tone]} ${tooltip ? "cursor-help" : ""}`}
      data-testid={testid}
    >
      <span className="text-[8px] font-bold uppercase tracking-widest opacity-60">{name}</span>
      {icon}
      <span className="text-[10px] font-semibold">{value}</span>
    </span>
  );
  if (!tooltip) return chip;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{chip}</TooltipTrigger>
      <TooltipContent side="top" className="max-w-[320px] text-[11px] leading-snug">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

const REVIEW_STAGE_LABELS: Record<string, string> = {
  received: "Received",
  checked_internal: "Internal check",
  client_review_in_progress: "Client review",
  client_agreed: "Client agreed",
  client_rejected: "Rejected",
  void: "Void",
};

/**
 * Task #374 — 4-step readiness strip (Review · Translation · Ready ·
 * Signature) rendered under the title/contractor line of every collapsed
 * devis card. Fed by ONE project-level batch query.
 */
function ReadinessStrip({ d, r, onOpen }: { d: Devis; r: DevisReadiness; onOpen: () => void }) {
  // Review step
  let review: { value: string; tone: StepTone; icon?: React.ReactNode };
  if (r.openContractorChecks > 0) {
    review = {
      value: r.openContractorChecks === 1 ? "1 check" : `${r.openContractorChecks} checks`,
      tone: "amber",
    };
  } else if (
    r.stage === "approved_for_signing" ||
    r.stage === "sent_to_client" ||
    r.stage === "client_signed_off"
  ) {
    review = { value: "Approved", tone: "emerald" };
  } else if (r.stage === "checked_internal") {
    // Task #387 — architects read the navy "Internal check" chip as "the
    // change didn't save". Confirm the completed internal check in green
    // with a check mark, visually distinct from the later "Approved".
    review = {
      value: "Checked internally",
      tone: "green",
      icon: <Check size={10} className="shrink-0" aria-hidden />,
    };
  } else if (r.stage === "client_rejected" || r.stage === "void") {
    review = { value: REVIEW_STAGE_LABELS[r.stage], tone: r.stage === "void" ? "muted" : "red" };
  } else {
    review = { value: REVIEW_STAGE_LABELS[r.stage] ?? r.stage, tone: "navy" };
  }

  // Translation step — a translated PDF is required for BOTH invoicing
  // modes at send time (the envelope PDF is the translation); mode B
  // additionally requires it finalised, so a mode A draft shows emerald.
  let translation: { value: string; tone: StepTone };
  const isModeA = r.invoicingMode === "mode_a";
  switch (r.translationStatus) {
    case "missing": translation = { value: "Missing", tone: "muted" }; break;
    case "pending":
    case "processing": translation = { value: "Generating", tone: "navy" }; break;
    case "draft":
    case "edited": translation = { value: "Draft", tone: isModeA ? "emerald" : "amber" }; break;
    case "finalised": translation = { value: "Approved", tone: "emerald" }; break;
    case "failed": translation = { value: "Failed", tone: "red" }; break;
    default: translation = { value: r.translationStatus, tone: "muted" };
  }

  // Ready step
  let ready: { value: string; tone: StepTone; tooltip?: React.ReactNode };
  if (r.readyToSend) {
    ready = { value: "Ready to send", tone: "emerald" };
  } else if (r.sent) {
    ready = { value: "Sent", tone: "muted" };
  } else {
    ready = {
      value: "Blocked",
      tone: "amber",
      tooltip: (
        <div>
          <span className="font-semibold">Not ready to send:</span>
          <ul className="mt-1 list-disc pl-4 space-y-0.5">
            {r.blockers.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </div>
      ),
    };
  }

  // Signature step
  const SIGNATURE_LABELS: Record<string, { value: string; tone: StepTone }> = {
    not_sent: { value: "Not sent", tone: "muted" },
    sent: { value: "Sent", tone: "navy" },
    viewed: { value: "Viewed", tone: "navy" },
    queried: { value: "Queried", tone: "amber" },
    signed: { value: "Signed", tone: "emerald" },
    declined: { value: "Declined", tone: "red" },
    expired: { value: "Expired", tone: "red" },
    void: { value: "Void", tone: "red" },
  };
  const signature = SIGNATURE_LABELS[r.signature] ?? { value: r.signature, tone: "muted" as StepTone };

  return (
    <TooltipProvider delayDuration={200}>
      <div
        className="mt-1.5 flex items-center gap-1 flex-wrap"
        data-testid={`readiness-strip-${d.id}`}
        onClick={(e) => e.stopPropagation()}
      >
        <ReadinessStep name="Review" value={review.value} tone={review.tone} icon={review.icon} testid={`readiness-review-${d.id}`} />
        <ChevronRight size={10} className="text-muted-foreground/50 shrink-0" aria-hidden />
        <ReadinessStep name="Translation" value={translation.value} tone={translation.tone} testid={`readiness-translation-${d.id}`} />
        <ChevronRight size={10} className="text-muted-foreground/50 shrink-0" aria-hidden />
        {r.blockers.length && !r.sent ? <Popover>
          <PopoverTrigger asChild><button type="button" className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800" data-testid={`readiness-ready-${d.id}`}>Ready · Blocked</button></PopoverTrigger>
          <PopoverContent className="max-w-[360px] space-y-2">
            <p className="text-xs font-semibold">Before sending for signature</p>
            <RequirementList requirements={readinessRequirements(r.blockers, d.id, d.projectId).map(requirement => ({
              ...requirement, onResolve: requirement.onResolve ? () => {
                onOpen();
                requestAnimationFrame(() => requestAnimationFrame(() => requirement.onResolve?.()));
              } : undefined,
            }))} />
          </PopoverContent>
        </Popover> : <ReadinessStep name="Ready" value={ready.value} tone={ready.tone} testid={`readiness-ready-${d.id}`} tooltip={ready.tooltip} />}
        <ChevronRight size={10} className="text-muted-foreground/50 shrink-0" aria-hidden />
        <ReadinessStep name="Signature" value={signature.value} tone={signature.tone} testid={`readiness-signature-${d.id}`} />
      </div>
    </TooltipProvider>
  );
}

function DevisRow({ d, projectId, contractors, lots, isArchived, expanded, openChecks, readiness, onToggle, onEditRefs, onReviewDraft, onGoToIntake, onCreateCertificat, sameRefPeer, bulkSelection, nextActions, onExpandForAction, replacementHistory }: DevisRowProps) {
  const { data: noteCounts } = useDocumentNoteCounts(projectId);
  const { toast } = useToast();
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [avenantOpen, setAvenantOpen] = useState(false);
  const [pdfPopoutOpen, setPdfPopoutOpen] = useState(false);
  const [reopenConfirmOpen, setReopenConfirmOpen] = useState(false);
  const [markReplacedOpen, setMarkReplacedOpen] = useState(false);
  const isVoid = d.status === "void";
  const hasPdf = !!d.pdfStorageKey;

  // Task #346 — reopen a confirmed (pending) devis for another review
  // round. On success the review panel opens with the current values.
  const reopenMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/devis/${d.id}/reopen`);
      return res.json();
    },
    onSuccess: (data: { devis?: Devis }) => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      toast({ title: "Draft reopened", description: "The devis is back in Draft — review and confirm it again when ready." });
      setReopenConfirmOpen(false);
      if (data?.devis) onReviewDraft(data.devis);
    },
    onError: (error: Error) => {
      setReopenConfirmOpen(false);
      toast({ title: "Cannot reopen", description: error.message, variant: "destructive" });
    },
  });

  const isReplaced = isReplacedQuotation(d);
  const replacementBlock = replacementBlockedReason(d, isArchived);

  return (
    <div className="quotation-list-entry">
      {sameRefPeer && !isReplaced && !isVoid && !isArchived && (
        <div
          className="quotation-list-notice mb-2 flex items-center justify-between gap-2 flex-wrap rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3"
          data-testid={`banner-same-ref-${d.id}`}
        >
          <span className="text-[11px] text-amber-800 dark:text-amber-300">
            Same reference as <span className="font-semibold">{sameRefPeer.devisCode}</span>
            {sameRefPeer.devisNumber ? ` (N° ${sameRefPeer.devisNumber})` : ""} — possible revision.
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-6 px-2 text-[10px]"
            onClick={(e) => { e.stopPropagation(); setMarkReplacedOpen(true); }}
            data-testid={`button-mark-replaced-${d.id}`}
          >
            Replace quotation
          </Button>
        </div>
      )}
      <LuxuryCard
        data-testid={`card-devis-${d.id}`}
        className={devisCardClassName(d, expanded)}
      >
        <div
          className={`grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 cursor-pointer ${isVoid ? "opacity-50" : ""}`}
          onClick={onToggle}
          data-testid={`row-devis-toggle-${d.id}`}
        >
          <div className="grid grid-cols-[2.25rem_0.875rem_minmax(0,1fr)] items-start gap-3 min-w-0">
            <div className="-mt-2">
            {bulkSelection && <BulkDocumentCheckbox selection={bulkSelection} id={d.id} name={d.devisCode} eligible={!isReplaced && canBulkVoidDevis(d, isArchived)} />}
            </div>
            <div className="pt-1" aria-hidden="true">
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[16px] leading-6 font-black text-[#0B2545] tracking-tight break-words min-w-0" data-testid={`text-devis-code-${d.id}`}>{d.devisCode}</span>
                {d.devisNumber && <span className="text-[11px] text-muted-foreground" data-testid={`text-devis-number-${d.id}`}>N° {d.devisNumber}</span>}
                {d.ref2 && <span className="text-[11px] text-muted-foreground" data-testid={`text-devis-ref2-${d.id}`}>Ref {d.ref2}</span>}
                {!isVoid && !isArchived && (
                  <button
                    type="button"
                    className="p-0.5 text-muted-foreground hover:text-[#0B2545] transition-colors"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditRefs(d);
                    }}
                    title="Edit contractor, devis code & references"
                    data-testid={`button-edit-devis-refs-${d.id}`}
                  >
                    <Pencil size={11} />
                  </button>
                )}
                {d.acompteRequired && d.acompteState !== "none" && (
                  <AcompteBadge devis={d} />
                )}
                {!isArchived && unappliedExtractedDeposit(d) && (
                  <button
                    type="button"
                    className="inline-flex items-center gap-0.5 rounded bg-amber-100 dark:bg-amber-900/40 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-widest text-amber-700 dark:text-amber-400 hover:bg-amber-200"
                    title={`The PDF asks for a deposit${unappliedExtractedDeposit(d)?.wording ? `: “${unappliedExtractedDeposit(d)?.wording}”` : ""}. It is not set up on this quotation, so certificate creation won't offer it. Click to set it up.`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditRefs(d);
                    }}
                    data-testid={`badge-deposit-not-set-up-${d.id}`}
                  >
                    <AlertTriangle size={9} />
                    Deposit not set up
                  </button>
                )}
                <FeeOverrideBadge devis={d} />
                <ContractorCopyCardStatus devisId={d.id} projectId={d.projectId} isArchived={isArchived}
                  inactive={isVoid || isReplaced}
                  isSigned={d.signOffStage === "client_signed_off" || d.archisignEnvelopeStatus === "signed"
                    || d.status === "signed" || (d.signedOffVia === "manual_upload" && !!d.manualSignoffAt)} />
              </div>
              <p className="text-[12px] text-foreground mt-0.5 truncate">{d.descriptionFr}</p>
              <span className="text-[10px] text-muted-foreground">
                {contractors.find((c) => c.id === d.contractorId)?.name ?? `#${d.contractorId}`}
              </span>
              {readiness && !isVoid && <ReadinessStrip d={d} r={readiness} onOpen={() => { if (!expanded) onToggle(); }} />}
            </div>
          </div>
          <div className="ml-[4.625rem] sm:ml-0 sm:col-start-2 sm:row-start-1 sm:min-w-[10rem] sm:pl-4 sm:border-l-2 border-[#0B2545]/20 sm:text-right tabular-nums">
            <div className="flex items-center gap-3 sm:justify-end">
              <DocumentNotesButton
                kind="devis"
                subjectId={d.id}
                projectId={projectId}
                title={`${d.devisCode}${d.devisNumber ? ` · N° ${d.devisNumber}` : ""}`}
                count={noteCounts?.devis[d.id] ?? 0}
                legacyNote={d.notes}
              />
              <div className="text-[18px] font-black tracking-tight leading-none text-[#0B2545]" data-testid={`text-devis-ttc-${d.id}`}>
                {quotationAmountsUnavailable(d) ? <span className="text-sm">Figures unavailable</span> : <Amount value={parseFloat(d.amountTtc)} denomination="TTC" />}
              </div>
            </div>
            <span className="text-[10px] text-muted-foreground" data-testid={`text-devis-ht-${d.id}`}>
              {quotationAmountsUnavailable(d) ? "Re-extract or review the original PDF" : <Amount value={parseFloat(d.amountHt)} denomination="HT" />}
            </span>
          </div>
          <TooltipProvider delayDuration={200}>
            <div className="sm:col-span-2 min-w-0 ml-[4.625rem] flex items-start gap-3 flex-wrap border-t border-border/50 pt-3" data-testid={`row-devis-actions-${d.id}`} onClick={event => event.stopPropagation()}>
              <div className="min-w-0 max-w-full sm:max-w-[19rem]" onClick={event => event.stopPropagation()}>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="border-[#0B2545]/40 font-semibold text-[#0B2545]"
                  onClick={event => { event.stopPropagation(); setMarkReplacedOpen(true); }}
                  data-testid={`button-replace-quotation-${d.id}`}
                  disabled={!!replacementBlock}
                  aria-describedby={replacementBlock ? `replacement-block-${d.id}` : undefined}
                >
                  Replace quotation
                </Button>
                {replacementBlock && <p id={`replacement-block-${d.id}`} className="mt-1 text-[10px] text-muted-foreground">{replacementBlock}</p>}
              </div>
              {!isVoid && (
                <AddInvoiceButton devisId={d.id} isModeB={d.invoicingMode === "mode_b"} isArchived={isArchived} onInvoice={() => setInvoiceOpen(true)} />
              )}
              {nextActionEligible(d, isArchived) && <QuotationNextActionFlag devisId={d.id} projectId={projectId} controller={nextActions} onExpand={onExpandForAction} />}
              <div className="flex w-full min-w-0 flex-col gap-3 md:flex-row md:items-start" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
                <ProjectSharePublishControl projectId={projectId} devisId={d.id} quotation={d} isArchived={isArchived} />
                <div className="min-w-0 border-l-2 border-[#c1a27b]/30 pl-3">
                  <ClientBudgetControls projectId={projectId} devisId={d.id} isArchived={isArchived} />
                </div>
              </div>
              {/* Compact toolbar: status + mode + advisory + actions, with hairline dividers */}
              <div className="flex items-center gap-2 min-[900px]:gap-2.5 flex-wrap min-w-0 sm:ml-auto">
                {/* Task #374 — the generic PENDING chip is de-emphasised now
                    that the readiness strip carries the real state; keep the
                    badge for meaningful statuses (draft/void/…). */}
                {d.status === "pending" && readiness ? null : <StatusBadge status={d.status} />}
                {isReplaced && (
                  <span data-testid={`badge-devis-replaced-${d.id}`}>
                    <Badge variant="outline">Replaced—not current</Badge>
                  </span>
                )}

                <span className="hidden min-[900px]:block h-4 w-px bg-border" aria-hidden />

                <Tooltip>
                  <TooltipTrigger asChild>
                    <div
                      className="hidden min-[900px]:flex items-center gap-1.5 cursor-help"
                      data-testid={`badge-invoicing-mode-${d.id}`}
                    >
                      <TechnicalLabel>Mode</TechnicalLabel>
                      <span className="text-[11px] font-semibold text-foreground">
                        {d.invoicingMode === "mode_a" ? "A" : "B"}
                      </span>
                    </div>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-[280px] text-[11px] leading-snug">
                    {d.invoicingMode === "mode_a" ? (
                      <>
                        <span className="font-semibold">Mode A — Tick-off</span>
                        <br />
                        Each line item is billed in full once it's marked
                        complete. Use this when work is delivered as discrete
                        units (e.g. fixed deliverables).
                      </>
                    ) : (
                      <>
                        <span className="font-semibold">Mode B — % completion</span>
                        <br />
                        Each line is billed by the percentage of work done so
                        far (line total × % complete). Use this for ongoing
                        work measured progressively (e.g. m², m³, hours).
                      </>
                    )}
                  </TooltipContent>
                </Tooltip>

                <span className="hidden min-[900px]:block h-4 w-px bg-border empty:hidden" aria-hidden />

                <div className="empty:hidden">
                  <AdvisoryBadge subject={{ type: "devis", id: d.id }} />
                </div>

                {openChecks > 0 ? (
                  <span
                    className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[9px] font-bold uppercase tracking-widest"
                    title={`${openChecks} question(s) en cours avec l'entreprise`}
                    data-testid={`badge-checking-${d.id}`}
                  >
                    Checking · {openChecks}
                  </span>
                ) : null}

                <span className="hidden min-[900px]:block h-4 w-px bg-border" aria-hidden />

                {/* Icon-only action cluster */}
                <div className="flex items-center gap-1 flex-wrap">
                  <SignedPdfQuickLink devisId={d.id} available={!!d.signedPdfStorageKey}
                    signed={d.signOffStage === "client_signed_off" || d.archisignEnvelopeStatus === "signed"
                      || d.status === "signed" || (d.signedOffVia === "manual_upload" && !!d.manualSignoffAt)} />
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-8 w-8 border-2 border-red-600 bg-red-50 text-red-700 hover:bg-red-100 hover:text-red-800"
                          disabled={!hasPdf}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (hasPdf) setPdfPopoutOpen(true);
                          }}
                          data-testid={`button-view-pdf-${d.id}`}
                          aria-label="View PDF"
                        >
                          <FileText size={13} />
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="text-[10px]">
                      {hasPdf ? "View PDF" : "No PDF on file"}
                    </TooltipContent>
                  </Tooltip>
                  {!isVoid ? (
                    <>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8"
                            disabled={isArchived}
                            onClick={(e) => {
                              e.stopPropagation();
                              setAvenantOpen(true);
                            }}
                            data-testid={`button-quick-add-avenant-${d.id}`}
                            aria-label="Ajouter un avenant"
                          >
                            <FilePlus2 size={13} />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="text-[10px]">Ajouter un avenant</TooltipContent>
                      </Tooltip>
                    </>
                  ) : null}
                  {d.status === "draft" ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-8 w-8"
                          onClick={(e) => {
                            e.stopPropagation();
                            onReviewDraft(d);
                          }}
                          disabled={isArchived}
                          data-testid={`button-review-draft-${d.id}`}
                          aria-label="Review draft"
                        >
                          <ShieldAlert size={13} />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="text-[10px]">Review draft</TooltipContent>
                    </Tooltip>
                  ) : null}
                  {d.status === "pending" ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-8 w-8"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReopenConfirmOpen(true);
                          }}
                          disabled={isArchived}
                          data-testid={`button-reopen-review-${d.id}`}
                          aria-label="Reopen review"
                        >
                          <RefreshCw size={13} />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="text-[10px]">Reopen review</TooltipContent>
                    </Tooltip>
                  ) : null}
                </div>
              </div>

            </div>
          </TooltipProvider>
        </div>
      </LuxuryCard>

      <QuotationReplacementHistory entries={replacementHistory} devisId={d.id} projectId={projectId} />
      <VisitedDetail open={expanded} onReveal={onToggle}>
        <DevisDetailInline
          devis={d}
          projectId={projectId}
          contractors={contractors}
          lots={lots}
          isArchived={isArchived}
          onOpenInvoiceUpload={() => setInvoiceOpen(true)}
          onOpenAvenantDialog={() => setAvenantOpen(true)}
          onOpenPdfPopout={() => {
            if (hasPdf) setPdfPopoutOpen(true);
          }}
          hasPdf={hasPdf}
           onCreateCertificat={onCreateCertificat}
        />
      </VisitedDetail>

      {markReplacedOpen && <ReplaceQuotationDialog
        devisId={d.id}
        projectId={projectId}
        localBlockedReason={replacementBlock}
        onClose={() => setMarkReplacedOpen(false)}
      />}
      <AlertDialog open={reopenConfirmOpen} onOpenChange={setReopenConfirmOpen}>
        <AlertDialogContent data-testid={`dialog-reopen-review-${d.id}`}>
          <AlertDialogHeader>
            <AlertDialogTitle>Reopen this devis for review?</AlertDialogTitle>
            <AlertDialogDescription>
              {d.devisCode} will move back to Draft so you can amend the extracted values and confirm again.
              Your current values are preserved. Reopening is refused if invoices or situations already
              reference this devis, or if the sign-off workflow has started.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid={`button-reopen-cancel-${d.id}`}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                reopenMutation.mutate();
              }}
              disabled={reopenMutation.isPending}
              data-testid={`button-reopen-confirm-${d.id}`}
            >
              {reopenMutation.isPending ? "Reopening..." : "Reopen review"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <InvoiceUploadDialog devisId={d.id} projectId={projectId} open={invoiceOpen} onOpenChange={setInvoiceOpen} />
      <AvenantDialog devisId={d.id} projectId={projectId} open={avenantOpen} onOpenChange={setAvenantOpen} />
      {pdfPopoutOpen && (
        <PdfPopoutViewer
          devisId={d.id}
          devisCode={d.devisCode}
          hasOriginal={hasPdf}
          preferOriginal={isReplaced}
          onClose={() => setPdfPopoutOpen(false)}
        />
      )}
    </div>
  );
}

interface DevisTabProps {
  projectId: string;
  contractors: Contractor[];
  lots: Lot[];
  isArchived?: boolean;
  initialExpandedDevisId?: number | null;
  initialFocusedCheckId?: number | null;
  onGoToIntake: () => void;
  onCreateCertificat?: (context: { contractorId: number; devisId: number }) => void;
}

export function DevisTab({
  projectId,
  contractors,
  lots,
  isArchived = false,
  initialExpandedDevisId = null,
  initialFocusedCheckId = null,
  onGoToIntake,
  onCreateCertificat,
}: DevisTabProps) {
  const { toast } = useToast();
  const [expandedDevis, setExpandedDevis] = useState<number | null>(initialExpandedDevisId);
  const nextActionsQuery = useQuotationNextActions(projectId, !isArchived);
  const replacementHistory = useQuotationReplacementHistory(projectId);
  const [actionNeededOnly, setActionNeededOnly] = useState(false);
  useEffect(() => { setActionNeededOnly(false); }, [projectId, isArchived]);

  useEffect(() => {
    if (initialExpandedDevisId) setExpandedDevis(initialExpandedDevisId);
  }, [initialExpandedDevisId]);

  useEffect(() => {
    if (!initialFocusedCheckId) return;
    let cancelled = false;
    let attempts = 0;
    const tryScroll = () => {
      if (cancelled) return;
      window.dispatchEvent(new CustomEvent("architrak:workflow-jump", { detail: { devisId: initialExpandedDevisId, group: "send" } }));
      const el = document.querySelector(
        `[data-testid="check-${initialFocusedCheckId}"]`,
      );
      if (el) {
        (el as HTMLElement).setAttribute("tabindex", "-1");
        (el as HTMLElement).focus({ preventScroll: true });
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        (el as HTMLElement).classList.add("ring-2", "ring-amber-400");
        window.setTimeout(() => {
          (el as HTMLElement).classList.remove("ring-2", "ring-amber-400");
        }, 2500);
        return;
      }
      attempts += 1;
      if (attempts < 25) window.setTimeout(tryScroll, 200);
    };
    tryScroll();
    return () => {
      cancelled = true;
    };
  }, [initialFocusedCheckId, initialExpandedDevisId]);
  const [uploading, setUploading] = useState(false);
  const [showVoid, setShowVoid] = useState(false);
  const [draftReviewData, setDraftReviewData] = useState<{
    devisId: number;
    extraction: any;
    validation: any;
    devis: any;
  } | null>(null);
  const [editRefsFor, setEditRefsFor] = useState<Devis | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: devisList, isLoading, dataUpdatedAt: devisUpdatedAt } = useQuery<Devis[]>({
    queryKey: projectScopedKey(projectId, "devis"),
  });
  const nextActions = {
    ...nextActionsQuery,
    unknown: nextActionsQuery.unknown || !devisList || devisList.some(d =>
      nextActionEligible(d, isArchived) && !nextActionsQuery.data?.quotations[d.id]),
  };
  useEffect(() => {
    if (initialExpandedDevisId && devisList?.some(d => d.id === initialExpandedDevisId && d.status === "void")) setShowVoid(true);
  }, [initialExpandedDevisId, devisList]);
  useQuotationOpeningScroll(
    projectId,
    initialExpandedDevisId,
    !replacementHistory.isPending && expandedDevis === initialExpandedDevisId && !!devisList?.some(d =>
      d.id === initialExpandedDevisId && (d.status !== "void" || showVoid)),
    initialFocusedCheckId,
  );
  const { data: openChecksByDevis = {}, dataUpdatedAt: checksUpdatedAt } = useQuery<Record<number, number>>({
    queryKey: projectScopedKey(projectId, "devis-checks", "open-counts"),
  });
  // Task #374 — ONE batch readiness call for the whole list (never per-card).
  const { data: readinessByDevis = {} } = useQuery<Record<number, DevisReadiness>>({
    queryKey: projectScopedKey(projectId, "devis-readiness"),
  });
  // staleTime is Infinity app-wide, so the readiness strip must be re-derived
  // whenever the inputs it summarises change. Rather than chasing every
  // mutation site, piggy-back on the two queries those mutations already
  // invalidate: any post-mount refetch of the devis list or the open-checks
  // counts marks readiness stale too.
  const readinessDepsRef = useRef<{ devis: number; checks: number } | null>(null);
  useEffect(() => {
    const prev = readinessDepsRef.current;
    readinessDepsRef.current = { devis: devisUpdatedAt, checks: checksUpdatedAt };
    if (!prev) return;
    const devisRefetched = prev.devis !== 0 && prev.devis !== devisUpdatedAt;
    const checksRefetched = prev.checks !== 0 && prev.checks !== checksUpdatedAt;
    if (devisRefetched || checksRefetched) {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis-readiness") });
    }
  }, [devisUpdatedAt, checksUpdatedAt, projectId]);

  const voidCount = devisList?.filter(d => d.status === "void").length ?? 0;

  // Devis list filters (Task #176): lot multi-select + free-text search.
  // Lot options come from the structured `lotRefText` column on currently
  // visible (non-void unless toggled) devis — we don't surface lots that
  // have no visible rows. Search matches devisCode, descriptionFr,
  // contractor name, and amounts (HT/TTC, both raw and FR-formatted).
  const [selectedLots, setSelectedLots] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const contractorById = new Map<number, Contractor>(contractors.map((c) => [c.id, c]));
  const versionGroups = groupQuotationVersions(devisList ?? [], replacementHistory.data, {
    historyAvailable: replacementHistory.isSuccess && !replacementHistory.isError,
    showVoid,
  });
  const visibleBeforeFilters = versionGroups.flatMap(group => [group.current, ...group.previous]);
  // Build the lot filter options + tag each one as catalog vs custom
  // (custom = free-text). A lot is considered catalog-backed if at least
  // one currently-visible devis with that ref carries a `lotCatalogId`.
  // Free-text lots are intentionally NOT promoted to the master list
  // (per spec) — but the filter still surfaces them so they're filterable.
  const lotOriginByRef = new Map<string, "catalog" | "custom">();
  for (const d of visibleBeforeFilters) {
    const ref = (d.lotRefText ?? "").toUpperCase().trim();
    if (!ref) continue;
    const current = lotOriginByRef.get(ref);
    if (d.lotCatalogId != null) {
      lotOriginByRef.set(ref, "catalog");
    } else if (current == null) {
      lotOriginByRef.set(ref, "custom");
    }
  }
  const lotOptions = Array.from(lotOriginByRef.keys()).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
  );

  const matchesSearch = (d: Devis): boolean => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const haystacks: string[] = [
      d.devisCode ?? "",
      d.descriptionFr ?? "",
      d.devisNumber ?? "",
      contractorById.get(d.contractorId)?.name ?? "",
      d.amountHt ?? "",
      d.amountTtc ?? "",
    ];
    const ht = parseFloat(d.amountHt ?? "");
    const ttc = parseFloat(d.amountTtc ?? "");
    if (Number.isFinite(ht)) {
      haystacks.push(new Intl.NumberFormat("fr-FR").format(ht));
      haystacks.push(String(Math.round(ht)));
    }
    if (Number.isFinite(ttc)) {
      haystacks.push(new Intl.NumberFormat("fr-FR").format(ttc));
      haystacks.push(String(Math.round(ttc)));
    }
    const normalisedQ = q.replace(/\s+/g, "");
    return haystacks.some((h) => {
      const lower = h.toLowerCase();
      if (lower.includes(q)) return true;
      // Allow numeric search to match across NBSP / regular-space FR formatting.
      const compact = lower.replace(/\s|\u00a0/g, "");
      return compact.includes(normalisedQ);
    });
  };

  // Task #593 — per-devis same-reference peer: another non-void,
  // non-superseded devis in the project sharing the same normalized ref
  // (devisNumber or devisCode). Drives the duplicate-reference banner.
  const sameRefPeerById = useMemo(() => {
    const map = new Map<number, Devis>();
    const list = (devisList ?? []).filter((d) => d.status !== "void" && d.accountingState !== "superseded");
    const byRef = new Map<string, Devis[]>();
    for (const d of list) {
      const refs = new Set(
        [d.devisNumber, d.devisCode].map(normalizeRef).filter((r) => r.length > 0),
      );
      for (const r of Array.from(refs)) {
        const arr = byRef.get(r) ?? [];
        arr.push(d);
        byRef.set(r, arr);
      }
    }
    for (const group of Array.from(byRef.values())) {
      if (group.length < 2) continue;
      for (const d of group) {
        if (!map.has(d.id)) {
          const peer = group.find((o) => o.id !== d.id);
          if (peer) map.set(d.id, peer);
        }
      }
    }
    return map;
  }, [devisList]);

  const matchesFilters = (d: Devis) => {
    if (!matchesNextActionFilter(d, isArchived, actionNeededOnly, nextActions.data, nextActions.unknown)) return false;
    if (selectedLots.length > 0) {
      const lr = (d.lotRefText ?? "").toUpperCase();
      if (!selectedLots.includes(lr)) return false;
    }
    if (!matchesSearch(d)) return false;
    return true;
  };
  const filteredVersionGroups = filterQuotationVersionGroups(versionGroups, matchesFilters, initialExpandedDevisId);
  const filteredDevisList = filteredVersionGroups.map(group => group.current);
  const hiddenByFilterCount = versionGroups.length - filteredVersionGroups.length;
  const displayedDevisList = signedDevisFirst(filteredDevisList);
  const displayedVersionGroups = new Map(filteredVersionGroups.map(group => [group.current.id, group]));
  const renderDevisRow = (d: Devis, historical: boolean) => (
    <DevisRow
      key={d.id}
      replacementHistory={replacementHistory.data ?? []}
      bulkSelection={historical ? undefined : bulk}
      nextActions={nextActions}
      onExpandForAction={() => setExpandedDevis(d.id)}
      d={d}
      projectId={projectId}
      contractors={contractors}
      lots={lots}
      isArchived={isArchived}
      expanded={expandedDevis === d.id}
      openChecks={openChecksByDevis[d.id] ?? 0}
      readiness={readinessByDevis[d.id]}
      sameRefPeer={sameRefPeerById.get(d.id) ?? null}
      onToggle={() => setExpandedDevis(expandedDevis === d.id ? null : d.id)}
      onEditRefs={setEditRefsFor}
      onGoToIntake={onGoToIntake}
      onCreateCertificat={onCreateCertificat}
      onReviewDraft={(dev) => setDraftReviewData({
        devisId: dev.id,
        extraction: {
          contractorName: contractors.find(c => c.id === dev.contractorId)?.name ?? "Unknown",
          contractorId: dev.contractorId,
        },
        validation: {
          isValid: !(dev.validationWarnings as any[])?.some((w: any) => w.severity === "error"),
          warnings: (dev.validationWarnings as any[]) || [],
          confidenceScore: dev.aiConfidence ?? 50,
        },
        devis: dev,
      })}
    />
  );
  const bulk = useBulkDocuments({
    items: filteredDevisList.map((d) => ({ id: d.id, name: d.devisCode, eligible: !isReplacedQuotation(d) && canBulkVoidDevis(d, isArchived) })),
    scope: JSON.stringify(["devis", projectId, showVoid, selectedLots, searchQuery, isArchived, actionNeededOnly]),
    execute: (id, reason) => apiRequest("PATCH", `/api/devis/${id}`, { status: "void", voidReason: reason }),
    onSettled: async () => {
      await Promise.all(["devis", "devis-readiness", "financial-summary", "accounting-status", "intake"].map((list) =>
        queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, list) })));
      await queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] === "/api/devis" });
    },
  });
  const filtersActive = selectedLots.length > 0 || searchQuery.trim().length > 0 || actionNeededOnly;

  const toggleLotFilter = (lot: string) => {
    setSelectedLots((prev) => (prev.includes(lot) ? prev.filter((l) => l !== lot) : [...prev, lot]));
  };
  const clearFilters = () => {
    setActionNeededOnly(false);
    setSelectedLots([]);
    setSearchQuery("");
  };

  const activeDevis = devisList?.filter(d => d.status !== "void" && d.accountingState !== "superseded") ?? [];
  const totalDevisCount = activeDevis.length;
  const unavailableFigureCount = activeDevis.filter(quotationAmountsUnavailable).length;
  const knownFigureDevis = activeDevis.filter(d => !quotationAmountsUnavailable(d));
  const totalAmountTtc = knownFigureDevis.reduce((sum, d) => sum + parseFloat(d.amountTtc?.toString() ?? "0"), 0);
  const totalAmountHt = knownFigureDevis.reduce((sum, d) => sum + parseFloat(d.amountHt?.toString() ?? "0"), 0);
  const { pendingDevisCount, signedDevisCount } = countDevisSignOff(activeDevis);

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`/api/projects/${projectId}/devis/upload`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Upload failed" }));
        const e = new Error(err.message || "Upload failed") as Error & {
          status?: number;
          code?: string;
          extraction?: { contractorName?: string | null };
        };
        e.status = res.status;
        e.code = err.code;
        e.extraction = err.extraction;
        throw e;
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      setUploading(false);
      // Task #593 — same-reference guard: warn the operator right away; the
      // per-card duplicate banner offers "mark as replaced".
      if (data.sameRefConflict) {
        toast({
          title: "Référence déjà existante",
          description: `Un devis avec la même référence existe déjà (${data.sameRefConflict.devisCode}${data.sameRefConflict.devisNumber ? ` — N° ${data.sameRefConflict.devisNumber}` : ""}). Utilisez l'avertissement sur la carte pour marquer l'ancien devis comme remplacé, ou conservez les deux.`,
        });
      }
      if (data.devis?.status === "draft" && data.validation) {
        setDraftReviewData({
          devisId: data.devis.id,
          extraction: data.extraction,
          validation: data.validation,
          devis: data.devis,
        });
      } else {
        const ext = data.extraction;
        const matchInfo = ext.matchConfidence > 0
          ? ` • Matched: ${ext.contractorName} (${Math.round(ext.matchConfidence)}%)`
          : "";
        toast({
          title: "Devis created from PDF",
          description: `${ext.documentType || "document"} — ${fmt(parseFloat(data.devis.amountHt))} HT${matchInfo}${ext.lineItemsCreated > 0 ? ` • ${ext.lineItemsCreated} line items` : ""}`,
        });
      }
    },
    onError: (error: Error & { status?: number; code?: string; extraction?: { contractorName?: string | null } }) => {
      const msg = error.message || "";
      const title = getDevisUploadErrorTitle(error.code);
      toast({ title, description: msg, variant: "destructive" });
      setUploading(false);
    },
  });

  const handleFileSelect = useCallback((file: File) => {
    if (!file.type.includes("pdf") && !file.name.toLowerCase().endsWith(".pdf")) {
      toast({ title: "Invalid file", description: "Please upload a PDF file", variant: "destructive" });
      return;
    }
    setUploading(true);
    uploadMutation.mutate(file);
  }, [uploadMutation, toast]);


  if (isLoading) {
    return <LuxuryCard><Skeleton className="h-40 w-full" /></LuxuryCard>;
  }

  return (
    <div className="space-y-4">
      <div className="devis-summary-strip" aria-label="Quotation summary">
        <span data-testid="card-devis-count"><strong data-testid="text-devis-count">{totalDevisCount}</strong> quotations</span>
        <span data-testid="card-devis-total">{unavailableFigureCount > 0 && knownFigureDevis.length === 0 ? "Quoted totals unavailable" : <>{unavailableFigureCount > 0 ? "Known quotation subtotal" : "Quoted"} · <strong><Amount value={totalAmountTtc} denomination="TTC" /></strong> · <Amount value={totalAmountHt} denomination="HT" /></>}<span className="ml-2 text-muted-foreground">not signed commitments{unavailableFigureCount > 0 ? ` · incomplete: ${unavailableFigureCount} quotation(s) awaiting figures` : ""}</span></span>
        <span data-testid="card-devis-pending"><strong data-testid="text-devis-pending">{pendingDevisCount}</strong> pending</span>
        <span data-testid="card-devis-signed"><strong data-testid="text-devis-signed">{signedDevisCount}</strong> signed</span>
      </div>

      <ProjectClientSharePanel projectId={projectId} isArchived={isArchived} />
      <ClientBudgetControls projectId={projectId} isArchived={isArchived} />

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {uploading ? (
            <Button variant="outline" size="sm" className="h-7 text-[10px] px-3 gap-1.5" disabled data-testid="button-upload-devis">
              <Loader2 size={12} className="animate-spin" />
              Processing...
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-[10px] px-3 gap-1.5"
              onClick={() => onGoToIntake()}
              disabled={isArchived}
              data-testid="button-upload-devis"
            >
              <Upload size={12} />
              Upload Devis
            </Button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFileSelect(file);
              if (e.target) e.target.value = "";
            }}
            data-testid="input-devis-pdf"
          />
        </div>
        {voidCount > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-[10px] px-3 gap-1.5"
            onClick={() => setShowVoid(!showVoid)}
            data-testid="button-toggle-void"
          >
            {showVoid ? <EyeOff size={12} /> : <Eye size={12} />}
            {showVoid ? "Hide" : "Show"} Void [{voidCount}]
          </Button>
        )}
      </div>

      {!isArchived && <QuotationNextActionsSummary rows={devisList ?? []} controller={nextActions} selected={actionNeededOnly} onToggle={() => setActionNeededOnly(value => !value)} />}
      {(lotOptions.length > 0 || filtersActive || (visibleBeforeFilters.length > 0)) && (
        <div className="flex items-center gap-2 flex-wrap" data-testid="row-devis-filters">
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search devis (code, description, contractor, amount)…"
            className="h-7 text-[11px] flex-1 min-w-[200px]"
            data-testid="input-search-devis"
          />
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-[10px] px-3 gap-1.5"
                data-testid="select-filter-lot"
              >
                <Tag size={12} />
                {selectedLots.length === 0 ? "All lots" : `Lots · ${selectedLots.length}`}
                <ChevronDown size={12} />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-56 p-2" align="end">
              {lotOptions.length === 0 ? (
                <p className="text-[10px] text-muted-foreground italic px-1 py-2">No lots in this project yet.</p>
              ) : (
                <div className="space-y-1 max-h-60 overflow-y-auto">
                  {lotOptions.map((lot) => {
                    const checked = selectedLots.includes(lot);
                    const origin = lotOriginByRef.get(lot) ?? "custom";
                    return (
                      <label
                        key={lot}
                        className="flex items-center gap-2 px-2 py-1 rounded cursor-pointer hover:bg-muted/60 text-[11px]"
                        data-testid={`option-filter-lot-${lot}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleLotFilter(lot)}
                          className="h-3 w-3"
                        />
                        <span className="font-mono font-bold flex-1">{lot}</span>
                        <span
                          className={`text-[8px] uppercase tracking-widest ${origin === "catalog" ? "text-muted-foreground" : "text-amber-600"}`}
                          data-testid={`label-lot-origin-${lot}`}
                        >
                          {origin === "catalog" ? "Catalog" : "Custom"}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
              {selectedLots.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 text-[9px] uppercase tracking-widest mt-1 w-full"
                  onClick={() => setSelectedLots([])}
                  data-testid="button-clear-lot-filter"
                >
                  Clear lot filter
                </Button>
              )}
            </PopoverContent>
          </Popover>
          {filtersActive && (
            <>
              <span className="text-[10px] text-muted-foreground" data-testid="text-filter-hidden-count">
                {hiddenByFilterCount > 0
                  ? `${hiddenByFilterCount} devis hidden by filters`
                  : "No devis hidden"}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 text-[9px] uppercase tracking-widest"
                onClick={clearFilters}
                data-testid="button-clear-filters"
              >
                Clear
              </Button>
            </>
          )}
        </div>
      )}

      {(!!filteredDevisList.length || bulk.result) && <BulkDocumentActions selection={bulk} action="Void" requireReason disabled={isArchived}
        eligibilityHint="Draft quotations only. Signed, signing-locked, replaced and live quotations are excluded."
        description="Mark these draft quotations void with the reason below. Their records and source PDFs are retained as evidence, not deleted. Void quotations are excluded from financial calculations." />}
      {replacementHistory.isError && <div role="alert" className="mb-3 rounded-md border p-3 text-xs text-destructive">
        Replacement history could not be loaded. Quotations are shown separately so no records are hidden. <Button variant="outline" size="sm" disabled={replacementHistory.isFetching} onClick={() => { void replacementHistory.refetch(); }}>Retry history</Button>
      </div>}
      {filteredDevisList && filteredDevisList.length > 0 ? (
        <div className="space-y-3">
          {displayedDevisList.map((d) => {
            const group = displayedVersionGroups.get(d.id)!;
            const linkedPrevious = group.previous.some(row => row.id === initialExpandedDevisId);
            const matchedPrevious = filtersActive && group.previous.some(matchesFilters);
            return (
              <QuotationVersionGroup
                key={`${projectId}-${d.id}`}
                group={group}
                renderRow={renderDevisRow}
                revealKey={linkedPrevious || matchedPrevious
                  ? JSON.stringify([projectId, initialExpandedDevisId, selectedLots, searchQuery, actionNeededOnly])
                  : ""}
              />
            );
          })}
        </div>
      ) : !uploading ? (
        filtersActive && visibleBeforeFilters.length > 0 ? (
          <LuxuryCard data-testid="card-empty-devis-filtered">
            <div className="text-center py-6 space-y-2">
              <p className="text-[12px] text-muted-foreground">
                {actionNeededOnly && nextActions.unknown ? "Action-needed filtering cannot be verified. Retry guidance or clear filters to view quotations." : "No devis match the current filters."}
              </p>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-[10px] px-3"
                onClick={clearFilters}
                data-testid="button-clear-filters-empty"
              >
                Clear filters
              </Button>
            </div>
          </LuxuryCard>
        ) : (
          <LuxuryCard data-testid="card-empty-devis">
            <p className="text-[12px] text-muted-foreground text-center py-6">
              No Devis for this project yet. Drop a quotation PDF above to get started.
            </p>
          </LuxuryCard>
        )
      ) : null}

      {draftReviewData && (
        <DraftReviewPanel
          data={draftReviewData}
          projectId={projectId}
          contractors={contractors}
          onClose={() => setDraftReviewData(null)}
          isArchived={isArchived}
        />
      )}

      {editRefsFor && (
        <EditDevisRefsDialog
          devis={editRefsFor}
          projectId={projectId}
          contractors={contractors}
          onClose={() => setEditRefsFor(null)}
        />
      )}
    </div>
  );
}

const REF_FIELD_LABELS: Record<string, string> = {
  devisCode: "Devis Code",
  devisNumber: "Supplier Reference (N°)",
  ref2: "Additional Reference",
  contractorId: "Contractor",
};

function parseContractorRef(v: string | null | undefined): { id: number | null; name: string } | null {
  if (v == null || v === "") return null;
  const colonAt = v.indexOf(":");
  if (colonAt <= 0) return { id: null, name: v };
  const idStr = v.slice(0, colonAt);
  const name = v.slice(colonAt + 1);
  const id = Number(idStr);
  return { id: Number.isFinite(id) ? id : null, name };
}

function formatRefValue(v: string | null | undefined, field?: string) {
  if (v == null || v === "") return "—";
  if (field === "contractorId") {
    const parsed = parseContractorRef(v);
    return parsed?.name || v;
  }
  return v;
}

function formatEditTimestamp(ts: string | Date) {
  const d = typeof ts === "string" ? new Date(ts) : ts;
  return d.toLocaleString();
}

function DevisRefEditsHistory({ devisId, projectId }: { devisId: number; projectId: string }) {
  const { toast } = useToast();
  const { data: edits } = useQuery<DevisRefEdit[]>({
    queryKey: ["/api/devis", devisId, "ref-edits"],
  });
  const [revertCandidate, setRevertCandidate] = useState<DevisRefEdit | null>(null);

  const revertMutation = useMutation({
    mutationFn: async (edit: DevisRefEdit) => {
      const raw = edit.previousValue;
      let payload: Record<string, unknown>;
      if (edit.field === "contractorId") {
        const parsed = parseContractorRef(raw);
        if (!parsed?.id) {
          throw new Error("Cannot revert: previous contractor reference is malformed");
        }
        payload = { contractorId: parsed.id };
      } else {
        const normalized = edit.field === "devisCode" ? raw : (raw == null || raw === "" ? null : raw);
        payload = { [edit.field]: normalized };
      }
      const res = await apiRequest("PATCH", `/api/devis/${devisId}`, payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis") });
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "ref-edits"] });
      toast({ title: "Reference reverted" });
      setRevertCandidate(null);
    },
    onError: (error: Error) => {
      toast({ title: "Revert failed", description: error.message, variant: "destructive" });
    },
  });

  if (!edits || edits.length === 0) return null;
  const last = edits[0];
  const editor = last.editedByEmail ?? "Unknown editor";

  return (
    <div className="flex items-center gap-2 text-[10px] text-muted-foreground" data-testid={`section-ref-edits-${devisId}`}>
      <span data-testid={`text-last-ref-edit-${devisId}`}>
        Last edited {REF_FIELD_LABELS[last.field] ?? last.field} by {editor} on {formatEditTimestamp(last.editedAt)}
      </span>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="underline hover:text-[#0B2545] transition-colors"
            data-testid={`button-ref-edit-history-${devisId}`}
          >
            View history ({edits.length})
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-96 max-h-80 overflow-y-auto" align="start" data-testid={`popover-ref-edit-history-${devisId}`}>
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-widest text-[#0B2545]">Reference edit history</p>
            <ul className="space-y-2">
              {edits.map((e) => {
                const canRevert = e.field !== "devisCode" || (e.previousValue != null && e.previousValue !== "");
                const latestForField = edits.find((x) => x.field === e.field);
                const isCurrentValueOfField = latestForField
                  ? (latestForField.newValue ?? "") === (e.previousValue ?? "")
                  : false;
                return (
                  <li
                    key={e.id}
                    className="text-[10px] border-b border-[rgba(0,0,0,0.06)] pb-2 last:border-b-0 last:pb-0"
                    data-testid={`row-ref-edit-${e.id}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-foreground">
                          {REF_FIELD_LABELS[e.field] ?? e.field}
                        </div>
                        <div className="text-muted-foreground">
                          <span className="line-through">{formatRefValue(e.previousValue, e.field)}</span>
                          <span className="mx-1">→</span>
                          <span className="text-foreground">{formatRefValue(e.newValue, e.field)}</span>
                        </div>
                        <div className="text-muted-foreground mt-0.5">
                          {(e.editedByEmail ?? "Unknown editor")} · {formatEditTimestamp(e.editedAt)}
                        </div>
                      </div>
                      {canRevert && !isCurrentValueOfField && (
                        <button
                          type="button"
                          className="shrink-0 text-[10px] font-bold uppercase tracking-widest text-[#0B2545] underline hover:text-[#1a3a6b] transition-colors disabled:opacity-50"
                          onClick={() => setRevertCandidate(e)}
                          disabled={revertMutation.isPending}
                          data-testid={`button-revert-ref-edit-${e.id}`}
                        >
                          Revert
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </PopoverContent>
      </Popover>
      <AlertDialog open={revertCandidate !== null} onOpenChange={(open) => { if (!open && !revertMutation.isPending) setRevertCandidate(null); }}>
        <AlertDialogContent data-testid={`dialog-confirm-revert-${devisId}`}>
          <AlertDialogHeader>
            <AlertDialogTitle>Revert this reference?</AlertDialogTitle>
            <AlertDialogDescription>
              {revertCandidate && (
                <>
                  This will set <strong>{REF_FIELD_LABELS[revertCandidate.field] ?? revertCandidate.field}</strong> back to{" "}
                  <strong>{formatRefValue(revertCandidate.previousValue)}</strong>. The change will be recorded in the edit history under your name.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revertMutation.isPending} data-testid={`button-cancel-revert-${devisId}`}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={revertMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (revertCandidate) revertMutation.mutate(revertCandidate);
              }}
              data-testid={`button-confirm-revert-${devisId}`}
            >
              {revertMutation.isPending ? "Reverting…" : "Revert"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

interface EditDevisRefsDialogProps {
  devis: Devis;
  projectId: string;
  contractors: Contractor[];
  onClose: () => void;
}

function EditDevisRefsDialog({ devis, projectId, contractors, onClose }: EditDevisRefsDialogProps) {
  const { toast } = useToast();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [contractorId, setContractorIdState] = useState<number>(devis.contractorId);
  const [lotCode, setLotCode] = useState<LotCodeValue>(() => lotCodeValueFromDevis(devis));
  const [forcedNextLotSequence, setForcedNextLotSequence] = useState<number | null>(null);
  const [devisNumber, setDevisNumber] = useState(devis.devisNumber ?? "");
  const [ref2, setRef2] = useState(devis.ref2 ?? "");
  const [notes, setNotes] = useState(devis.notes ?? "");
  // Architect-commission override. "" = inherit project rate (NULL),
  // any other string = explicit per-devis rate (including "0" for
  // professional-services devis that don't carry a commission).
  const [feeOverride, setFeeOverride] = useState<string>(
    devis.feePercentageOverride ?? "",
  );
  // Task #215 — Acompte (deposit) spec + per-devis gate override.
  const [acompteRequired, setAcompteRequired] = useState<boolean>(devis.acompteRequired === true);
  const [acomptePercent, setAcomptePercent] = useState<string>(devis.acomptePercent ?? "");
  const [acompteAmountHt, setAcompteAmountHt] = useState<string>(devis.acompteAmountHt ?? "");
  const extractedDeposit = unappliedExtractedDeposit(devis);
  const [allowProgressBeforeAcompte, setAllowProgressBeforeAcompte] = useState<boolean>(
    devis.allowProgressBeforeAcompte === true,
  );

  const mutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await apiRequest("PATCH", `/api/devis/${devis.id}`, payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis") });
      // The devis-code lot also fills the lot assignment server-side.
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "lots") });
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devis.id, "ref-edits"] });
      toast({ title: "References updated" });
      onClose();
    },
    onError: (error: Error) => {
      // 409 from buildLotCodeUpdates carries `nextLotSequence` —
      // auto-fill the composer with the suggestion so the architect
      // can resubmit without manual hunting.
      if (error instanceof ApiError && error.status === 409) {
        const data = error.data as { nextLotSequence?: number } | null;
        if (data?.nextLotSequence != null) {
          setForcedNextLotSequence(data.nextLotSequence);
          toast({
            title: "That number is already taken",
            description: `Suggested next free number: ${data.nextLotSequence}.`,
            variant: "destructive",
          });
          return;
        }
      }
      toast({ title: "Update failed", description: error.message, variant: "destructive" });
    },
  });

  const handleSave = () => {
    if (!isAuthenticated) {
      toast({
        title: "Sign in required",
        description: "You must be signed in as an architect to edit devis references.",
        variant: "destructive",
      });
      return;
    }
    const trimmedNumber = devisNumber.trim();
    const trimmedRef2 = ref2.trim();
    if (!isLotCodeValueComplete(lotCode)) {
      toast({ title: "Devis code incomplete", description: "Lot, number and description are all required.", variant: "destructive" });
      return;
    }
    const payload: Record<string, unknown> = {};
    if (contractorId !== devis.contractorId) payload.contractorId = contractorId;
    const composedNow = composeDevisCode({
      lotRef: lotCode.lotRefText,
      lotSequence: lotCode.lotSequence,
      description: lotCode.lotDescription,
    });
    const lotChanged =
      composedNow !== (devis.devisCode ?? "") ||
      lotCode.lotCatalogId !== (devis.lotCatalogId ?? null) ||
      lotCode.lotRefText.toUpperCase() !== (devis.lotRefText ?? "").toUpperCase() ||
      lotCode.lotSequence !== (devis.lotSequence ?? null);
    if (lotChanged) {
      payload.lotCode = {
        lotCatalogId: lotCode.lotCatalogId,
        lotRefText: lotCode.lotRefText.trim().toUpperCase(),
        lotSequence: lotCode.lotSequence,
        lotDescription: lotCode.lotDescription.trim(),
      };
    }
    if (trimmedNumber !== (devis.devisNumber ?? "")) payload.devisNumber = trimmedNumber === "" ? null : trimmedNumber;
    if (trimmedRef2 !== (devis.ref2 ?? "")) payload.ref2 = trimmedRef2 === "" ? null : trimmedRef2;
    const trimmedNotes = notes.trim();
    if (trimmedNotes !== (devis.notes ?? "")) payload.notes = trimmedNotes === "" ? null : trimmedNotes;
    const trimmedFee = feeOverride.trim();
    const currentFee = devis.feePercentageOverride ?? "";
    if (trimmedFee !== currentFee) {
      if (trimmedFee === "") {
        payload.feePercentageOverride = null;
      } else {
        const parsed = parseFloat(trimmedFee);
        if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) {
          toast({
            title: "Invalid commission rate",
            description: "Enter a number between 0 and 100, or leave blank to use the project rate.",
            variant: "destructive",
          });
          return;
        }
        payload.feePercentageOverride = parsed.toFixed(2);
      }
    }
    // Task #215 — acompte spec changes.
    if (acompteRequired !== (devis.acompteRequired === true)) {
      payload.acompteRequired = acompteRequired;
    }
    const trimmedPct = acomptePercent.trim();
    if (trimmedPct !== (devis.acomptePercent ?? "")) {
      if (trimmedPct === "") {
        payload.acomptePercent = null;
      } else {
        const p = parseFloat(trimmedPct);
        if (Number.isNaN(p) || p <= 0 || p > 100) {
          toast({ title: "Invalid acompte %", description: "Enter a percentage between 0 and 100, or leave blank.", variant: "destructive" });
          return;
        }
        payload.acomptePercent = p.toFixed(2);
      }
    }
    const trimmedAmt = acompteAmountHt.trim();
    if (trimmedAmt !== (devis.acompteAmountHt ?? "")) {
      if (trimmedAmt === "") {
        payload.acompteAmountHt = null;
      } else {
        const a = parseFloat(trimmedAmt);
        if (Number.isNaN(a) || a < 0) {
          toast({ title: "Invalid acompte amount", description: "Enter a non-negative euro amount, or leave blank.", variant: "destructive" });
          return;
        }
        payload.acompteAmountHt = a.toFixed(2);
      }
    }
    if (allowProgressBeforeAcompte !== (devis.allowProgressBeforeAcompte === true)) {
      payload.allowProgressBeforeAcompte = allowProgressBeforeAcompte;
    }
    if (Object.keys(payload).length === 0) {
      onClose();
      return;
    }
    mutation.mutate(payload);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose(); }}>
      <DialogContent className="max-w-md max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto overscroll-contain" data-testid="dialog-edit-devis-refs">
        <DialogHeader>
          <DialogTitle className="text-[14px] font-black uppercase tracking-tight">Edit References</DialogTitle>
          <DialogDescription className="text-[11px]">
            Correct the devis code or supplier reference numbers if the AI mis-extracted them.
          </DialogDescription>
        </DialogHeader>
        {!authLoading && !isAuthenticated && (
          <div
            className="rounded border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive"
            data-testid="text-edit-devis-refs-auth-warning"
          >
            You're signed out. Sign in as an architect to edit devis references — anonymous edits aren't allowed.
          </div>
        )}
        <div className="space-y-3">
          <div className="space-y-1">
            <TechnicalLabel>Contractor</TechnicalLabel>
            <ContractorSelect
              contractors={contractors}
              value={contractorId}
              onChange={setContractorIdState}
              testId="select-edit-devis-contractor"
            />
          </div>
          <LotCodeComposer
            projectId={projectId}
            excludeDevisId={devis.id}
            value={lotCode}
            onChange={setLotCode}
            forcedNextLotSequence={forcedNextLotSequence}
            testIdPrefix="edit-devis-code"
          />
          <div className="space-y-1">
            <TechnicalLabel>Supplier Reference (N°)</TechnicalLabel>
            <Input
              value={devisNumber}
              onChange={(e) => setDevisNumber(e.target.value)}
              className="text-[12px]"
              placeholder="e.g. DVP0000580"
              data-testid="input-edit-devis-number"
            />
          </div>
          <div className="space-y-1">
            <TechnicalLabel>Additional Reference</TechnicalLabel>
            <Input
              value={ref2}
              onChange={(e) => setRef2(e.target.value)}
              className="text-[12px]"
              placeholder="Optional"
              data-testid="input-edit-devis-ref2"
            />
          </div>
          <div className="space-y-1">
            <TechnicalLabel>Notes</TechnicalLabel>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="text-[12px] min-h-[72px] resize-y"
              placeholder="General remarks, reminders, or special conditions…"
              data-testid="input-edit-devis-notes"
            />
          </div>
          <div className="space-y-1">
            <TechnicalLabel>Architect Commission Override (%)</TechnicalLabel>
            <Input
              value={feeOverride}
              onChange={(e) => setFeeOverride(e.target.value)}
              className="text-[12px]"
              placeholder="Leave blank to use project rate"
              inputMode="decimal"
              data-testid="input-edit-devis-fee-override"
            />
            <p className="text-[10px] text-muted-foreground">
              Blank = inherit project rate. Enter <strong>0</strong> for
              professional-services devis that don't carry a commission.
            </p>
          </div>
          <div className="space-y-2 rounded border border-border/60 bg-muted/30 p-2">
            {extractedDeposit && !acompteRequired && (
              <div
                className="flex items-start justify-between gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                data-testid="hint-edit-devis-extracted-deposit"
              >
                <span>
                  The PDF asks for a deposit
                  {extractedDeposit.percent != null ? ` of ${extractedDeposit.percent.toLocaleString("fr-FR")}%` : ""}
                  {extractedDeposit.wording ? <>: <em>“{extractedDeposit.wording}”</em></> : "."}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 shrink-0 px-2 text-[10px]"
                  onClick={() => {
                    setAcompteRequired(true);
                    if (extractedDeposit.percent != null) setAcomptePercent(String(extractedDeposit.percent));
                    if (extractedDeposit.amountHt != null) setAcompteAmountHt(extractedDeposit.amountHt.toFixed(2));
                  }}
                  data-testid="button-edit-devis-use-extracted-deposit"
                >
                  Use these terms
                </Button>
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id={`acompte-required-${devis.id}`}
                checked={acompteRequired}
                onChange={(e) => setAcompteRequired(e.target.checked)}
                data-testid="checkbox-edit-devis-acompte-required"
              />
              <label htmlFor={`acompte-required-${devis.id}`} className="text-[12px] font-semibold">
                Acompte requis (deposit before progress invoicing)
              </label>
            </div>
            {acompteRequired && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <TechnicalLabel>Acompte %</TechnicalLabel>
                    <Input
                      value={acomptePercent}
                      onChange={(e) => setAcomptePercent(e.target.value)}
                      className="text-[12px]"
                      placeholder="e.g. 30"
                      inputMode="decimal"
                      data-testid="input-edit-devis-acompte-percent"
                    />
                  </div>
                  <div className="space-y-1">
                    <TechnicalLabel>Acompte HT (€)</TechnicalLabel>
                    <Input
                      value={acompteAmountHt}
                      onChange={(e) => setAcompteAmountHt(e.target.value)}
                      className="text-[12px]"
                      placeholder="auto from %"
                      inputMode="decimal"
                      data-testid="input-edit-devis-acompte-amount"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id={`acompte-override-${devis.id}`}
                    checked={allowProgressBeforeAcompte}
                    onChange={(e) => setAllowProgressBeforeAcompte(e.target.checked)}
                    data-testid="checkbox-edit-devis-acompte-override"
                  />
                  <label htmlFor={`acompte-override-${devis.id}`} className="text-[11px] text-foreground">
                    Autoriser la facturation avant acompte (override gate)
                  </label>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Statut acompte : <strong>{devis.acompteState ?? "none"}</strong>.
                  Le déblocage se fait via la date de paiement de la facture d'acompte liée,
                  ou par rapprochement/confirmation auditable sans facture.
                </p>
              </>
            )}
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={mutation.isPending}
            data-testid="button-cancel-edit-devis-refs"
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={mutation.isPending || !isLotCodeValueComplete(lotCode) || !isAuthenticated || authLoading}
            data-testid="button-save-edit-devis-refs"
          >
            {mutation.isPending ? <Loader2 size={12} className="animate-spin" /> : "Save"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface DraftReviewPanelProps {
  data: {
    devisId: number;
    extraction: any;
    validation: any;
    devis: any;
  };
  projectId: string;
  contractors: Contractor[];
  onClose: () => void;
  isArchived?: boolean;
}

interface LotReferenceWarningBannerProps {
  warnings: Array<{ field: string; expected: any; actual: any; message: string; severity: "error" | "warning" }>;
  projectId: string;
  devisId: number;
  isArchived?: boolean;
}

function LotReferenceWarningBanner({
  warnings,
  projectId,
  devisId,
  isArchived = false,
}: LotReferenceWarningBannerProps) {
  const { toast } = useToast();
  const [addingNew, setAddingNew] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newDescUk, setNewDescUk] = useState("");
  const [suggesting, setSuggesting] = useState(false);

  const { data: lotCatalog = [] } = useQuery<LotCatalog[]>({
    queryKey: ["/api/lot-catalog"],
  });

  const suggestMutation = useMutation({
    mutationFn: async (data: { descriptionFr: string; code?: string }) => {
      const res = await apiRequest("POST", "/api/lot-catalog/translate", data);
      return (await res.json()) as { translation: string };
    },
    onError: (error: Error) => {
      toast({ title: "Could not suggest translation", description: error.message, variant: "destructive" });
    },
  });

  const handleSuggest = async () => {
    const fr = newDesc.trim();
    if (!fr) return;
    setSuggesting(true);
    try {
      const result = await suggestMutation.mutateAsync({ descriptionFr: fr, code: newCode.trim() || undefined });
      if (result?.translation) setNewDescUk(result.translation);
    } catch {
      // handled in onError
    } finally {
      setSuggesting(false);
    }
  };

  const assignMutation = useMutation({
    mutationFn: async (catalogCode: string) => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/lots/assign-from-catalog`, {
        catalogCode,
        devisId,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "lots") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      toast({ title: "Lot assigned" });
    },
    onError: (error: Error) => {
      toast({ title: "Error assigning lot", description: error.message, variant: "destructive" });
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: { code: string; descriptionFr: string; descriptionUk?: string | null }) => {
      const res = await apiRequest("POST", `/api/lot-catalog`, data);
      return res.json();
    },
    onSuccess: (entry: LotCatalog) => {
      queryClient.invalidateQueries({ queryKey: ["/api/lot-catalog"] });
      assignMutation.mutate(entry.code);
      setAddingNew(false);
      setNewCode("");
      setNewDesc("");
      setNewDescUk("");
      toast({ title: "Lot added to master list" });
    },
    onError: (error: Error) => {
      toast({ title: "Error creating lot", description: error.message, variant: "destructive" });
    },
  });

  if (warnings.length === 0) return null;

  return (
    <div
      className="rounded-lg border-2 border-amber-400 bg-amber-50 dark:bg-amber-950/40 p-3 space-y-2.5"
      data-testid={`banner-needs-new-lot-${devisId}`}
    >
      <div className="flex items-start gap-2">
        <Tag size={16} className="text-amber-600 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
            Needs new lot
          </p>
          <p className="text-[10px] mt-0.5 text-amber-800/90">
            The AI suggested lot code(s) that don't exist in the master catalog. Pick an existing master code or add a new one before confirming.
          </p>
          <ul className="mt-1.5 space-y-0.5">
            {warnings.map((w, i) => (
              <li
                key={i}
                className="text-[10px] text-foreground/80 font-mono truncate"
                data-testid={`needs-new-lot-suggestion-${devisId}-${i}`}
              >
                AI suggested: <span className="font-semibold">"{String(w.actual ?? "")}"</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {!isArchived && (
        <div className="space-y-2 pl-6">
          {!addingNew ? (
            <div className="flex items-center gap-2 flex-wrap">
              <Select
                onValueChange={(val) => {
                  if (val === "__new__") setAddingNew(true);
                  else assignMutation.mutate(val);
                }}
                disabled={assignMutation.isPending}
              >
                <SelectTrigger className="flex-1 h-8 text-[11px] bg-white" data-testid={`select-needs-new-lot-${devisId}`}>
                  <SelectValue placeholder="Pick a master lot code..." />
                </SelectTrigger>
                <SelectContent>
                  {lotCatalog.map((entry) => (
                    <SelectItem key={entry.id} value={entry.code} data-testid={`option-needs-new-lot-${entry.code}`}>
                      {entry.code} — {formatLotDescription(entry)}
                    </SelectItem>
                  ))}
                  <SelectItem value="__new__">+ Add new lot to master list</SelectItem>
                </SelectContent>
              </Select>
              <Link href="/settings">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 gap-1 text-[10px] text-amber-800 hover:text-amber-900"
                  data-testid={`link-manage-master-list-${devisId}`}
                >
                  <SettingsIcon size={11} />
                  Manage master list
                </Button>
              </Link>
            </div>
          ) : (
            <div className="space-y-2 p-2 rounded-md border border-amber-300 bg-white/70">
              <p className="text-[9px] text-muted-foreground">Adds to the master list — available across all projects.</p>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  placeholder="Code (e.g. LOT3)"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  className="text-[11px] h-8"
                  data-testid={`input-needs-new-lot-code-${devisId}`}
                />
                <Input
                  placeholder="French description"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="text-[11px] h-8"
                  data-testid={`input-needs-new-lot-desc-${devisId}`}
                />
              </div>
              <div className="relative">
                <Input
                  placeholder="English description (optional)"
                  value={newDescUk}
                  onChange={(e) => setNewDescUk(e.target.value)}
                  className="text-[11px] h-8 pr-8"
                  data-testid={`input-needs-new-lot-desc-uk-${devisId}`}
                />
                <button
                  type="button"
                  onClick={handleSuggest}
                  disabled={suggesting || newDesc.trim().length === 0}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Suggest English translation"
                  data-testid={`button-suggest-needs-new-lot-uk-${devisId}`}
                >
                  {suggesting ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7"
                  disabled={!newCode.trim() || !newDesc.trim() || createMutation.isPending || assignMutation.isPending}
                  onClick={() => createMutation.mutate({ code: newCode.trim(), descriptionFr: newDesc.trim(), descriptionUk: newDescUk.trim() || null })}
                  data-testid={`button-save-needs-new-lot-${devisId}`}
                >
                  <span className="text-[9px] font-bold uppercase tracking-widest">
                    {createMutation.isPending || assignMutation.isPending ? "Saving..." : "Save & Assign"}
                  </span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7"
                  onClick={() => { setAddingNew(false); setNewCode(""); setNewDesc(""); setNewDescUk(""); }}
                  data-testid={`button-cancel-needs-new-lot-${devisId}`}
                >
                  <span className="text-[9px] font-bold uppercase tracking-widest">Cancel</span>
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ConfidenceIndicator({ score }: { score: number }) {
  const color = score > 80 ? "text-emerald-600" : score >= 50 ? "text-amber-500" : "text-rose-500";
  const bgColor = score > 80 ? "bg-emerald-50 dark:bg-emerald-950/40" : score >= 50 ? "bg-amber-50 dark:bg-amber-950/40" : "bg-rose-50 dark:bg-rose-950/40";
  const borderColor = score > 80 ? "border-emerald-200 dark:border-emerald-800" : score >= 50 ? "border-amber-200 dark:border-amber-800" : "border-rose-200 dark:border-rose-800";
  const Icon = score > 80 ? ShieldCheck : score >= 50 ? ShieldAlert : ShieldX;
  return (
    <div className={`flex items-center gap-1.5 px-2 py-1 rounded-md border ${bgColor} ${borderColor}`} data-testid="indicator-ai-confidence">
      <Icon size={14} className={color} />
      <span className={`text-[11px] font-bold ${color}`}>{score}%</span>
      <span className="text-[9px] text-muted-foreground">AI Confidence</span>
    </div>
  );
}

function DraftReviewPanel({ data, projectId, contractors, onClose, isArchived = false }: DraftReviewPanelProps) {
  const { toast } = useToast();
  const { devisId, extraction, validation, devis } = data;
  const initialContractorId: number = devis.contractorId ?? extraction?.contractorId ?? 0;
  const [draftContractorId, setDraftContractorId] = useState<number>(initialContractorId);
  const contractorSectionRef = useRef<HTMLDivElement>(null);
  const { lotRefWarnings, contractorAdvisories, lineFragmentWarnings, generic: warnings } =
    partitionDraftWarnings(validation?.warnings as DraftValidationWarning[] | undefined);

  // Persisted line items — fetched only when a lineFragment advisory needs to
  // show the suspect lines' text alongside their line numbers.
  const { data: fragmentLineItems } = useQuery<FragmentLineItemLike[]>({
    queryKey: ["/api/devis", devisId, "line-items"],
    enabled: lineFragmentWarnings.length > 0,
  });

  const handleChooseContractor = () => {
    focusContractorSelect(contractorSectionRef.current);
  };
  const confidenceScore: number = validation?.confidenceScore ?? 50;

  const [editValues, setEditValues] = useState({
    amountHt: devis.amountHt ?? "",
    amountTtc: devis.amountTtc ?? "",
    devisNumber: devis.devisNumber ?? "",
    descriptionFr: devis.descriptionFr ?? "",
    dateSent: devis.dateSent ?? "",
    feePercentageOverride: devis.feePercentageOverride ?? "",
  });
  // Pre-fill the structured composer from the AI extraction's lot reference
  // when present (e.g. "FD" detected on the PDF). The number always starts
  // empty here; the composer will fetch the project-scoped next available
  // sequence the moment the lot is set, so the architect never picks an
  // already-used (lot, n) tuple by accident.
  const initialLotCode: LotCodeValue = (() => {
    const fromDevis = lotCodeValueFromDevis(devis);
    if (fromDevis.lotRefText) return fromDevis;
    const aiLotRefs: string[] = Array.isArray(extraction?.lotReferences) ? extraction.lotReferences : [];
    const aiLotRef = (aiLotRefs.find((r) => typeof r === "string" && r.trim().length > 0) ?? "").trim();
    return {
      lotCatalogId: null,
      lotRefText: aiLotRef,
      lotSequence: null,
      lotDescription: "",
    };
  })();
  const [lotCode, setLotCode] = useState<LotCodeValue>(initialLotCode);
  const [forcedNextLotSequence, setForcedNextLotSequence] = useState<number | null>(null);
  const [manualReviewConfirmed, setManualReviewConfirmed] = useState(false);
  const [sourceTotalsReason, setSourceTotalsReason] = useState("");

  const fieldWarnings = (field: string) => warnings.filter(w => w.field === field);

  const confirmMutation = useMutation({
    mutationFn: async (corrections: Record<string, any>) => {
      const res = await apiRequest("POST", `/api/devis/${devisId}/confirm`, corrections);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "lots") });
      toast({ title: "Devis confirmed", description: "Draft has been confirmed and is now pending" });
      onClose();
    },
    onError: (error: Error) => {
      if (error instanceof ApiError && error.status === 409) {
        const data = error.data as { nextLotSequence?: number } | null;
        if (data?.nextLotSequence != null) {
          setForcedNextLotSequence(data.nextLotSequence);
          toast({
            title: "That number is already taken",
            description: `Suggested next free number: ${data.nextLotSequence}.`,
            variant: "destructive",
          });
          return;
        }
      }
      toast({ title: "Confirmation failed", description: error.message, variant: "destructive" });
    },
  });

  const discardMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PATCH", `/api/devis/${devisId}`, { status: "void", voidReason: "Discarded draft — AI extraction rejected by user" });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "intake") });
      toast({ title: "Draft discarded", description: "The draft devis has been voided" });
      onClose();
    },
    onError: (error: Error) => {
      toast({ title: "Discard failed", description: error.message, variant: "destructive" });
    },
  });

  const handleConfirm = async () => {
    if (!isLotCodeValueComplete(lotCode)) {
      toast({
        title: "Devis code incomplete",
        description: "Pick a lot, set the number, and add a description before confirming.",
        variant: "destructive",
      });
      return;
    }
    const corrections: Record<string, any> = {
      lotCode: {
        lotCatalogId: lotCode.lotCatalogId,
        lotRefText: lotCode.lotRefText.trim().toUpperCase(),
        lotSequence: lotCode.lotSequence,
        lotDescription: lotCode.lotDescription.trim(),
      },
    };
    if (devis.manualIntakeReviewRequired) corrections.manualReviewConfirmed = manualReviewConfirmed;
    if (sourceTotalsReason.trim()) corrections.sourceTotalsReason = sourceTotalsReason.trim();
    if (editValues.amountHt !== (devis.amountHt ?? "")) corrections.amountHt = editValues.amountHt;
    if (editValues.amountTtc !== (devis.amountTtc ?? "")) corrections.amountTtc = editValues.amountTtc;
    if (editValues.devisNumber !== (devis.devisNumber ?? "")) corrections.devisNumber = editValues.devisNumber;
    if (editValues.descriptionFr !== (devis.descriptionFr ?? "")) corrections.descriptionFr = editValues.descriptionFr;
    if (editValues.dateSent !== (devis.dateSent ?? "")) corrections.dateSent = editValues.dateSent;
    const trimmedFee = editValues.feePercentageOverride.trim();
    const currentFee = devis.feePercentageOverride ?? "";
    if (trimmedFee !== currentFee) {
      if (trimmedFee === "") {
        corrections.feePercentageOverride = null;
      } else {
        const parsed = parseFloat(trimmedFee);
        if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) {
          toast({
            title: "Invalid commission rate",
            description: "Enter a number between 0 and 100, or leave blank to use the project rate.",
            variant: "destructive",
          });
          return;
        }
        corrections.feePercentageOverride = parsed;
      }
    }

    if (draftContractorId && draftContractorId !== initialContractorId) {
      try {
        await apiRequest("PATCH", `/api/devis/${devisId}`, { contractorId: draftContractorId });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        toast({ title: "Could not update contractor", description: message, variant: "destructive" });
        return;
      }
    }

    confirmMutation.mutate(corrections);
  };

  const updateField = (field: string, value: string) => {
    setEditValues(prev => ({ ...prev, [field]: value }));
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !confirmMutation.isPending && !discardMutation.isPending) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto overscroll-contain" data-testid="dialog-draft-review">
        <DialogHeader>
          <DialogTitle className="text-[16px] font-black uppercase tracking-tight flex items-center gap-3 flex-wrap">
            Review AI Extraction
            <ConfidenceIndicator score={confidenceScore} />
          </DialogTitle>
          <DialogDescription className="text-[11px]">
            Verify AI-extracted values before confirming. Edit any incorrect fields.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
          {devis.manualIntakeReviewRequired && (
            <label className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
              <Checkbox
                checked={manualReviewConfirmed}
                onCheckedChange={(value) => setManualReviewConfirmed(value === true)}
                data-testid={`checkbox-manual-devis-review-${devis.id}`}
              />
              <span>I reviewed this manually submitted PDF and verified its contractor, code, description, HT, and TTC values.</span>
            </label>
          )}
          {devis.pdfStorageKey && (
            <label className="block space-y-1 text-xs">
              <span>Reason for completing missing PDF totals</span>
              <Textarea value={sourceTotalsReason} onChange={event => setSourceTotalsReason(event.target.value)}
                maxLength={2000} data-testid="source-totals-reason"
                placeholder="If filling missing totals, describe where you verified them in the original PDF." />
              <span className="text-muted-foreground">Only missing extraction values can be completed. Recorded contractor figures cannot be amended. Your reason is kept in the audit trail.</span>
            </label>
          )}
          {lotRefWarnings.length > 0 && (
            <LotReferenceWarningBanner
              warnings={lotRefWarnings}
              projectId={projectId}
              devisId={devisId}
              isArchived={isArchived}
            />
          )}
          <ContractorAdvisoryBanner
            warnings={contractorAdvisories}
            devisId={devisId}
            isArchived={isArchived}
            onChooseContractor={handleChooseContractor}
          />
          <LineFragmentWarningBanner
            warnings={lineFragmentWarnings}
            devisId={devisId}
            lineItems={fragmentLineItems}
          />
          <GenericValidationWarningsList warnings={warnings} />

          <div className="space-y-1.5">
            <TechnicalLabel>Persisted Advisories</TechnicalLabel>
            <AdvisoriesList subject={{ type: "devis", id: devisId }} />
          </div>

          <div className="space-y-1.5" ref={contractorSectionRef}>
            <TechnicalLabel>Contractor</TechnicalLabel>
            <ContractorSelect
              contractors={contractors}
              value={draftContractorId}
              onChange={setDraftContractorId}
              disabled={isArchived}
              testId="select-draft-contractor"
              className="text-[11px]"
            />
            {draftContractorId !== initialContractorId && (
              <p className="text-[10px] text-amber-700" data-testid="text-draft-contractor-changed">
                Contractor will be reassigned when you confirm.
              </p>
            )}
          </div>

          <LotCodeComposer
            projectId={projectId}
            excludeDevisId={devisId}
            value={lotCode}
            onChange={setLotCode}
            forcedNextLotSequence={forcedNextLotSequence}
            testIdPrefix="draft-devis-code"
          />
          {fieldWarnings("devisCode").map((w, i) => (
            <Badge key={i} variant="outline" className={`text-[8px] ${w.severity === "error" ? "border-rose-300 text-rose-600" : "border-amber-300 text-amber-600"}`}>
              {w.severity}: devis code · {w.message ?? ""}
            </Badge>
          ))}
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <TechnicalLabel>Devis Number (supplier ref)</TechnicalLabel>
              {fieldWarnings("devisNumber").map((w, i) => (
                <Badge key={i} variant="outline" className={`text-[8px] ${w.severity === "error" ? "border-rose-300 text-rose-600" : "border-amber-300 text-amber-600"}`}>
                  {w.severity}
                </Badge>
              ))}
            </div>
            <Input
              value={editValues.devisNumber}
              onChange={(e) => updateField("devisNumber", e.target.value)}
              className="text-[11px]"
              data-testid="input-draft-devis-number"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <TechnicalLabel>Description</TechnicalLabel>
              {fieldWarnings("descriptionFr").map((w, i) => (
                <Badge key={i} variant="outline" className={`text-[8px] ${w.severity === "error" ? "border-rose-300 text-rose-600" : "border-amber-300 text-amber-600"}`}>
                  {w.severity}
                </Badge>
              ))}
            </div>
            <Textarea
              value={editValues.descriptionFr}
              onChange={(e) => updateField("descriptionFr", e.target.value)}
              className="text-[11px] resize-none"
              rows={2}
              data-testid="input-draft-description"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <TechnicalLabel>Amount HT</TechnicalLabel>
                {fieldWarnings("amountHt").map((w, i) => (
                  <Badge key={i} variant="outline" className={`text-[8px] ${w.severity === "error" ? "border-rose-300 text-rose-600" : "border-amber-300 text-amber-600"}`}>
                    {w.severity}
                  </Badge>
                ))}
              </div>
              <Input
                type="number"
                step="0.01"
                value={editValues.amountHt}
                onChange={(e) => updateField("amountHt", e.target.value)}
                className="text-[11px]"
                data-testid="input-draft-amount-ht"
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <TechnicalLabel>Amount TTC</TechnicalLabel>
                {fieldWarnings("amountTtc").map((w, i) => (
                  <Badge key={i} variant="outline" className={`text-[8px] ${w.severity === "error" ? "border-rose-300 text-rose-600" : "border-amber-300 text-amber-600"}`}>
                    {w.severity}
                  </Badge>
                ))}
              </div>
              <Input
                type="number"
                step="0.01"
                value={editValues.amountTtc}
                onChange={(e) => updateField("amountTtc", e.target.value)}
                className="text-[11px]"
                data-testid="input-draft-amount-ttc"
              />
            </div>
          </div>

          <TvaDerivedHint
            amountHt={editValues.amountHt}
            amountTtc={editValues.amountTtc}
            testId="text-draft-tva-derived"
          />

          <div className="space-y-1">
            <TechnicalLabel>Date</TechnicalLabel>
            <Input
              type="date"
              value={editValues.dateSent}
              onChange={(e) => updateField("dateSent", e.target.value)}
              className="text-[11px]"
              data-testid="input-draft-date"
            />
          </div>

          <div className="space-y-1">
            <TechnicalLabel>Architect Commission Override (%)</TechnicalLabel>
            <Input
              value={editValues.feePercentageOverride}
              onChange={(e) => updateField("feePercentageOverride", e.target.value)}
              className="text-[11px]"
              placeholder="Leave blank to use project rate"
              inputMode="decimal"
              data-testid="input-draft-fee-override"
            />
            <p className="text-[10px] text-muted-foreground">
              Blank = inherit project rate. Enter <strong>0</strong> for any
              devis the firm doesn't charge a commission on.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 border-rose-200 text-rose-600"
            onClick={() => discardMutation.mutate()}
            disabled={discardMutation.isPending || confirmMutation.isPending || isArchived}
            data-testid="button-discard-draft"
          >
            <Trash2 size={12} />
            <span className="text-[9px] font-bold uppercase tracking-widest">
              {discardMutation.isPending ? "Discarding..." : "Discard"}
            </span>
          </Button>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={confirmMutation.isPending || discardMutation.isPending}
              data-testid="button-cancel-draft-review"
            >
              <span className="text-[9px] font-bold uppercase tracking-widest">Review Later</span>
            </Button>
            <Button
              size="sm"
              onClick={handleConfirm}
              disabled={confirmMutation.isPending || discardMutation.isPending || isArchived || !isLotCodeValueComplete(lotCode) || (devis.manualIntakeReviewRequired && !manualReviewConfirmed)}
              data-testid="button-confirm-draft"
            >
              <Check size={12} />
              <span className="text-[9px] font-bold uppercase tracking-widest">
                {confirmMutation.isPending ? "Confirming..." : "Confirm"}
              </span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const CHECK_COLORS: Record<string, { bg: string; border: string; ring: string; row: string }> = {
  // `bg`/`ring` style the status PILL. `border` is the 3px coloured stripe on
  // the left edge of the row. `row` is the subtle background wash applied to
  // the whole <tr> so flagged lines pop at-a-glance — this matches the
  // `rowTint` helper from the canvas-approved Variant B mockup
  // (artifacts/mockup-sandbox/src/components/mockups/devis-checks/_shared.tsx).
  green: { bg: "bg-emerald-500", border: "border-l-emerald-500", ring: "ring-emerald-300", row: "bg-emerald-50/30" },
  amber: { bg: "bg-amber-400", border: "border-l-amber-400", ring: "ring-amber-200", row: "bg-amber-50/40" },
  red: { bg: "bg-rose-500", border: "border-l-rose-500", ring: "ring-rose-300", row: "bg-rose-50/40" },
  unchecked: { bg: "", border: "border-l-transparent", ring: "", row: "" },
};

function LineItemWithCheck({
  li,
  onUpdate,
  devisId,
  projectId,
  quotationLines,
  openCheck,
  onSaveCheckQuery,
  disabled = false,
  isWorkingLine = false,
  isFlashing = false,
  onActivateLine,
}: {
  li: DevisLineItem;
  onUpdate: (data: Record<string, string>) => Promise<unknown> | unknown;
  devisId: number;
  projectId: string;
  quotationLines: DevisLineItem[];
  openCheck: { id: number; query: string; status: string } | null;
  onSaveCheckQuery: (checkId: number, query: string, expectedQuery: string) => Promise<unknown>;
  disabled?: boolean;
  isWorkingLine?: boolean;
  isFlashing?: boolean;
  onActivateLine?: (lineNumber: number, lineItemId: number) => void;
}) {
  const { toast } = useToast();
  const status = li.checkStatus || "unchecked";
  const notes = li.checkNotes || "";
  const colors = CHECK_COLORS[status] || CHECK_COLORS.unchecked;
  const [notesOpen, setNotesOpen] = useState(!!notes);

  // Variant B inline-popover state. Opens when the architect clicks the red
  // status button (after the line PATCH auto-creates the check server-side
  // and we've refetched checks so `openCheck` populates), or when clicking
  // the rose "QUESTION RÉDIGÉE" pill on a line that already has a draft.
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [popoverDraft, setPopoverDraft] = useState("");
  const [popoverOriginal, setPopoverOriginal] = useState("");
  const [pendingOpenAfterFlag, setPendingOpenAfterFlag] = useState(false);
  const [savingPopover, setSavingPopover] = useState(false);
  const [pendingFlag, setPendingFlag] = useState<string | null>(null);
  const [changingFlag, setChangingFlag] = useState(false);

  // Once the just-toggled-red check arrives via refetch, seed the draft
  // from the server's auto-suggested query and open the popover.
  useEffect(() => {
    if (pendingOpenAfterFlag && openCheck) {
      setPopoverDraft(openCheck.query);
      setPopoverOriginal(openCheck.query);
      setPopoverOpen(true);
      setPendingOpenAfterFlag(false);
    }
  }, [pendingOpenAfterFlag, openCheck]);

  // Esc closes the popover.
  useEffect(() => {
    if (!popoverOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !savingPopover &&
        (popoverDraft === popoverOriginal || window.confirm("Discard your unsaved question changes?"))) setPopoverOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [popoverOpen, popoverDraft, popoverOriginal, savingPopover]);

  const fireUpdate = (data: Record<string, string>) => {
    void Promise.resolve(onUpdate(data)).catch(() => {});
  };

  const applyStatus = async (next: string, withdraw = false) => {
    setChangingFlag(true);
    try {
      if (withdraw && openCheck) {
        await apiRequest("POST", `/api/devis-checks/${openCheck.id}/drop`, {});
      }
      await Promise.resolve(onUpdate({ checkStatus: next }));
      await queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "checks"] });
      if (next === "red" || next === "amber") setPendingOpenAfterFlag(true);
      else setPopoverOpen(false);
      setPendingFlag(null);
    } catch (err) {
      toast({ title: "Unable to update question", description: err instanceof Error ? err.message : "Please try again.", variant: "destructive" });
    } finally {
      setChangingFlag(false);
    }
  };

  const toggleStatus = async (newStatus: string) => {
    if (disabled || changingFlag || savingPopover) return;
    if (popoverOpen && popoverDraft !== popoverOriginal && !window.confirm("Discard your unsaved question changes?")) return;
    const next = status === newStatus ? "unchecked" : newStatus;
    if (openCheck && openCheck.status !== "dropped" && openCheck.status !== "resolved"
      && (next === "unchecked" || next === "green")) {
      setPendingFlag(next);
      return;
    }
    await applyStatus(next);
  };

  const openExistingPopover = () => {
    if (!openCheck) return;
    setPopoverDraft(openCheck.query);
    setPopoverOriginal(openCheck.query);
    setPopoverOpen(true);
  };

  const cancelPopover = () => {
    if (savingPopover) return;
    if (popoverDraft !== popoverOriginal && !window.confirm("Discard your unsaved question changes?")) return;
    setPopoverOpen(false);
    setPopoverDraft("");
  };

  const savePopover = async () => {
    if (!openCheck || savingPopover) return;
    const next = popoverDraft.trim();
    if (!next) {
      cancelPopover();
      return;
    }
    setSavingPopover(true);
    try {
      await onSaveCheckQuery(openCheck.id, next, popoverOriginal);
      setPopoverOpen(false);
      setPopoverDraft("");
    } catch (err) {
      toast({
        title: "Impossible d'enregistrer la question",
        description: err instanceof Error ? err.message : "Veuillez réessayer.",
        variant: "destructive",
      });
    } finally {
      setSavingPopover(false);
    }
  };

  const enterDescEdit = () => {
    if (disabled) return;
    window.dispatchEvent(new CustomEvent("quotation-review-open", { detail: devisId }));
  };

  return (
    <>
      <tr
        id={`line-anchor-lines-${devisId}-${li.lineNumber}`}
        onClick={() => onActivateLine?.(li.lineNumber, li.id)}
        onFocusCapture={() => onActivateLine?.(li.lineNumber, li.id)}
        className={`border-l-[3px] ${colors.border} ${colors.row} transition-colors duration-500 ${
          isFlashing ? "bg-[#C1A27B]/25" : isWorkingLine ? "bg-[#C1A27B]/[0.08]" : ""
        }`}
      >
        <td className="py-1.5 px-2 text-[11px] align-top">{li.lineNumber}</td>
        <td className="py-1.5 px-2 text-[11px] align-top">
            <div
              role={disabled ? undefined : "button"}
              tabIndex={disabled ? -1 : 0}
              onClick={enterDescEdit}
              onKeyDown={(e) => {
                if (disabled) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  enterDescEdit();
                }
              }}
              className={`whitespace-normal rounded px-1 -mx-1 outline-hidden ${disabled ? "" : "cursor-pointer hover:bg-[#c1a27b]/10 focus:ring-2 focus:ring-[#c1a27b]/40"}`}
              title={disabled ? undefined : "Review/edit in working quotation"}
              data-testid={`cell-line-description-${li.id}`}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span>{li.description}</span>
                {openCheck && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); openExistingPopover(); }}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[9px] font-bold uppercase tracking-widest hover:bg-rose-200"
                    title={openCheck.query}
                    data-testid={`badge-question-redigee-${li.id}`}
                  >
                    <MessageSquare size={9} /> {openCheck.status === "open" ? "View / edit question" : openCheck.status === "dropped" ? "Withdrawn question" : "View question"}
                  </button>
                )}
              </div>
            </div>
          <DuplicateExtractionCorrection
            devisId={devisId}
            projectId={projectId}
            line={li}
            lines={quotationLines}
            disabled={disabled || popoverOpen || savingPopover}
          />
        </td>
        <td className="py-1.5 px-2 text-[11px] text-right">{li.quantity}</td>
        <td className="py-1.5 px-2 text-[11px] text-right">{li.unitPriceHt ? <Amount value={parseFloat(li.unitPriceHt)} denomination="HT" /> : "-"}</td>
        <td className="py-1.5 px-2 text-[11px] text-right font-medium"><Amount value={parseFloat(li.totalHt)} denomination="HT" /></td>
        <td className="py-1.5 px-2 relative">
          <AlertDialog open={pendingFlag !== null} onOpenChange={(open) => { if (!open && !changingFlag) setPendingFlag(null); }}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>This line has a saved contractor question</AlertDialogTitle>
                <AlertDialogDescription>
                  Changing the line colour does not remove its question. Keep it linked, or explicitly withdraw an unsent draft. Withdrawn questions remain available to read and restore.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <p className="whitespace-pre-wrap text-sm">{openCheck?.query}</p>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={changingFlag}>Cancel</AlertDialogCancel>
                {openCheck?.status === "open" && <Button variant="destructive" disabled={changingFlag}
                  onClick={() => pendingFlag !== null && void applyStatus(pendingFlag, true)}>Withdraw question</Button>}
                <Button disabled={changingFlag}
                  onClick={() => pendingFlag !== null && void applyStatus(pendingFlag)}>Keep question</Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          {popoverOpen && openCheck && (
            <div
              className="absolute right-2 top-9 z-30 w-[380px] rounded-xl border-2 border-rose-300 bg-white shadow-xl p-3 text-left"
              data-testid={`popover-check-editor-${li.id}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[9px] font-bold uppercase tracking-widest text-rose-700">Question à l'entreprise</span>
                <button
                  type="button"
                  className="text-rose-400 hover:text-rose-600"
                  onClick={cancelPopover}
                  aria-label="Fermer"
                  data-testid={`button-popover-close-${li.id}`}
                >
                  <X size={14} />
                </button>
              </div>
              <p className="text-[10px] text-slate-500 mb-1.5">
                Ligne {li.lineNumber} · <Amount value={parseFloat(li.totalHt)} denomination="HT" />
              </p>
              <Textarea
                autoFocus
                readOnly={disabled || openCheck.status !== "open"}
                value={popoverDraft}
                onChange={(e) => setPopoverDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void savePopover();
                  }
                }}
                rows={3}
                className="text-[11px] min-h-[68px]"
                disabled={savingPopover}
                data-testid={`textarea-popover-query-${li.id}`}
              />
              <div className="flex items-center justify-end gap-1.5 mt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-[10px]"
                  onClick={cancelPopover}
                  disabled={savingPopover}
                  data-testid={`button-popover-cancel-${li.id}`}
                >
                  Annuler
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 px-2.5 text-[10px] bg-rose-600 hover:bg-rose-700 text-white"
                  onClick={savePopover}
                  disabled={disabled || openCheck.status !== "open" || savingPopover || !popoverDraft.trim()}
                  data-testid={`button-popover-save-${li.id}`}
                >
                  {savingPopover ? <Loader2 size={10} className="animate-spin" /> : "Enregistrer"}
                </Button>
              </div>
              {openCheck.status === "dropped" && <Button size="sm" disabled={disabled || savingPopover} onClick={async () => {
                setSavingPopover(true);
                try {
                  await apiRequest("POST", `/api/devis-checks/${openCheck.id}/restore`, {});
                  await queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "checks"] });
                  setPopoverOpen(false);
                } catch (err) {
                  toast({ title: "Unable to restore question", description: err instanceof Error ? err.message : "Please try again.", variant: "destructive" });
                } finally { setSavingPopover(false); }
              }}>Restore question</Button>}
              {openCheck.status !== "open" && openCheck.status !== "dropped" &&
                <p className="text-xs text-slate-600 mt-2">Sent questions are read-only. Add amendments in the contractor conversation below.</p>}
            </div>
          )}
          <div className="flex items-center justify-end gap-1">
            {openCheck && <Button type="button" variant="outline" size="sm"
              className="h-7 px-2 text-[10px] border-rose-400 text-rose-700 bg-rose-50"
              onClick={openExistingPopover} data-testid={`button-edit-question-${li.id}`}>
              <MessageSquare size={12} className="mr-1" />{openCheck.status === "open" ? "View / edit" : "View question"}
            </Button>}
            <Input
              type="number"
              className="h-6 w-16 text-[10px] text-right inline-block"
              defaultValue={li.percentComplete ?? "0"}
              min={0}
              max={100}
              step={5}
              onBlur={(e) => { if (!disabled) fireUpdate({ percentComplete: e.target.value }); }}
              disabled={disabled}
              data-testid={`input-line-progress-${li.id}`}
            />
            <div className="flex items-center gap-0.5 ml-1">
              <button
                className={`w-6 h-6 rounded-md border-2 transition-all flex items-center justify-center ${status === "green" ? "bg-emerald-500 border-emerald-600 ring-2 ring-emerald-300" : "border-emerald-400 hover:bg-emerald-50"} ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
                onClick={() => toggleStatus("green")}
                disabled={disabled}
                title="Approved"
                data-testid={`button-check-green-${li.id}`}
              >
                {status === "green" && <Check size={12} className="text-white" />}
              </button>
              <button
                className={`w-6 h-6 rounded-md border-2 transition-all flex items-center justify-center ${status === "amber" ? "bg-amber-400 border-amber-500 ring-2 ring-amber-200" : "border-amber-400 hover:bg-amber-50"} ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
                onClick={() => toggleStatus("amber")}
                disabled={disabled}
                title="Questioned"
                data-testid={`button-check-amber-${li.id}`}
              >
                {status === "amber" && <span className="text-white text-[10px] font-bold">?</span>}
              </button>
              <button
                className={`w-6 h-6 rounded-md border-2 transition-all flex items-center justify-center ${status === "red" ? "bg-rose-500 border-rose-600 ring-2 ring-rose-300" : "border-rose-400 hover:bg-rose-50"} ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
                onClick={() => toggleStatus("red")}
                disabled={disabled}
                title="Rejected"
                data-testid={`button-check-red-${li.id}`}
              >
                {status === "red" && <span className="text-white text-[10px] font-bold">✕</span>}
              </button>
            </div>
            <button
              className={`w-6 h-6 rounded-md border transition-all flex items-center justify-center ml-0.5 ${notesOpen ? "bg-[#c1a27b]/10 border-[#c1a27b] text-[#c1a27b]" : notes ? "border-[#c1a27b]/50 text-[#c1a27b]" : "border-gray-200 text-gray-400 hover:text-[#c1a27b] hover:border-[#c1a27b]/50"}`}
              onClick={() => setNotesOpen(!notesOpen)}
              title={notesOpen ? "Hide notes" : "Show notes"}
              data-testid={`button-toggle-notes-${li.id}`}
            >
              <FileText size={11} />
            </button>
          </div>
        </td>
      </tr>
      {notesOpen && (
        <tr className={`border-l-[3px] ${colors.border}`}>
          <td colSpan={6} className="px-2 pb-2 pt-0.5">
            <input
              type="text"
              className="w-full h-7 px-3 text-[11px] rounded-lg border-2 outline-hidden transition-colors bg-white disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ borderColor: "#c1a27b" }}
              placeholder="Internal line notes — edit the contractor question using View / edit"
              defaultValue={notes}
              onBlur={(e) => {
                if (disabled) return;
                if (e.target.value !== notes) {
                  fireUpdate({ checkNotes: e.target.value });
                }
              }}
              disabled={disabled}
              data-testid={`input-line-notes-${li.id}`}
            />
          </td>
        </tr>
      )}
      {!notesOpen && notes && (
        <tr className={`border-l-[3px] ${colors.border}`}>
          <td colSpan={6} className="px-2 pb-1 pt-0">
            <p className="text-[10px] text-[#c1a27b] italic truncate cursor-pointer" onClick={() => setNotesOpen(true)} data-testid={`text-note-preview-${li.id}`}>
              {notes}
            </p>
          </td>
        </tr>
      )}
    </>
  );
}

type CheckMessage = { id: number; authorType: "architect" | "contractor" | "system"; authorName: string | null; body: string; createdAt: string | Date };
type CheckWithMessages = { id: number; devisId: number; lineItemId: number | null; status: string; query: string; origin: string; messages: CheckMessage[] };

const CHECK_STATUS_LABEL: Record<string, string> = {
  open: "Brouillon",
  awaiting_contractor: "En attente entreprise",
  awaiting_architect: "Réponse reçue",
  resolved: "Clôturé",
  dropped: "Abandonné",
};

const CHECK_STATUS_COLOR: Record<string, string> = {
  open: "bg-slate-100 text-slate-700 border-slate-300",
  awaiting_contractor: "bg-blue-50 text-blue-700 border-blue-200",
  awaiting_architect: "bg-amber-50 text-amber-700 border-amber-200",
  resolved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  dropped: "bg-slate-50 text-slate-400 border-slate-200",
};

type CheckTokenInfo = {
  id: number;
  createdAt: string | Date;
  lastUsedAt: string | Date | null;
  expiresAt: string | Date | null;
  revokedAt: string | Date | null;
};

function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

/**
 * Yellow non-blocking banner shown above the checks panel when the active
 * portal token's expiresAt falls within the next 7 days. Reuses the same
 * react-query key as TokenPanel so no extra network call is made (React
 * Query dedupes overlapping subscribers). Suppressed when there is no
 * token, the token is revoked (lifecycle revoke handles fully-invoiced
 * devis), the token is already expired, or expiry is further than the
 * 7-day threshold. After a successful extend, the shared query key is
 * invalidated so the banner recalculates and disappears on its own.
 */
export const LAPSING_THRESHOLD_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Pure helper — exported for unit tests. Returns the banner copy + days
 * remaining when the active token's expiry falls within the threshold,
 * or null when the banner should be suppressed (no token, revoked,
 * missing/invalid expiry, already expired, or further out than the
 * threshold). Singular "1 jour" vs plural "X jours" is handled here.
 */
export function computeLapsingBannerState(
  token: Pick<CheckTokenInfo, "expiresAt" | "revokedAt"> | null | undefined,
  now: Date = new Date(),
  thresholdDays: number = LAPSING_THRESHOLD_DAYS,
): { daysRemaining: number; copy: string } | null {
  if (!token || token.revokedAt || !token.expiresAt) return null;
  const expiresAt = new Date(token.expiresAt);
  if (Number.isNaN(expiresAt.getTime())) return null;
  const msRemaining = expiresAt.getTime() - now.getTime();
  if (msRemaining <= 0) return null;
  if (msRemaining > thresholdDays * MS_PER_DAY) return null;
  const daysRemaining = Math.max(1, Math.ceil(msRemaining / MS_PER_DAY));
  const copy =
    daysRemaining === 1
      ? "Le lien partagé avec l'entreprise expire dans 1 jour."
      : `Le lien partagé avec l'entreprise expire dans ${daysRemaining} jours.`;
  return { daysRemaining, copy };
}

function LapsingTokenBanner({ devisId, isArchived }: { devisId: number; isArchived: boolean }) {
  const { toast } = useToast();
  const { isAuthenticated } = useAuth();
  const { data } = useQuery<{ token: CheckTokenInfo | null }>({
    queryKey: ["/api/devis", devisId, "check-token"],
    enabled: isAuthenticated,
  });

  const extendMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/devis/${devisId}/check-token/extend`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "check-token"] });
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "checks"] });
      toast({ title: "Lien prolongé de 90 jours" });
    },
    onError: (error: Error) =>
      toast({ title: "Erreur", description: error.message, variant: "destructive" }),
  });

  // Permission gate: only authenticated architects can extend the token
  // (the backend's /extend route is auth-guarded). If the session is not
  // authenticated we suppress the banner entirely so it never invites a
  // click that will fail.
  if (!isAuthenticated) return null;
  if (isArchived) return null;
  const state = computeLapsingBannerState(data?.token ?? null);
  if (!state) return null;

  return (
    <div
      className="flex items-center justify-between gap-3 flex-wrap rounded-lg border border-amber-300 bg-amber-50 p-2.5"
      data-testid={`banner-token-lapsing-${devisId}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle size={14} className="text-amber-600 shrink-0" />
        <p
          className="text-[11px] font-medium text-amber-900"
          data-testid={`text-token-lapsing-${devisId}`}
        >
          {state.copy}
        </p>
      </div>
      <Button
        size="sm"
        variant="outline"
        className="h-7 text-[9px] font-bold uppercase tracking-widest border-amber-400 text-amber-900 hover:bg-amber-100"
        onClick={() => extendMutation.mutate()}
        disabled={extendMutation.isPending}
        data-testid={`button-extend-lapsing-token-${devisId}`}
      >
        {extendMutation.isPending ? "…" : "Prolonger de 90 jours"}
      </Button>
    </div>
  );
}

function TokenPanel({ devisId, projectId, isArchived }: { devisId: number; projectId: string; isArchived: boolean }) {
  const { toast } = useToast();
  const [copyConfirmOpen, setCopyConfirmOpen] = useState(false);
  const { data, isLoading } = useQuery<{ token: CheckTokenInfo | null }>({
    queryKey: ["/api/devis", devisId, "check-token"],
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "check-token"] });
    queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "checks"] });
  };

  const extendMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/devis/${devisId}/check-token/extend`, {});
      return res.json();
    },
    onSuccess: () => { invalidate(); toast({ title: "Lien prolongé" }); },
    onError: (error: Error) => toast({ title: "Erreur", description: error.message, variant: "destructive" }),
  });

  const revokeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/devis/${devisId}/check-token/revoke`, {});
      return res.json();
    },
    onSuccess: () => { invalidate(); toast({ title: "Lien révoqué" }); },
    onError: (error: Error) => toast({ title: "Erreur", description: error.message, variant: "destructive" }),
  });

  // "Copier le lien" — issues a fresh token and copies the raw URL to the
  // clipboard so the architect can share it via WhatsApp / SMS / etc. Always
  // rotates: previous tokens cannot be recovered (hash-only storage), so the
  // confirm dialog warns the user before invalidating any link already sent.
  const copyMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/devis/${devisId}/check-token/issue-for-copy`, {});
      return res.json() as Promise<{ portalUrl: string }>;
    },
    onSuccess: async (data) => {
      try {
        await navigator.clipboard.writeText(data.portalUrl);
        toast({
          title: "Lien copié",
          description: "Le nouveau lien contractant est dans le presse-papiers.",
        });
      } catch {
        // Clipboard write can fail in non-secure contexts or when the tab is
        // not focused — surface the URL in the toast so the user can copy it
        // manually rather than losing the freshly issued link.
        toast({
          title: "Lien généré (copie manuelle)",
          description: data.portalUrl,
        });
      }
      invalidate();
      setCopyConfirmOpen(false);
    },
    onError: (error: Error) => {
      toast({ title: "Erreur", description: error.message, variant: "destructive" });
      setCopyConfirmOpen(false);
    },
  });

  if (isLoading) return null;
  const token = data?.token ?? null;
  const isRevoked = !!token?.revokedAt;
  const isExpired = !!(token?.expiresAt && new Date(token.expiresAt).getTime() <= Date.now());
  const hasActiveLink = !!token && !isRevoked && !isExpired;
  const stateLabel = !token
    ? "Aucun lien émis"
    : isRevoked
      ? "Révoqué"
      : isExpired
        ? "Expiré"
        : "Actif";
  const stateColor = !token || isRevoked || isExpired
    ? "bg-slate-100 text-slate-600 border-slate-300"
    : "bg-emerald-50 text-emerald-700 border-emerald-200";

  return (
    <div
      className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2"
      data-testid={`section-token-panel-${devisId}`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-700">Lien contractant</span>
          <span
            className={`px-2 py-0.5 rounded-full border text-[9px] font-bold uppercase tracking-wide ${stateColor}`}
            data-testid={`status-token-${devisId}`}
          >
            {stateLabel}
          </span>
        </div>
        {!isArchived && (
          <div className="flex items-center gap-1.5">
            {/* Copier le lien — always available so the architect can grab a
                share URL even when no link has ever been emailed (e.g. to send
                via WhatsApp before the email round). Always rotates the token
                because raw values aren't recoverable from the hash, so we
                confirm first to make the impact explicit. */}
            <Button
              variant="outline"
              size="sm"
              className="h-6 text-[9px] font-bold uppercase tracking-widest gap-1"
              onClick={() => setCopyConfirmOpen(true)}
              disabled={copyMutation.isPending}
              data-testid={`button-copy-token-link-${devisId}`}
            >
              <Copy size={10} />
              {copyMutation.isPending ? "…" : "Copier le lien"}
            </Button>
            {token && !isRevoked && (
              <>
                {/* Prolonger only makes sense on a still-valid token. The backend
                    rejects extending an expired token with 409 (lapsed links must
                    be re-issued via Envoyer), so we hide the button to match. */}
                {!isExpired && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[9px] font-bold uppercase tracking-widest"
                    onClick={() => extendMutation.mutate()}
                    disabled={extendMutation.isPending}
                    data-testid={`button-extend-token-${devisId}`}
                  >
                    {extendMutation.isPending ? "…" : "Prolonger"}
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 text-[9px] font-bold uppercase tracking-widest border-rose-300 text-rose-700 hover:bg-rose-50"
                  onClick={() => revokeMutation.mutate()}
                  disabled={revokeMutation.isPending}
                  data-testid={`button-revoke-token-${devisId}`}
                >
                  {revokeMutation.isPending ? "…" : "Révoquer"}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      <AlertDialog open={copyConfirmOpen} onOpenChange={(o) => { if (!copyMutation.isPending) setCopyConfirmOpen(o); }}>
        <AlertDialogContent data-testid={`dialog-confirm-copy-token-${devisId}`}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {hasActiveLink ? "Régénérer et copier le lien ?" : "Émettre un nouveau lien ?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {hasActiveLink
                ? "Un nouveau lien sera généré et copié dans le presse-papiers. Le lien actif actuel cessera immédiatement de fonctionner — tout email déjà envoyé deviendra inopérant."
                : "Un lien contractant sera généré et copié dans le presse-papiers. Vous pourrez ensuite le partager via WhatsApp, SMS ou tout autre canal."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid={`button-cancel-copy-token-${devisId}`}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); copyMutation.mutate(); }}
              disabled={copyMutation.isPending}
              data-testid={`button-confirm-copy-token-${devisId}`}
            >
              {copyMutation.isPending ? "Génération…" : hasActiveLink ? "Régénérer et copier" : "Émettre et copier"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {token && (
        <div className="grid grid-cols-3 gap-2 text-[10px] text-slate-600">
          <div>
            <div className="text-slate-400 uppercase tracking-wide text-[9px]">Émis</div>
            <div data-testid={`text-token-created-${devisId}`}>{formatDateTime(token.createdAt)}</div>
          </div>
          <div>
            <div className="text-slate-400 uppercase tracking-wide text-[9px]">Dernier accès</div>
            <div data-testid={`text-token-last-used-${devisId}`}>{formatDateTime(token.lastUsedAt)}</div>
          </div>
          <div>
            <div className="text-slate-400 uppercase tracking-wide text-[9px]">
              {isRevoked ? "Révoqué" : "Expire"}
            </div>
            <div data-testid={`text-token-expires-${devisId}`}>
              {isRevoked
                ? formatDateTime(token.revokedAt)
                : token.expiresAt
                  ? formatDateTime(token.expiresAt)
                  : "Jamais"}
            </div>
          </div>
        </div>
      )}
      {!token && (
        <p className="text-[10px] text-slate-500" data-testid={`text-no-token-${devisId}`}>
          Aucun lien n'a encore été émis pour ce devis. Envoyez les questions à l'entreprise pour générer un lien.
        </p>
      )}
    </div>
  );
}

/**
 * AT2 client review portal panel — counterpart to TokenPanel for the
 * client side. The architect uses this to issue/rotate the client portal
 * token and deliver its secure URL directly to the client's inbox. The
 * compose flow makes the recipient and contextual note explicit before any
 * existing access link is rotated.
 */
type ClientCheckTokenInfo = {
  id: number;
  clientEmail: string;
  clientName: string | null;
  createdAt: string | Date | null;
  lastUsedAt: string | Date | null;
  expiresAt: string | Date | null;
  revokedAt: string | Date | null;
};

type ProjectClientContact = {
  id: number;
  clientName: string;
  clientContactName: string | null;
  clientContactEmail: string | null;
};

type ClientLinkDelivery = {
  communicationId: number;
  status: "sent" | "failed" | "awaiting_confirmation" | string;
  sentAt: string | Date | null;
  recipientEmail: string;
  recipientName: string | null;
};

export function ClientPortalPanel({
  devisId,
  projectId,
  isArchived,
}: {
  devisId: number;
  projectId: string;
  isArchived: boolean;
}) {
  const { toast } = useToast();
  const [issueOpen, setIssueOpen] = useState(false);
  const [emailDraft, setEmailDraft] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [messageDraft, setMessageDraft] = useState("");
  const [dialogStep, setDialogStep] = useState<"compose" | "review">("compose");
  const [emailErr, setEmailErr] = useState<string | null>(null);
  const [messageErr, setMessageErr] = useState<string | null>(null);

  const { data, isLoading } = useQuery<{ token: ClientCheckTokenInfo | null; delivery: ClientLinkDelivery | null }>({
    queryKey: ["/api/devis", devisId, "client-check-token"],
  });
  const { data: devis } = useQuery<Devis>({ queryKey: ["/api/devis", devisId] });

  // Project lookup just to seed the dialog defaults from the AT1 sign-off
  // contact fields. Cached centrally so this doesn't fan out per-devis on
  // pages that already query the project.
  const { data: project } = useQuery<ProjectClientContact>({
    queryKey: projectScopedKey(projectId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "client-check-token"] });
    queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "client-checks"] });
  };

  const issueMutation = useMutation({
    mutationFn: async (payload: { clientEmail: string; clientName?: string; message: string }) => {
      const res = await apiRequest(
        "POST",
        `/api/devis/${devisId}/client-check-token/issue`,
        payload,
      );
      return res.json() as Promise<{ token: ClientCheckTokenInfo; delivery: ClientLinkDelivery }>;
    },
    onSuccess: (resp) => {
      const awaitingConfirmation = resp.delivery.status === "awaiting_confirmation";
      toast({
        title: awaitingConfirmation ? "Gmail is confirming delivery" : "Link sent to client",
        description: awaitingConfirmation
          ? "Gmail accepted the email. Check again or retry safely in a short while."
          : `The quotation link was sent to ${resp.delivery.recipientEmail}.`,
      });
      invalidate();
      setIssueOpen(false);
      setDialogStep("compose");
      setMessageDraft("");
    },
    onError: (error: Error) => {
      invalidate();
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const resendMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/devis/${devisId}/client-check-token/resend`, {});
      return res.json() as Promise<{ token: ClientCheckTokenInfo; delivery: ClientLinkDelivery }>;
    },
    onSuccess: (resp) => {
      invalidate();
      toast({
        title: resp.delivery.status === "awaiting_confirmation"
          ? "Gmail is confirming delivery"
          : "Delivery retried",
        description: resp.delivery.status === "sent"
          ? `The quotation link was sent to ${resp.delivery.recipientEmail}.`
          : resp.delivery.status === "awaiting_confirmation"
            ? "Gmail accepted the email. Check again or retry safely in a short while."
          : "The delivery was retried. Check the delivery status before taking further action.",
      });
    },
    onError: (error: Error) => {
      invalidate();
      toast({ title: "Could not retry delivery", description: error.message, variant: "destructive" });
    },
  });

  const extendMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/devis/${devisId}/client-check-token/extend`, {});
      return res.json();
    },
    onSuccess: () => { invalidate(); toast({ title: "Client link extended" }); },
    onError: (error: Error) => toast({ title: "Error", description: error.message, variant: "destructive" }),
  });

  const revokeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/devis/${devisId}/client-check-token/revoke`, {});
      return res.json();
    },
    onSuccess: () => { invalidate(); toast({ title: "Client link revoked" }); },
    onError: (error: Error) => toast({ title: "Error", description: error.message, variant: "destructive" }),
  });

  if (isLoading) return null;
  const token = data?.token ?? null;
  const delivery = data?.delivery ?? null;
  const isRevoked = !!token?.revokedAt;
  const isExpired = !!(token?.expiresAt && new Date(token.expiresAt).getTime() <= Date.now());
  const hasActiveLink = !!token && !isRevoked && !isExpired;
  const stateLabel = !token
    ? "No link issued"
    : isRevoked
      ? "Revoked"
      : isExpired
        ? "Expired"
        : "Active";
  const stateColor = !token || isRevoked || isExpired
    ? "bg-slate-100 text-slate-600 border-slate-300"
    : "bg-emerald-50 text-emerald-700 border-emerald-200";

  function openIssueDialog() {
    setEmailDraft(token?.clientEmail ?? project?.clientContactEmail ?? "");
    setNameDraft(token?.clientName ?? project?.clientContactName ?? project?.clientName ?? "");
    setEmailErr(null);
    setMessageErr(null);
    setMessageDraft("");
    setDialogStep("compose");
    setIssueOpen(true);
  }

  function validateCompose() {
    const email = emailDraft.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setEmailErr("Invalid email address");
      return false;
    }
    if (messageDraft.trim().length < 10) {
      setMessageErr("Write a message of at least 10 characters.");
      return false;
    }
    setEmailErr(null);
    setMessageErr(null);
    return true;
  }

  function continueToReview() {
    if (validateCompose()) setDialogStep("review");
  }

  function submitIssue() {
    if (!validateCompose()) {
      setDialogStep("compose");
      return;
    }
    const email = emailDraft.trim();
    const name = nameDraft.trim();
    issueMutation.mutate({ clientEmail: email, clientName: name || undefined, message: messageDraft.trim() });
  }

  return (
    <div
      className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2"
      data-testid={`section-client-portal-panel-${devisId}`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-700">Client link</span>
          <span
            className={`px-2 py-0.5 rounded-full border text-[9px] font-bold uppercase tracking-wide ${stateColor}`}
            data-testid={`status-client-token-${devisId}`}
          >
            {stateLabel}
          </span>
        </div>
        {!isArchived && (
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-6 text-[9px] font-bold uppercase tracking-widest gap-1"
              onClick={() => {
                window.open(
                  `/api/devis/${devisId}/client-checks/portal-preview/shell`,
                  "_blank",
                  "noopener,noreferrer",
                );
              }}
              data-testid={`button-preview-client-portal-${devisId}`}
            >
              <Eye size={10} />
              Client-side preview
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-6 text-[9px] font-bold uppercase tracking-widest gap-1"
              onClick={openIssueDialog}
              disabled={issueMutation.isPending}
              data-testid={`button-send-to-client-${devisId}`}
            >
              <Send size={10} />
              {issueMutation.isPending ? "…" : "Send to client"}
            </Button>
            {token && !isRevoked && !isExpired && (
              <Button
                variant="outline"
                size="sm"
                className="h-6 text-[9px] font-bold uppercase tracking-widest"
                onClick={() => extendMutation.mutate()}
                disabled={extendMutation.isPending}
                data-testid={`button-extend-client-token-${devisId}`}
              >
                {extendMutation.isPending ? "…" : "Extend"}
              </Button>
            )}
            {token && !isRevoked && (
              <Button
                variant="outline"
                size="sm"
                className="h-6 text-[9px] font-bold uppercase tracking-widest border-rose-300 text-rose-700 hover:bg-rose-50"
                onClick={() => revokeMutation.mutate()}
                disabled={revokeMutation.isPending}
                data-testid={`button-revoke-client-token-${devisId}`}
              >
                {revokeMutation.isPending ? "…" : "Revoke"}
              </Button>
            )}
          </div>
        )}
      </div>

      {token && (
        <div className="grid grid-cols-3 gap-2 text-[10px] text-slate-600">
          <div>
            <div className="text-slate-400 uppercase tracking-wide text-[9px]">Recipient</div>
            <div data-testid={`text-client-token-recipient-${devisId}`}>
              {token.clientName ? `${token.clientName} ` : ""}&lt;{token.clientEmail}&gt;
            </div>
          </div>
          <div>
            <div className="text-slate-400 uppercase tracking-wide text-[9px]">Last accessed</div>
            <div data-testid={`text-client-token-last-used-${devisId}`}>{formatDateTime(token.lastUsedAt)}</div>
          </div>
          <div>
            <div className="text-slate-400 uppercase tracking-wide text-[9px]">
              {isRevoked ? "Revoked" : "Expires"}
            </div>
            <div data-testid={`text-client-token-expires-${devisId}`}>
              {isRevoked
                ? formatDateTime(token.revokedAt)
                : token.expiresAt
                  ? formatDateTime(token.expiresAt)
                  : "Never"}
            </div>
          </div>
        </div>
      )}
      {delivery?.status === "sent" && (
        <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-2.5 py-2 text-[10px] text-emerald-900" data-testid={`client-link-delivery-sent-${devisId}`}>
          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p>
            Sent to <span className="font-semibold">{delivery.recipientName ? `${delivery.recipientName} · ` : ""}{delivery.recipientEmail}</span>
            {delivery.sentAt ? ` on ${formatDateTime(delivery.sentAt)}.` : "."}
          </p>
        </div>
      )}
      {delivery?.status === "awaiting_confirmation" && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-2 text-[10px] text-sky-950" data-testid={`client-link-delivery-confirming-${devisId}`}>
          <div className="flex gap-2">
            <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" />
            <p>
              <span className="font-semibold">Gmail is confirming delivery.</span>{" "}
              The email was accepted for {delivery.recipientEmail}; check again or retry safely in a short while.
            </p>
          </div>
          {!isArchived && (
            <Button variant="outline" size="sm" className="h-6 shrink-0 px-2 text-[9px] font-bold uppercase tracking-widest" onClick={() => resendMutation.mutate()} disabled={resendMutation.isPending} data-testid={`button-confirm-client-link-delivery-${devisId}`}>
              {resendMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
              <span className="ml-1">{resendMutation.isPending ? "Checking" : "Check again"}</span>
            </Button>
          )}
        </div>
      )}
      {delivery && delivery.status !== "sent" && delivery.status !== "awaiting_confirmation" && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[10px] text-amber-950" data-testid={`client-link-delivery-failed-${devisId}`}>
          <div className="flex gap-2">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <p>
              <span className="font-semibold">
                {delivery.status === "failed" ? "Delivery failed." : "Delivery pending."}
              </span>{" "}
              The link remains available, but {delivery.recipientEmail} has not yet received a confirmed email.
            </p>
          </div>
          {!isArchived && (
            <Button variant="outline" size="sm" className="h-6 shrink-0 px-2 text-[9px] font-bold uppercase tracking-widest" onClick={() => resendMutation.mutate()} disabled={resendMutation.isPending} data-testid={`button-retry-client-link-delivery-${devisId}`}>
              {resendMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
              <span className="ml-1">{resendMutation.isPending ? "Retrying" : "Retry"}</span>
            </Button>
          )}
        </div>
      )}
      {!token && (
        <p className="text-[10px] text-slate-500" data-testid={`text-no-client-token-${devisId}`}>
          No client link has been issued for this devis yet. Send a secure review link directly from this quotation.
        </p>
      )}

      <Dialog open={issueOpen} onOpenChange={(o) => { if (!issueMutation.isPending) { setIssueOpen(o); if (!o) setDialogStep("compose"); } }}>
        <DialogContent
          className="max-w-lg max-h-[90dvh] overflow-y-auto"
          data-testid={`dialog-send-to-client-${devisId}`}
          data-scroll-navigation-ignore=""
          // Translation/dictation extensions mount their widgets outside this
          // portal. Interacting with them must not dismiss the message draft.
          onInteractOutside={(event) => event.preventDefault()}
        >
          <DialogHeader>
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#0B2545] text-white">1</span>
              <span className={dialogStep === "review" ? "text-slate-400" : "text-[#0B2545]"}>Compose</span>
              <span className="h-px w-6 bg-slate-200" />
              <span className={`flex h-5 w-5 items-center justify-center rounded-full ${dialogStep === "review" ? "bg-[#0B2545] text-white" : "bg-slate-100 text-slate-500"}`}>2</span>
              <span className={dialogStep === "review" ? "text-[#0B2545]" : "text-slate-400"}>Review</span>
            </div>
            <DialogTitle>{dialogStep === "compose" ? "Send quotation link" : "Review email before sending"}</DialogTitle>
            <DialogDescription>
              {dialogStep === "compose"
                ? "Confirm the recipient and write the note that will accompany their secure quotation link."
                : "The recipient will receive this exact message and a secure link to review this quotation."}
            </DialogDescription>
          </DialogHeader>
          {dialogStep === "compose" ? <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                Client email address
              </label>
              <Input
                type="email"
                value={emailDraft}
                onChange={(e) => { setEmailDraft(e.target.value); if (emailErr) setEmailErr(null); }}
                placeholder="client@example.com"
                data-testid={`input-client-email-${devisId}`}
                disabled={issueMutation.isPending}
                autoFocus
              />
              {emailErr && (
                <p className="text-[10px] text-rose-700" data-testid={`text-client-email-error-${devisId}`}>
                  {emailErr}
                </p>
              )}
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                Client name (optional)
              </label>
              <Input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                placeholder="Mr / Mrs Smith"
                data-testid={`input-client-name-${devisId}`}
                disabled={issueMutation.isPending}
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">Message to client</label>
                <span className="text-[10px] text-slate-400">{messageDraft.length}/{CLIENT_LINK_MESSAGE_MAX_LENGTH.toLocaleString("en-GB")}</span>
              </div>
              <Textarea value={messageDraft} onChange={(e) => { setMessageDraft(e.target.value); if (messageErr) setMessageErr(null); }} placeholder="Explain what you would like the client to review." rows={8} className="min-h-48 resize-y" maxLength={CLIENT_LINK_MESSAGE_MAX_LENGTH} disabled={issueMutation.isPending} data-testid={`textarea-client-link-message-${devisId}`} />
              {messageErr && <p className="text-[10px] text-rose-700" data-testid={`text-client-message-error-${devisId}`}>{messageErr}</p>}
            </div>
          </div> : <div className="space-y-4" data-testid={`review-client-link-email-${devisId}`}>
            <div className="grid gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-[11px]">
              <div><span className="font-semibold text-slate-500">To</span><p className="mt-0.5 text-slate-800">{nameDraft.trim() || "Client"} &lt;{emailDraft.trim()}&gt;</p></div>
              <div><span className="font-semibold text-slate-500">Quotation</span><p className="mt-0.5 text-slate-800">{devis?.devisNumber || devis?.devisCode || `Devis #${devisId}`}</p></div>
              <div><span className="font-semibold text-slate-500">Access & expiry</span><p className="mt-0.5 text-slate-800">A secure link will be issued for this quotation. {hasActiveLink ? "The current active link will stop working immediately; the new link remains available until its recorded expiry." : "Client access ends at the link’s recorded expiry and can be extended or revoked from this panel."}</p></div>
            </div>
            <div><p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-600">Message</p><p className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-md border border-slate-200 bg-white p-3 text-[12px] leading-relaxed text-slate-800">{messageDraft.trim()}</p></div>
          </div>}
          <div className="flex justify-end gap-2 pt-2">
            {dialogStep === "review" && <Button variant="outline" onClick={() => setDialogStep("compose")} disabled={issueMutation.isPending} data-testid={`button-back-send-to-client-${devisId}`}>Back to edit</Button>}
            <Button
              variant="outline"
              onClick={() => setIssueOpen(false)}
              disabled={issueMutation.isPending}
              data-testid={`button-cancel-send-to-client-${devisId}`}
            >
              Cancel
            </Button>
            <Button
              onClick={dialogStep === "compose" ? continueToReview : submitIssue}
              disabled={issueMutation.isPending}
              data-testid={`button-confirm-send-to-client-${devisId}`}
            >
              {issueMutation.isPending
                ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />Sending…</>
                : dialogStep === "compose" ? "Review email" : "Send to client"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Project-scoped client share link (Task #388) — ONE link per project listing
// explicitly shared unsigned quotations and automatically visible signed ones.
// -----------------------------------------------------------------------------

type ProjectShareState = {
  token: ClientCheckTokenInfo | null;
  publishedDevisIds: number[];
  // Task #407 — true when the active link's URL can be re-copied (stored
  // encrypted at rest). False for pre-#407 links until the next rotate.
  canCopyLink?: boolean;
  // Task #410 — set when ArchiDoc recently (last 7 days) asked for the
  // client link and couldn't get it. Cleared by the next successful lookup.
  archidocLookupMiss?: { reason: "expired" | "rotate_required"; lastMissAt: string } | null;
  // Sealed client copies per quotation (count, outdated vs live content).
  clientCopies?: Record<number, ClientCopySummary>;
};

function useProjectShareState(projectId: string) {
  return useQuery<ProjectShareState>({
    queryKey: projectScopedKey(projectId, "client-share"),
    // One project-scoped request shared by the collapsed quotation controls.
    staleTime: 30_000,
  });
}

function invalidateProjectShare(projectId: string) {
  // Prefix invalidation also refreshes the audit-history query below.
  queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "client-share") });
  // Worksheet share panels read whether an active link exists.
  queryClient.invalidateQueries({ predicate: q => q.queryKey[0] === "/api/worksheets" && q.queryKey[2] === "client-share" });
}

// Task #394 — append-only audit trail of link actions (issue / rotate /
// extend / revoke / publish / unpublish), newest first.
type ProjectShareAuditEntry = {
  id: number;
  action: "issue" | "rotate" | "extend" | "revoke" | "publish" | "unpublish" | "update_copy" | "archidoc_lookup" | "budget_update";
  devisId: number | null;
  detail: string;
  createdAt: string;
};

const SHARE_AUDIT_ACTION_STYLES: Record<ProjectShareAuditEntry["action"], string> = {
  issue: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rotate: "bg-sky-50 text-sky-700 border-sky-200",
  extend: "bg-sky-50 text-sky-700 border-sky-200",
  revoke: "bg-rose-50 text-rose-700 border-rose-200",
  publish: "bg-emerald-50 text-emerald-700 border-emerald-200",
  unpublish: "bg-amber-50 text-amber-700 border-amber-200",
  update_copy: "bg-emerald-50 text-emerald-700 border-emerald-200",
  // Task #409 — ArchiDoc consumed the link (read-only, informational).
  archidoc_lookup: "bg-slate-50 text-slate-600 border-slate-200",
  budget_update: "bg-[#c1a27b]/10 text-[#0B2545] border-[#c1a27b]/40",
};

function ProjectShareHistory({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const { data } = useQuery<{ entries: ProjectShareAuditEntry[] }>({
    queryKey: projectScopedKey(projectId, "client-share", "audit"),
    enabled: open,
  });
  const entries = data?.entries ?? [];
  return (
    <div className="pt-1 border-t border-slate-100">
      <button
        type="button"
        className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 hover:text-slate-700"
        onClick={() => setOpen((o) => !o)}
        data-testid="button-toggle-project-share-history"
      >
        {open ? "Hide history" : "Show history"}
      </button>
      {open && (
        <div className="mt-1.5 space-y-1 max-h-48 overflow-y-auto" data-testid="list-project-share-history">
          {entries.length === 0 ? (
            <p className="text-[10px] text-slate-500" data-testid="text-project-share-history-empty">
              No link actions recorded yet.
            </p>
          ) : (
            entries.map((e) => (
              <div
                key={e.id}
                className="flex items-start gap-2 text-[10px] text-slate-600"
                data-testid={`row-project-share-history-${e.id}`}
              >
                <span
                  className={`shrink-0 px-1.5 py-0.5 rounded-full border text-[8px] font-bold uppercase tracking-wide ${SHARE_AUDIT_ACTION_STYLES[e.action] ?? "bg-slate-100 text-slate-600 border-slate-300"}`}
                >
                  {e.action === "budget_update" ? "Budget update" : e.action}
                </span>
                {e.action === "budget_update" ? <ClientBudgetAuditDetail detail={e.detail} /> : <span className="flex-1">{e.detail}</span>}
                <span className="shrink-0 text-slate-400">{formatDateTime(e.createdAt)}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function ProjectClientSharePanel({
  projectId,
  isArchived,
}: {
  projectId: string;
  isArchived: boolean;
}) {
  const { toast } = useToast();
  const [issueOpen, setIssueOpen] = useState(false);
  const [managementOpen, setManagementOpen] = useState(false);
  const [emailDraft, setEmailDraft] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [emailErr, setEmailErr] = useState<string | null>(null);

  const { data, isLoading } = useProjectShareState(projectId);
  const { data: project } = useQuery<ProjectClientContact>({
    queryKey: projectScopedKey(projectId),
  });

  const issueMutation = useMutation({
    mutationFn: async (payload: { clientEmail: string; clientName?: string }) => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/client-share/issue`, payload);
      return res.json() as Promise<{ shareUrl: string; clientEmail: string; clientName: string | null }>;
    },
    onSuccess: async (resp) => {
      try {
        await navigator.clipboard.writeText(resp.shareUrl);
        toast({
          title: "Project client link copied",
          description: `The link for ${resp.clientName ? resp.clientName + " " : ""}<${resp.clientEmail}> is in your clipboard.`,
        });
      } catch {
        toast({ title: "Project client link generated (copy manually)", description: resp.shareUrl });
      }
      invalidateProjectShare(projectId);
      setIssueOpen(false);
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const extendMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/client-share/extend`, {});
      return res.json();
    },
    onSuccess: () => { invalidateProjectShare(projectId); toast({ title: "Project client link extended" }); },
    onError: (error: Error) => toast({ title: "Error", description: error.message, variant: "destructive" }),
  });

  const revokeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/client-share/revoke`, {});
      return res.json();
    },
    onSuccess: () => { invalidateProjectShare(projectId); toast({ title: "Project client link revoked" }); },
    onError: (error: Error) => toast({ title: "Error", description: error.message, variant: "destructive" }),
  });

  // Task #407 — re-copy the live link any time. Read-only on the server
  // (never rotates or extends); the URL is fetched on demand, never cached
  // in the page.
  const copyLinkMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("GET", `/api/projects/${projectId}/client-share/link`);
      return res.json() as Promise<{ shareUrl: string }>;
    },
    onSuccess: async (resp) => {
      try {
        await navigator.clipboard.writeText(resp.shareUrl);
        toast({ title: "Project client link copied", description: "The live link is in your clipboard — nothing was sent to the client." });
      } catch {
        toast({ title: "Copy manually", description: resp.shareUrl });
      }
    },
    onError: (error: Error) => toast({ title: "Cannot copy link", description: error.message, variant: "destructive" }),
  });

  if (isLoading) return null;
  const token = data?.token ?? null;
  const publishedCount = data?.publishedDevisIds.length ?? 0;
  const isRevoked = !!token?.revokedAt;
  const isExpired = !!(token?.expiresAt && new Date(token.expiresAt).getTime() <= Date.now());
  const hasActiveLink = !!token && !isRevoked && !isExpired;
  const stateLabel = !token ? "No link issued" : isRevoked ? "Revoked" : isExpired ? "Expired" : "Active";
  const stateColor = !token || isRevoked || isExpired
    ? "bg-slate-100 text-slate-600 border-slate-300"
    : "bg-emerald-50 text-emerald-700 border-emerald-200";

  function openIssueDialog() {
    setEmailDraft(token?.clientEmail ?? project?.clientContactEmail ?? "");
    setNameDraft(token?.clientName ?? project?.clientContactName ?? project?.clientName ?? "");
    setEmailErr(null);
    setIssueOpen(true);
  }

  function submitIssue() {
    const email = emailDraft.trim();
    const name = nameDraft.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setEmailErr("Invalid email address");
      return;
    }
    setEmailErr(null);
    issueMutation.mutate({ clientEmail: email, clientName: name || undefined });
  }

  return (
    <div
      className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2"
      data-testid="section-project-client-share-panel"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-700">Project client link</span>
          <span
            className={`px-2 py-0.5 rounded-full border text-[9px] font-bold uppercase tracking-wide ${stateColor}`}
            data-testid="status-project-share-token"
          >
            {stateLabel}
          </span>
          <span className="text-[10px] text-slate-500" data-testid="text-project-share-published-count">
              {publishedCount === 0
                ? "No quotations published yet"
                : `${publishedCount} quotation(s) published`}
          </span>
        </div>
        <Button type="button" variant="ghost" size="sm" className="h-6 text-[10px]" aria-expanded={managementOpen} aria-controls={`project-share-management-${projectId}`} onClick={() => setManagementOpen(open => !open)}>
          {managementOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Manage client link
        </Button>
        {!isArchived && (
          <ProjectLinkEmail projectId={projectId} token={token} enabled={hasActiveLink && !!data?.canCopyLink} />
        )}
        {!isArchived && (
          <div hidden={!managementOpen} className={managementOpen ? "flex items-center gap-1.5 flex-wrap" : "hidden"}>
            <Button
              variant="outline"
              size="sm"
              className="h-6 text-[9px] font-bold uppercase tracking-widest gap-1"
              onClick={() => {
                window.open(
                  `/api/projects/${projectId}/client-share/preview/shell`,
                  "_blank",
                  "noopener,noreferrer",
                );
              }}
              data-testid="button-preview-project-share"
            >
              <Eye size={10} />
              Client-side preview
            </Button>
            {hasActiveLink && (
              data?.canCopyLink ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 text-[9px] font-bold uppercase tracking-widest gap-1"
                  onClick={() => copyLinkMutation.mutate()}
                  disabled={copyLinkMutation.isPending}
                  data-testid="button-copy-project-share"
                >
                  <Copy size={10} />
                  {copyLinkMutation.isPending ? "…" : "Copy link"}
                </Button>
              ) : (
                <span
                  className="text-[9px] text-slate-400 uppercase tracking-widest"
                  title="This link predates the copy feature — rotate the link once to enable copying."
                  data-testid="hint-rotate-to-copy"
                >
                  Rotate to enable copying
                </span>
              )
            )}
            <Button
              variant="outline"
              size="sm"
              className="h-6 text-[9px] font-bold uppercase tracking-widest gap-1"
              onClick={openIssueDialog}
              disabled={issueMutation.isPending}
              data-testid="button-issue-project-share"
            >
              <Send size={10} />
              {issueMutation.isPending ? "…" : hasActiveLink ? "Rotate link" : "Issue link"}
            </Button>
            {hasActiveLink && (
              <Button
                variant="outline"
                size="sm"
                className="h-6 text-[9px] font-bold uppercase tracking-widest"
                onClick={() => extendMutation.mutate()}
                disabled={extendMutation.isPending}
                data-testid="button-extend-project-share"
              >
                {extendMutation.isPending ? "…" : "Extend"}
              </Button>
            )}
            {token && !isRevoked && (
              <Button
                variant="outline"
                size="sm"
                className="h-6 text-[9px] font-bold uppercase tracking-widest border-rose-300 text-rose-700 hover:bg-rose-50"
                onClick={() => revokeMutation.mutate()}
                disabled={revokeMutation.isPending}
                data-testid="button-revoke-project-share"
              >
                {revokeMutation.isPending ? "…" : "Revoke"}
              </Button>
            )}
          </div>
        )}
      </div>

      {(issueMutation.error || extendMutation.error || revokeMutation.error || copyLinkMutation.error) && <p role="alert" className="text-[11px] text-destructive">
        Client link update failed · {(issueMutation.error || extendMutation.error || revokeMutation.error || copyLinkMutation.error)?.message}
        <button type="button" className="ml-2 underline" onClick={() => setManagementOpen(true)}>Review link controls</button>
      </p>}
      {data?.archidocLookupMiss && (
        <div
          className="flex items-start gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-[10px] text-amber-800"
          data-testid="warning-archidoc-lookup-miss"
        >
          <AlertTriangle size={12} className="shrink-0 mt-0.5 text-amber-600" />
          <div>
            <span className="font-semibold">
              ArchiDoc asked for this project's client link
              {" "}({formatDateTime(data.archidocLookupMiss.lastMissAt)}) and couldn't get it
            </span>
            {" — "}
            {data.archidocLookupMiss.reason === "expired"
              ? "the link has expired, so the client-facing button in ArchiDoc is hidden. Use \u201CRotate link\u201D to issue a fresh one (and \u201CExtend\u201D before expiry next time)."
              : "the link needs rotating (its stored URL can't be recovered), so the client-facing button in ArchiDoc is hidden. Use \u201CRotate link\u201D to fix it."}
            {" "}This warning clears automatically once ArchiDoc gets the link again.
          </div>
        </div>
      )}

      <VisitedDetail open={managementOpen}>
      <div id={`project-share-management-${projectId}`}>
      {token ? (
        <div className="grid grid-cols-3 gap-2 text-[10px] text-slate-600">
          <div>
            <div className="text-slate-400 uppercase tracking-wide text-[9px]">Recipient</div>
            <div data-testid="text-project-share-recipient">
              {token.clientName ? `${token.clientName} ` : ""}&lt;{token.clientEmail}&gt;
            </div>
          </div>
          <div>
            <div className="text-slate-400 uppercase tracking-wide text-[9px]">Last accessed</div>
            <div data-testid="text-project-share-last-used">{formatDateTime(token.lastUsedAt)}</div>
          </div>
          <div>
            <div className="text-slate-400 uppercase tracking-wide text-[9px]">
              {isRevoked ? "Revoked" : "Expires"}
            </div>
            <div data-testid="text-project-share-expires">
              {isRevoked
                ? formatDateTime(token.revokedAt)
                : token.expiresAt
                  ? formatDateTime(token.expiresAt)
                  : "Never"}
            </div>
          </div>
        </div>
      ) : (
        <p className="text-[10px] text-slate-500" data-testid="text-no-project-share-token">
          One link for the whole project: the client sees every quotation you explicitly publish
          (never all of them automatically). Issue the link, then publish devis individually below.
        </p>
      )}

      <ProjectShareHistory projectId={projectId} />
      </div>
      </VisitedDetail>

      <Dialog open={issueOpen} onOpenChange={(o) => { if (!issueMutation.isPending) setIssueOpen(o); }}>
        <DialogContent data-testid="dialog-issue-project-share">
          <DialogHeader>
            <DialogTitle>
              {hasActiveLink ? "Rotate and copy the project link" : "Issue a project link for the client"}
            </DialogTitle>
            <DialogDescription>
              {hasActiveLink
                ? "A new link will be generated and copied to your clipboard. The current active link stops working immediately; the published quotations are kept."
                : "Enter the client's email address. The link will be copied to your clipboard — you can share it via your preferred channel (email, WhatsApp, SMS)."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                Client email address
              </label>
              <Input
                type="email"
                value={emailDraft}
                onChange={(e) => setEmailDraft(e.target.value)}
                placeholder="client@example.com"
                data-testid="input-project-share-email"
                disabled={issueMutation.isPending}
                autoFocus
              />
              {emailErr && (
                <p className="text-[10px] text-rose-700" data-testid="text-project-share-email-error">
                  {emailErr}
                </p>
              )}
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                Client name (optional)
              </label>
              <Input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                placeholder="Mr / Mrs Smith"
                data-testid="input-project-share-name"
                disabled={issueMutation.isPending}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setIssueOpen(false)}
              disabled={issueMutation.isPending}
              data-testid="button-cancel-issue-project-share"
            >
              Cancel
            </Button>
            <Button
              onClick={submitIssue}
              disabled={issueMutation.isPending}
              data-testid="button-confirm-issue-project-share"
            >
              {issueMutation.isPending ? "Generating…" : hasActiveLink ? "Rotate and copy" : "Issue and copy"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function ProjectSharePublishControl({
  projectId,
  devisId,
  isArchived,
  quotation,
}: {
  projectId: string;
  devisId: number;
  isArchived: boolean;
  quotation: QuotationCommitmentEvidence;
}) {
  const { toast } = useToast();
  const { data, isLoading, isError, isFetching, refetch } = useProjectShareState(projectId);
  const commitment = quotationCommitmentStatus(quotation);
  const signed = commitment === "signed";
  const inactive = commitment === "inactive";

  const publishMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/client-share/publish`, { devisId });
      return res.json();
    },
    onSuccess: () => {
      invalidateProjectShare(projectId);
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "client-releases"] });
      toast({ title: "Devis published on the client link", description: "A sealed copy of exactly what the client sees has been saved." });
    },
    onError: (error: Error) => toast({ title: "Cannot publish", description: error.message, variant: "destructive" }),
  });

  const unpublishMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/client-share/unpublish`, { devisId });
      return res.json();
    },
    onSuccess: () => { invalidateProjectShare(projectId); toast({ title: "Devis removed from the client link" }); },
    onError: (error: Error) => toast({ title: "Error", description: error.message, variant: "destructive" }),
  });

  if (isLoading) return <Skeleton className="h-16 w-full max-w-sm" aria-label="Loading full quotation visibility" />;
  if (isError || !data) return (
    <div className="space-y-1 text-[11px]" role="alert" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      <p>Full quotation visibility unavailable.</p>
      <Button type="button" variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>Retry visibility</Button>
    </div>
  );
  const token = data?.token ?? null;
  const isRevoked = !!token?.revokedAt;
  const isExpired = !token?.expiresAt || !(new Date(token.expiresAt).getTime() > Date.now());
  const hasActiveLink = !!token && !isRevoked && !isExpired;
  const published = (data?.publishedDevisIds ?? []).includes(devisId);
  const busy = publishMutation.isPending || unpublishMutation.isPending;

  return (
    <div
      className="min-w-0 rounded-lg border border-[#0B2545]/20 bg-[#0B2545]/[0.03] p-2.5 flex items-center justify-between gap-2 flex-wrap"
      data-testid={`section-project-share-publish-${devisId}`}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}
    >
      <div className="min-w-0 space-y-1">
        <p className="text-[11px] font-semibold text-[#0B2545]">Full quotation · client visibility</p>
        <span
          className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
            !inactive && (signed || (published && hasActiveLink))
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : "bg-slate-100 text-slate-600 border-slate-300"
          }`}
          data-testid={`status-project-share-publish-${devisId}`}
        >
          {inactive ? "Not shared · inactive quotation" : signed ? "Signed — visible automatically" : published && hasActiveLink ? "Shared with client" : "Not shared"}
        </span>
        <p className="max-w-sm text-[10px] text-muted-foreground">
          {inactive ? "Inactive quotations are excluded from client visibility." : signed ? "No manual sharing required. The signed quotation is listed automatically; its signed PDF is available when retained." : "Full quotation details and documents. Budget-only inclusion is separate."}
        </p>
        {!inactive && !hasActiveLink && (
          <p className="max-w-sm text-[10px] text-amber-800" data-testid={`text-project-share-no-link-${devisId}`}>
            {signed ? "Client access needs a valid project link." : published ? "Sharing is saved, but client access needs a valid project link." : "A valid project client link is required to share."} Issue or renew it at the top of the Devis tab.
          </p>
        )}
        <ClientSealedCopies
          devisId={devisId}
          isArchived={isArchived}
          summary={data.clientCopies?.[devisId]}
          onUpdated={() => invalidateProjectShare(projectId)}
        />
      </div>
      {!signed && !inactive && !isArchived && (
        published ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-[11px] border-rose-300 text-rose-700 hover:bg-rose-50"
            onClick={() => unpublishMutation.mutate()}
            disabled={busy}
            data-testid={`button-unpublish-devis-${devisId}`}
          >
            {unpublishMutation.isPending ? "Removing…" : "Stop sharing full quotation"}
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-[11px] font-semibold border-[#0B2545]/40 text-[#0B2545]"
            onClick={() => publishMutation.mutate()}
            disabled={busy || !hasActiveLink}
            data-testid={`button-publish-devis-${devisId}`}
          >
            {publishMutation.isPending ? "Sealing client copy…" : "Share full quotation"}
          </Button>
        )
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Insurance gate panel (AT3, contract §1.3 + §2.1.4)
// -----------------------------------------------------------------------------

type InsuranceVerdictWire = {
  arm:
    | "live_ok"
    | "live_blocked"
    | "live_not_found"
    | "live_auth_error"
    | "live_transient"
    | "mirror_ok"
    | "mirror_blocked"
    | "mirror_unknown";
  proceed: boolean;
  overridable: boolean;
  reason: string;
  liveVerdictHttpStatus: number;
  liveVerdictCanProceed: boolean | null;
  liveVerdictResponse: unknown | null;
  mirrorStatus: string;
  mirrorSyncedAt: string;
  liveAttempted: boolean;
};

type InsuranceOverrideWire = {
  id: number;
  devisId: number;
  userId: number;
  overrideReason: string;
  mirrorStatusAtOverride: string;
  mirrorSyncedAtAtOverride: string;
  liveVerdictHttpStatus: number;
  liveVerdictCanProceed: boolean | null;
  liveVerdictResponse: unknown | null;
  overriddenByUserEmail: string;
  createdAt: string;
};

/**
 * Primary "add invoice" action on the quotation card. Mode B quotations are
 * billed by situations, so they offer both a situation and a plain invoice.
 */
function AddInvoiceButton({ devisId, isModeB, isArchived, onInvoice }: {
  devisId: number;
  isModeB: boolean;
  isArchived: boolean;
  onInvoice: () => void;
}) {
  const situation = useSituationUpload(devisId);
  const className = "border-[#0B2545]/40 font-semibold text-[#0B2545] gap-1.5";
  if (!isModeB) {
    return (
      <Button type="button" variant="outline" size="sm" className={className} disabled={isArchived}
        onClick={event => { event.stopPropagation(); onInvoice(); }}
        data-testid={`button-quick-upload-invoice-${devisId}`}>
        <Receipt size={13} /> Add invoice
      </Button>
    );
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" className={className} disabled={isArchived || situation.isPending}
            onClick={event => event.stopPropagation()}
            data-testid={`button-quick-upload-invoice-${devisId}`}>
            {situation.isPending ? <Loader2 size={13} className="animate-spin" /> : <Receipt size={13} />}
            {situation.isPending ? "Reading situation…" : "Add invoice / situation"}
            <ChevronDown size={12} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" onClick={event => event.stopPropagation()}>
          <DropdownMenuItem onSelect={situation.choose} data-testid={`menu-upload-situation-${devisId}`}>
            Situation (progress claim PDF)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onInvoice} data-testid={`menu-upload-invoice-${devisId}`}>
            Invoice (facture PDF)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {situation.input}
    </>
  );
}

function InsurancePanel({
  devisId,
  projectId,
  isArchived,
}: {
  devisId: number;
  projectId: string;
  isArchived: boolean;
}) {
  const { toast } = useToast();
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [reasonDraft, setReasonDraft] = useState("");
  const [reasonErr, setReasonErr] = useState<string | null>(null);

  const verdictQuery = useQuery<InsuranceVerdictWire>({
    queryKey: ["/api/devis", devisId, "insurance-verdict"],
  });

  const overridesQuery = useQuery<InsuranceOverrideWire[]>({
    queryKey: ["/api/devis", devisId, "insurance-overrides"],
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "insurance-verdict"] });
    queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "insurance-overrides"] });
    // Readiness is cached indefinitely and drives the signing button separately
    // from this panel. Refresh it only after the override has been saved.
    queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis-readiness") });
  };

  const overrideMutation = useMutation({
    mutationFn: async () => {
      const v = verdictQuery.data;
      if (!v) throw new Error("Verdict indisponible");
      const res = await apiRequest("POST", `/api/devis/${devisId}/insurance-overrides`, {
        overrideReason: reasonDraft.trim(),
        liveVerdictHttpStatus: v.liveVerdictHttpStatus,
        liveVerdictCanProceed: v.liveVerdictCanProceed,
        liveVerdictResponse: v.liveVerdictResponse,
        mirrorStatusAtOverride: v.mirrorStatus,
        mirrorSyncedAtAtOverride: v.mirrorSyncedAt,
      });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Override enregistré", description: "Le devis peut maintenant être envoyé au client." });
      setOverrideOpen(false);
      setReasonDraft("");
      invalidate();
    },
    onError: (error: Error) => toast({ title: "Erreur", description: error.message, variant: "destructive" }),
  });

  const refreshMutation = useMutation({
    mutationFn: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "insurance-verdict"] });
      // Wait for the refetch to land so the button visibly hands back control.
      await queryClient.refetchQueries({ queryKey: ["/api/devis", devisId, "insurance-verdict"] });
      return null;
    },
  });

  const verdict = verdictQuery.data;
  const overrides = overridesQuery.data ?? [];
  const latestOverride = overrides[0] ?? null;

  function openOverride() {
    setReasonDraft("");
    setReasonErr(null);
    setOverrideOpen(true);
  }

  function submitOverride() {
    const r = reasonDraft.trim();
    if (r.length < 10) {
      setReasonErr("Le motif doit comporter au moins 10 caractères.");
      return;
    }
    setReasonErr(null);
    overrideMutation.mutate();
  }

  const tone =
    !verdict
      ? { color: "bg-slate-100 text-slate-600 border-slate-300", label: "—" }
      : verdict.proceed
        ? { color: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "OK" }
        : verdict.overridable
          ? { color: "bg-amber-50 text-amber-700 border-amber-200", label: "Override possible" }
          : { color: "bg-rose-50 text-rose-700 border-rose-200", label: "Bloqué" };

  return (
    <div
      className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2"
      data-testid={`section-insurance-panel-${devisId}`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <ShieldCheck size={12} className="text-slate-500" />
          <span className="text-[11px] font-semibold text-slate-700">Assurance contractant</span>
          <span
            className={`px-2 py-0.5 rounded-full border text-[9px] font-bold uppercase tracking-wide ${tone.color}`}
            data-testid={`status-insurance-verdict-${devisId}`}
          >
            {verdictQuery.isLoading ? "…" : tone.label}
          </span>
          {latestOverride && (
            <span
              className="px-2 py-0.5 rounded-full border text-[9px] font-bold uppercase tracking-wide bg-slate-100 text-slate-700 border-slate-300"
              data-testid={`status-insurance-override-${devisId}`}
              title={`Override par ${latestOverride.overriddenByUserEmail} le ${formatDateTime(latestOverride.createdAt)}`}
            >
              Override actif
            </span>
          )}
        </div>
        {!isArchived && (
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-6 text-[9px] font-bold uppercase tracking-widest gap-1"
              onClick={() => refreshMutation.mutate()}
              disabled={refreshMutation.isPending || verdictQuery.isFetching}
              data-testid={`button-refresh-insurance-verdict-${devisId}`}
            >
              {refreshMutation.isPending || verdictQuery.isFetching ? "…" : "Vérifier"}
            </Button>
            {verdict && verdict.overridable && !latestOverride && (
              <Button
                variant="outline"
                size="sm"
                className="h-6 text-[9px] font-bold uppercase tracking-widest gap-1 border-amber-300 text-amber-800 hover:bg-amber-50"
                onClick={openOverride}
                data-testid={`button-open-insurance-override-${devisId}`}
              >
                <ShieldAlert size={10} />
                Forcer (override)
              </Button>
            )}
          </div>
        )}
      </div>

      {verdict && (
        <div className="grid grid-cols-3 gap-2 text-[10px] text-slate-600">
          <div>
            <div className="text-slate-400 uppercase tracking-wide text-[9px]">Verdict</div>
            <div data-testid={`text-insurance-verdict-reason-${devisId}`}>{verdict.reason}</div>
          </div>
          <div>
            <div className="text-slate-400 uppercase tracking-wide text-[9px]">Live HTTP</div>
            <div data-testid={`text-insurance-live-status-${devisId}`}>
              {verdict.liveAttempted
                ? `${verdict.liveVerdictHttpStatus || "—"}${
                    verdict.liveVerdictCanProceed === null ? "" : verdict.liveVerdictCanProceed ? " · OK" : " · refus"
                  }`
                : "non tenté"}
            </div>
          </div>
          <div>
            <div className="text-slate-400 uppercase tracking-wide text-[9px]">Mirror</div>
            <div data-testid={`text-insurance-mirror-status-${devisId}`}>{verdict.mirrorStatus}</div>
          </div>
        </div>
      )}

      {latestOverride && (
        <div className="rounded border border-slate-200 bg-slate-50 p-2 text-[10px] text-slate-600 space-y-1">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-700">Override</span>
            <span data-testid={`text-insurance-override-author-${devisId}`}>
              {latestOverride.overriddenByUserEmail}
            </span>
            <span className="text-slate-400">·</span>
            <span data-testid={`text-insurance-override-time-${devisId}`}>
              {formatDateTime(latestOverride.createdAt)}
            </span>
          </div>
          <div data-testid={`text-insurance-override-reason-${devisId}`}>{latestOverride.overrideReason}</div>
        </div>
      )}

      <Dialog open={overrideOpen} onOpenChange={setOverrideOpen}>
        <DialogContent className="max-w-lg" data-testid={`dialog-insurance-override-${devisId}`}>
          <DialogHeader>
            <DialogTitle>Forcer l'envoi malgré le verdict d'assurance</DialogTitle>
            <DialogDescription>
              Cet override sera enregistré au journal d'audit (immuable) avec l'instantané du verdict en cours et
              transmis tel quel au moment de la signature à Archidoc.
            </DialogDescription>
          </DialogHeader>
          {verdict && (
            <div className="space-y-2 text-[11px] text-slate-600">
              <div className="rounded border border-slate-200 bg-slate-50 p-2 space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400 uppercase tracking-wide text-[9px]">Verdict live</span>
                  <span>
                    HTTP {verdict.liveVerdictHttpStatus} ·{" "}
                    {verdict.liveVerdictCanProceed === null
                      ? "—"
                      : verdict.liveVerdictCanProceed
                        ? "OK"
                        : "refus"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400 uppercase tracking-wide text-[9px]">Mirror local</span>
                  <span>
                    {verdict.mirrorStatus} · {formatDateTime(verdict.mirrorSyncedAt)}
                  </span>
                </div>
                <div className="text-slate-700">{verdict.reason}</div>
              </div>
              <label className="block">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                  Motif d'override (obligatoire, ≥ 10 caractères)
                </span>
                <Textarea
                  value={reasonDraft}
                  onChange={(e) => setReasonDraft(e.target.value)}
                  rows={4}
                  placeholder="Ex. Contractant pré-validé hors workflow, attestation reçue ce matin par e-mail."
                  data-testid={`input-insurance-override-reason-${devisId}`}
                />
                {reasonErr && <div className="text-rose-600 text-[10px] mt-1">{reasonErr}</div>}
              </label>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setOverrideOpen(false)}
              data-testid={`button-cancel-insurance-override-${devisId}`}
            >
              Annuler
            </Button>
            <Button
              onClick={submitOverride}
              disabled={overrideMutation.isPending}
              data-testid={`button-submit-insurance-override-${devisId}`}
            >
              {overrideMutation.isPending ? "…" : "Enregistrer l'override"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}


function ChecksPanel({
  devisId,
  projectId,
  isArchived,
  contractorEmail,
  lineItems,
}: {
  devisId: number;
  projectId: string;
  isArchived: boolean;
  contractorEmail: string | null;
  lineItems: DevisLineItem[];
}) {
  const { toast } = useToast();
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [editingQuestion, setEditingQuestion] = useState<CheckWithMessages | null>(null);
  const [questionDraft, setQuestionDraft] = useState("");
  const [savingQuestion, setSavingQuestion] = useState(false);

  const { data: checks = [], isLoading, isError: checksError, refetch: refetchChecks } = useQuery<CheckWithMessages[]>({
    queryKey: ["/api/devis", devisId, "checks"],
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/devis", devisId, "checks"] });
    queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis-checks", "open-counts") });
  };

  // Variant B models a single editable general question. Multiple historical
  // general checks may exist (older or post-conversation), but only ONE 'open'
  // general draft is editable in the bottom mirror at a time. We persist the
  // textarea by debounced blur: PATCH if a draft already exists, POST to
  // create one if not, drop it if cleared.
  const openGeneralCheck = checks.find((c) => c.status === "open" && c.origin === "general") ?? null;
  const [generalDraft, setGeneralDraft] = useState<string>(openGeneralCheck?.query ?? "");
  const [generalDirty, setGeneralDirty] = useState(false);
  // Resync the editor when the server's open general check changes (e.g.
  // after send → status becomes awaiting_contractor → openGeneralCheck flips
  // to null → editor should clear). Skip while user is mid-edit.
  useEffect(() => {
    if (!generalDirty) {
      setGeneralDraft(openGeneralCheck?.query ?? "");
    }
  }, [openGeneralCheck?.id, openGeneralCheck?.query, generalDirty]);

  const createGeneralMutation = useMutation({
    mutationFn: async (query: string) => {
      const res = await apiRequest("POST", `/api/devis/${devisId}/checks`, { query });
      return res.json();
    },
    onSuccess: (created: CheckWithMessages) => {
      queryClient.setQueryData<CheckWithMessages[]>(["/api/devis", devisId, "checks"],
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
      const res = await apiRequest("POST", `/api/devis/${devisId}/checks/send`, {});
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

  // Variant B partitions checks into the "drafts going out next" set
  // (status='open' — included in the bottom-mirror digest) and the
  // "post-send conversations" set (awaiting_*/resolved — rendered as
  // chronological cards beneath the mirror). 'dropped' is hidden entirely.
  const openLineChecks = checks.filter((c) => c.status === "open" && c.origin === "line_item");
  const conversationChecks = checks.filter((c) => c.status === "awaiting_contractor" || c.status === "awaiting_architect" || c.status === "resolved");
  // Drafts shown in the bottom-mirror digest = strictly status='open'.
  const openCount = openLineChecks.length + (openGeneralCheck ? 1 : 0);
  // Sendable mirrors the backend bundle filter: every unresolved check
  // participates in a follow-up email round, including awaiting_contractor
  // (which the architect's follow-up message still needs to push back out)
  // and awaiting_architect (renotification scenarios). Computing this from
  // 'open' alone would silently disable the CTA for follow-up rounds.
  const sendableCount = checks.filter((c) => c.status === "open" || c.status === "awaiting_contractor" || c.status === "awaiting_architect").length;

  const lineByItemId = new Map<number, DevisLineItem>();
  for (const li of lineItems) lineByItemId.set(li.id, li);

  // Persist the general-question textarea on blur. Empty + existing draft →
  // drop the check. Non-empty + no draft → create. Non-empty + existing draft →
  // PATCH only if changed.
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
      <LapsingTokenBanner devisId={devisId} isArchived={isArchived} />
      <TokenPanel devisId={devisId} projectId={projectId} isArchived={isArchived} />
      <ClientPortalPanel devisId={devisId} projectId={projectId} isArchived={isArchived} />
      <ClientConversationPanel devisId={devisId} lineItems={lineItems} isArchived={isArchived} />
      <InsurancePanel devisId={devisId} projectId={projectId} isArchived={isArchived} />
      <SigningPanel devisId={devisId} isArchived={isArchived} />

      {/* Bottom mirror — variant B "Inline composer + bottom mirror".
          Navy-bordered card showing the architect exactly what will be
          packaged and sent to the contractor in the next email round. */}
      <div
        className="rounded-xl border-2 p-3 space-y-3 bg-white"
        style={{ borderColor: "#0B2545" }}
        data-testid={`section-checks-${devisId}`}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            {openCount > 0 ? (
              <span
                className="px-2 py-0.5 rounded-full text-white text-[9px] font-bold uppercase tracking-widest"
                style={{ backgroundColor: "#0B2545" }}
                data-testid={`pill-pret-a-envoyer-${devisId}`}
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
              data-testid={`heading-checks-${devisId}`}
            >
              Communications avec l'entreprise
            </h3>
            <span className="text-[11px] font-semibold text-slate-600" data-testid={`text-open-checks-count-${devisId}`}>
              {openCount === 0 ? "" : `· ${openCount} question(s)`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-[9px] font-bold uppercase tracking-widest gap-1"
                    disabled={openCount === 0}
                    onClick={() => {
                      window.open(
                        `/api/devis/${devisId}/checks/portal-preview/shell`,
                        "_blank",
                        "noopener,noreferrer",
                      );
                    }}
                    data-testid={`button-preview-portal-${devisId}`}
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
            <Button
              size="sm"
              className="h-7 text-[9px] font-bold uppercase tracking-widest gap-1 text-white"
              style={{ backgroundColor: "#0B2545" }}
              disabled={isArchived || sendableCount === 0 || sendMutation.isPending}
              onClick={() => sendMutation.mutate()}
              data-testid={`button-send-checks-${devisId}`}
            >
              <Send size={11} />
              {sendMutation.isPending ? "Envoi…" : `Envoyer à l'entreprise (${sendableCount})`}
            </Button>
          </div>
        </div>

        {openCount > 0 && (
          <p className="text-[10px] text-slate-500" data-testid={`text-send-target-${devisId}`}>
            Voici ce qui partira à{" "}
            <span className="font-semibold text-slate-700">
              {contractorEmail || "(adresse entreprise manquante)"}
            </span>
            {" "}:
          </p>
        )}

        {/* Line questions — rose bullets (variant B style). Read-only digest
            of each draft; the editable composer lives inline next to the
            line item itself (see LineItemWithCheck popover). */}
        {openLineChecks.length > 0 && (
          <ul className="space-y-1.5" data-testid={`list-open-line-checks-${devisId}`}>
            {openLineChecks.map((c) => {
              const li = c.lineItemId != null ? lineByItemId.get(c.lineItemId) : undefined;
              const lineLabel = li ? `Ligne ${li.lineNumber} · ${li.description.slice(0, 40)}${li.description.length > 40 ? "…" : ""}` : "Ligne supprimée";
              return (
                <li key={c.id} className="flex items-start gap-2 text-[11px]" data-testid={`mirror-line-check-${c.id}`}>
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[9px] font-bold uppercase tracking-widest text-rose-700">{lineLabel}</div>
                    <div className="text-slate-700 whitespace-pre-wrap">{c.query}</div>
                  </div>
                  {!isArchived && <Button size="sm" variant="outline" onClick={() => { setEditingQuestion(c); setQuestionDraft(c.query); }}>View / edit</Button>}
                </li>
              );
            })}
          </ul>
        )}

        {/* General question — single editable textarea. PATCH if existing
            open draft, POST to create, drop if cleared. */}
        {!isArchived && (
          <div className="flex items-start gap-2" data-testid={`section-general-check-${devisId}`}>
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

      {/* Conversation threads — checks already sent to (or replied by) the
          contractor. Less visually prominent than the bottom mirror; this is
          where ongoing back-and-forth lives. */}
      {conversationChecks.length > 0 && (
        <div className="space-y-2" data-testid={`section-conversations-${devisId}`}>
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
                      <div className="whitespace-pre-wrap">{m.body}</div>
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

function DevisDetailTabs({
  devis,
  lineItems,
  translationLineItems,
  avenants,
  invoices,
  isArchived,
  onOpenAvenantDialog,
  onOpenInvoiceUpload,
  onAddLineItem,
  onUpdateLineItem,
}: {
  devis: Devis;
  lineItems: DevisLineItem[] | undefined;
  translationLineItems: DevisLineItem[] | undefined;
  avenants: Avenant[] | undefined;
  invoices: Invoice[] | undefined;
  isArchived: boolean;
  onOpenAvenantDialog: () => void;
  onOpenInvoiceUpload: () => void;
  onAddLineItem: () => void;
  onUpdateLineItem: (id: number, data: Record<string, string>) => Promise<unknown>;
}) {
  const isModeB = devis.invoicingMode === "mode_b";
  const lineCount = lineItems?.length ?? 0;
  const avenantCount = avenants?.length ?? 0;
  const invoiceCount = invoices?.length ?? 0;

  const { data: translation } = useQuery<{ status: string }>({
    queryKey: ["/api/devis", devis.id, "translation"],
  });

  // Task #450 — situation count for the tab chip (mode_b only).
  const { data: situationsForCount = [] } = useQuery<{ id: number }[]>({
    queryKey: ["/api/devis", devis.id, "situations"],
    enabled: isModeB,
  });
  const situationCount = situationsForCount.length;
  const translationStatus = translation?.status ?? "missing";

  // Fetch open checks once at this level so each LineItemWithCheck can render
  // its rose "Question rédigée" pill and pre-seed the inline-popover editor
  // with the server's auto-suggested text. Single query + per-row Map lookup
  // avoids N requests when there are many flagged lines.
  const { data: checksForLines = [], isLoading: checksForLinesLoading, isError: checksForLinesError, refetch: refetchChecksForLines } = useQuery<CheckWithMessages[]>({
    queryKey: ["/api/devis", devis.id, "checks"],
  });
  const openLineCheckMap = new Map<number, { id: number; query: string; status: string }>();
  for (const c of checksForLines) {
    if (c.origin === "line_item" && c.lineItemId != null) {
      openLineCheckMap.set(c.lineItemId, { id: c.id, query: c.query, status: c.status });
    }
  }

  // PATCH the editable draft text from the inline popover. 409 (already sent
  // to contractor) and 404 (drop race) surface as toasts; the row component
  // handles user-facing errors.
  const saveCheckQueryMutation = useMutation({
    mutationFn: async ({ checkId, query, expectedQuery }: { checkId: number; query: string; expectedQuery: string }) => {
      const res = await apiRequest("PATCH", `/api/devis-checks/${checkId}`, { query, expectedQuery });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devis.id, "checks"] });
    },
  });

  const defaultTab = isModeB ? "lines" : "avenants";
  const [activeTab, setActiveTab] = useState(defaultTab);
  const sectionVisible = useWorkflowSectionVisible("prepare");
  useEffect(() => {
    const reveal = (event: Event) => {
      const detail = (event as CustomEvent<{ devisId: number; tab: string }>).detail;
      if (detail?.devisId === devis.id) setActiveTab(detail.tab);
    };
    window.addEventListener("architrak:workflow-tab", reveal);
    return () => window.removeEventListener("architrak:workflow-tab", reveal);
  }, [devis.id]);

  // --- Working-line anchor + floating toggle ------------------------------
  // The team reviews line by line, bouncing between the Line Items tab
  // (French original) and the Translation tab (English + context notes).
  // Track the line last interacted with, and let a floating pill switch
  // tabs and scroll straight to the same line on the other side.
  const [workingLine, setWorkingLine] = useState<{ id: number; lineNumber: number } | null>(null);
  const [flashLine, setFlashLine] = useState<{ tab: string; lineNumber: number } | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Cancels the in-flight settle loop (if any) — a new jump must supersede
  // the previous one so an old session can't pull the viewport back to an
  // obsolete anchor.
  const cancelSettleRef = useRef<(() => void) | null>(null);

  // Only one devis' pill should be active at a time — when a line is picked
  // on another devis card, clear ours so fixed pills never stack/conflict.
  useEffect(() => {
    const onWorkingLineElsewhere = (e: Event) => {
      const detail = (e as CustomEvent<{ devisId: number }>).detail;
      if (detail?.devisId !== devis.id) setWorkingLine(null);
    };
    window.addEventListener("architrak:working-line", onWorkingLineElsewhere);
    return () => {
      window.removeEventListener("architrak:working-line", onWorkingLineElsewhere);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      cancelSettleRef.current?.();
    };
  }, [devis.id]);

  const setWorkingLineAndBroadcast = (lineNumber: number, lineItemId: number) => {
    setWorkingLine((prev) =>
      prev?.id === lineItemId && prev.lineNumber === lineNumber ? prev : { id: lineItemId, lineNumber },
    );
    window.dispatchEvent(new CustomEvent("architrak:working-line", { detail: { devisId: devis.id } }));
  };

  const scrollToLine = (tab: "lines" | "translation", lineNumber: number) => {
    const anchorId = `line-anchor-${tab}-${devis.id}-${lineNumber}`;
    let attempts = 0;
    const tryScroll = () => {
      const el = document.getElementById(anchorId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setFlashLine({ tab, lineNumber });
        if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
        flashTimerRef.current = setTimeout(() => setFlashLine(null), 1600);

        // The target tab's async content (translation rows, auto-sizing
        // textareas, per-line context editors and their photos) keeps
        // loading and growing AFTER we scroll — every expansion above the
        // anchor pushes it further down, so a one-shot scroll lands several
        // entries too early. Keep re-centering until the anchor's DOCUMENT
        // position (rect.top + scrollY — unaffected by the scroll itself)
        // has been stable for a moment:
        //  * corrections use behavior "auto" so we never race a smooth
        //    animation that is itself outrun by more layout growth;
        //  * the quiet-period requirement (rather than a short fixed
        //    deadline) survives slow-loading context editors and images,
        //    with a hard cap so the loop always terminates;
        //  * any manual scroll input from the user cancels the loop so we
        //    never hijack the page once they start reading.
        cancelSettleRef.current?.();
        const settleHardDeadline = Date.now() + 10000;
        const QUIET_MS = 600;
        let quietUntil = Date.now() + QUIET_MS;
        let lastAbsTop: number | null = null;
        let cancelled = false;
        const cancel = () => {
          cancelled = true;
          if (cancelSettleRef.current === cancel) cancelSettleRef.current = null;
          window.removeEventListener("wheel", cancel);
          window.removeEventListener("touchmove", cancel);
          window.removeEventListener("keydown", cancel);
          // pointerdown covers scrollbar drags and any other pointer-driven
          // scrolling that emits neither wheel nor touchmove events.
          window.removeEventListener("pointerdown", cancel);
          window.removeEventListener("mousedown", cancel);
        };
        cancelSettleRef.current = cancel;
        window.addEventListener("wheel", cancel, { passive: true });
        window.addEventListener("touchmove", cancel, { passive: true });
        window.addEventListener("keydown", cancel);
        window.addEventListener("pointerdown", cancel, { passive: true });
        window.addEventListener("mousedown", cancel, { passive: true });
        const settle = () => {
          if (cancelled) return;
          const target = document.getElementById(anchorId);
          if (!target) {
            cancel();
            return;
          }
          const absTop = target.getBoundingClientRect().top + window.scrollY;
          if (lastAbsTop !== null && Math.abs(absTop - lastAbsTop) > 1) {
            // Layout shifted — re-center instantly and restart the quiet timer.
            target.scrollIntoView({ behavior: "auto", block: "center" });
            quietUntil = Date.now() + QUIET_MS;
          }
          lastAbsTop = absTop;
          if (Date.now() < quietUntil && Date.now() < settleHardDeadline) {
            requestAnimationFrame(settle);
          } else {
            // Final correction once everything is quiet, then stop listening.
            target.scrollIntoView({ behavior: "auto", block: "center" });
            cancel();
          }
        };
        // Let the initial smooth scroll play out before instant corrections
        // take over; the quiet timer keeps the loop alive meanwhile.
        requestAnimationFrame(settle);
      } else if (attempts++ < 20) {
        // Target tab content may not be mounted yet right after the switch.
        requestAnimationFrame(tryScroll);
      }
    };
    requestAnimationFrame(tryScroll);
  };

  const toggleTargetTab = activeTab === "lines" ? "translation" : "lines";
  const showLineToggle =
    sectionVisible && isModeB && workingLine !== null && (activeTab === "lines" || activeTab === "translation");

  const handleLineToggle = () => {
    if (!workingLine) return;
    const target = toggleTargetTab as "lines" | "translation";
    setActiveTab(target);
    scrollToLine(target, workingLine.lineNumber);
  };

  // Keyboard shortcut (Task #365): Alt+T triggers the same anchored tab
  // switch as clicking the pill, so hands stay on the keyboard while typing
  // notes line by line. The Alt modifier means plain typing in inputs or
  // textareas can never trigger it; we still only listen while the pill is
  // actually shown (this devis owns the working line and an eligible tab is
  // active), so at most one card ever reacts to the keypress.
  const handleLineToggleRef = useRef(handleLineToggle);
  handleLineToggleRef.current = handleLineToggle;
  useEffect(() => {
    if (!showLineToggle) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      // Use `code` so the shortcut works even on layouts/OSes where Alt+T
      // produces a composed character (e.g. "†" on macOS).
      if (e.code !== "KeyT") return;
      e.preventDefault();
      handleLineToggleRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showLineToggle]);

  return (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="rounded-2xl border border-[#0B2545]/15 bg-white/60 overflow-hidden" data-testid={`tabs-devis-detail-${devis.id}`}>
      <TabsList className="devis-detail-tablist w-full justify-start rounded-none border-b border-black/5 bg-[#0B2545]/[0.03] px-2 h-auto p-0">
        {isModeB && (
          <TabsTrigger
            value="lines"
            className="gap-2 px-3 py-2.5 text-[11px] font-bold uppercase tracking-widest text-muted-foreground data-[state=active]:text-[#0B2545] data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[#0B2545] rounded-none"
            data-testid={`tab-lines-${devis.id}`}
          >
            <ListOrdered size={13} />
            Line Items
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-neutral-200 text-neutral-700 data-[state=active]:bg-[#0B2545] data-[state=active]:text-white">{lineCount}</span>
          </TabsTrigger>
        )}
        <TabsTrigger
          value="translation"
          className="gap-2 px-3 py-2.5 text-[11px] font-bold uppercase tracking-widest text-muted-foreground data-[state=active]:text-[#0B2545] data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[#0B2545] rounded-none"
          data-testid={`tab-translation-${devis.id}`}
        >
          <Languages size={13} />
          Translation
          <span className={`text-[9px] px-1.5 py-0.5 rounded ${translationStatus === "finalised" ? "bg-emerald-600 text-white" : "bg-amber-400 text-amber-950"}`} data-testid={`chip-translation-status-${devis.id}`}>{translationStatus === "finalised" ? "FINALISED" : "OPEN"}</span>
        </TabsTrigger>
        <TabsTrigger
          value="avenants"
          className="gap-2 px-3 py-2.5 text-[11px] font-bold uppercase tracking-widest text-muted-foreground data-[state=active]:text-[#0B2545] data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[#0B2545] rounded-none"
          data-testid={`tab-avenants-${devis.id}`}
        >
          <FilePlus2 size={13} />
          Avenants
          <span className="text-[9px] px-1.5 py-0.5 rounded bg-neutral-200 text-neutral-700">{avenantCount}</span>
        </TabsTrigger>
        {isModeB && (
          <TabsTrigger
            value="situations"
            className="gap-2 px-3 py-2.5 text-[11px] font-bold uppercase tracking-widest text-muted-foreground data-[state=active]:text-[#0B2545] data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[#0B2545] rounded-none"
            data-testid={`tab-situations-${devis.id}`}
          >
            <ClipboardCheck size={13} />
            Situations
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-neutral-200 text-neutral-700">{situationCount}</span>
          </TabsTrigger>
        )}
        <TabsTrigger
          value="invoices"
          className="gap-2 px-3 py-2.5 text-[11px] font-bold uppercase tracking-widest text-muted-foreground data-[state=active]:text-[#0B2545] data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[#0B2545] rounded-none"
          data-testid={`tab-invoices-${devis.id}`}
        >
          <Receipt size={13} />
          Invoices
          <span className="text-[9px] px-1.5 py-0.5 rounded bg-neutral-200 text-neutral-700">{invoiceCount}</span>
        </TabsTrigger>
      </TabsList>

      {isModeB && (
        <PreservedTabsContent activeTab={activeTab} value="lines" className="p-4 mt-0">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-[12px] font-black uppercase tracking-tight text-foreground">
              Devis Line Items ({lineCount})
            </h4>
            <Button variant="outline" size="sm" onClick={onAddLineItem} disabled={isArchived} data-testid={`button-add-line-${devis.id}`}>
              <Plus size={12} />
              <span className="text-[8px] font-bold uppercase tracking-widest">Line Item</span>
            </Button>
          </div>
          {lineItems && lineItems.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="border-b border-[rgba(0,0,0,0.08)]">
                    <th className="text-left py-1 px-2 font-black uppercase tracking-widest text-[8px]">#</th>
                    <th className="text-left py-1 px-2 font-black uppercase tracking-widest text-[8px]">Description</th>
                    <th className="text-right py-1 px-2 font-black uppercase tracking-widest text-[8px]">Qty</th>
                    <th className="text-right py-1 px-2 font-black uppercase tracking-widest text-[8px]">Unit Price HT</th>
                    <th className="text-right py-1 px-2 font-black uppercase tracking-widest text-[8px]">Total HT</th>
                    <th className="text-right py-1 px-2 font-black uppercase tracking-widest text-[8px]">Progress %</th>
                  </tr>
                </thead>
                <tbody>
                  {lineItems.map((li) => (
                    <LineItemWithCheck
                      key={li.id}
                      li={li}
                      devisId={devis.id}
                      projectId={String(devis.projectId)}
                      quotationLines={lineItems}
                      openCheck={openLineCheckMap.get(li.id) ?? null}
                      onSaveCheckQuery={(checkId, query, expectedQuery) => saveCheckQueryMutation.mutateAsync({ checkId, query, expectedQuery })}
                      onUpdate={(data) => onUpdateLineItem(li.id, data)}
                      disabled={isArchived}
                      isWorkingLine={workingLine?.lineNumber === li.lineNumber}
                      isFlashing={flashLine?.tab === "lines" && flashLine.lineNumber === li.lineNumber}
                      onActivateLine={setWorkingLineAndBroadcast}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground text-center py-4">No line items yet.</p>
          )}
        </PreservedTabsContent>
      )}

      <PreservedTabsContent activeTab={activeTab} value="translation" className="p-4 mt-0">
        <DevisTranslationSection
          devisId={devis.id}
          readOnly={isArchived || ["void", "cancelled", "superseded"].includes(devis.status) || devis.accountingState === "superseded"}
          devisCode={devis.devisCode}
          lineItems={translationLineItems ?? []}
          reviewChecks={checksForLines}
          reviewChecksLoading={checksForLinesLoading}
          reviewChecksError={checksForLinesError}
          onRetryReviewChecks={() => void refetchChecksForLines()}
          workingLineNumber={workingLine?.lineNumber ?? null}
          flashLineNumber={flashLine?.tab === "translation" ? flashLine.lineNumber : null}
          onWorkingLineChange={setWorkingLineAndBroadcast}
        />
      </PreservedTabsContent>

      <PreservedTabsContent activeTab={activeTab} value="avenants" className="p-4 mt-0">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-[12px] font-black uppercase tracking-tight text-foreground">
            Avenants ({avenantCount})
          </h4>
          <Button variant="outline" size="sm" onClick={onOpenAvenantDialog} disabled={isArchived} data-testid={`button-add-avenant-${devis.id}`}>
            <Plus size={12} />
            <span className="text-[8px] font-bold uppercase tracking-widest">Avenant</span>
          </Button>
        </div>
        {avenants && avenants.length > 0 ? (
          <div className="space-y-2">
            {avenants.map((a) => (
              <div key={a.id} className="flex items-center justify-between p-2 rounded-xl border border-[rgba(0,0,0,0.06)] bg-white/30" data-testid={`row-avenant-${a.id}`}>
                <div className="flex items-center gap-2">
                  {a.type === "pv" ? <ArrowUpRight size={12} className="text-emerald-600" /> : <ArrowDownRight size={12} className="text-rose-500" />}
                  <span className="text-[11px]">{a.descriptionFr}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-[12px] font-semibold ${a.type === "pv" ? "text-emerald-600" : "text-rose-500"}`}>
                    {a.type === "pv" ? "+" : "-"}<Amount value={parseFloat(a.amountHt)} denomination="HT" />
                  </span>
                  <StatusBadge status={a.status} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground text-center py-2">No avenants.</p>
        )}
      </PreservedTabsContent>

      {isModeB && (
        <PreservedTabsContent activeTab={activeTab} value="situations" className="p-4 mt-0">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-[12px] font-black uppercase tracking-tight text-foreground">
              Situations de travaux ({situationCount})
            </h4>
          </div>
          <SituationsSection devisId={devis.id} isArchived={isArchived} />
        </PreservedTabsContent>
      )}

      <PreservedTabsContent activeTab={activeTab} value="invoices" className="p-4 mt-0">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-[12px] font-black uppercase tracking-tight text-foreground">
            Invoices ({invoiceCount})
          </h4>
          <Button variant="outline" size="sm" onClick={onOpenInvoiceUpload} disabled={isArchived} data-testid={`button-upload-invoice-${devis.id}`}>
            <Upload size={12} />
            <span className="text-[8px] font-bold uppercase tracking-widest">Upload Invoice</span>
          </Button>
        </div>
        {invoices && invoices.length > 0 ? (
          <div className="space-y-2">
            {invoices.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between p-2 rounded-xl border border-[rgba(0,0,0,0.06)] bg-white/30" data-testid={`row-invoice-${inv.id}`}>
                <div className="flex items-center gap-2">
                  <FileText size={12} className="text-muted-foreground" />
                  <span className="text-[11px]">Invoice #{inv.invoiceNumber}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-semibold text-foreground"><Amount value={parseFloat(inv.amountHt)} denomination="HT" /></span>
                  <StatusBadge status={inv.status} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground text-center py-2">No invoices.</p>
        )}
      </PreservedTabsContent>

      {showLineToggle && workingLine && (
        <div data-scroll-navigation-obstacle="" className="fixed bottom-6 right-6 z-50">
          <TooltipProvider delayDuration={300}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  onClick={handleLineToggle}
                  className="rounded-full shadow-lg bg-[#0B2545] hover:bg-[#0B2545]/90 text-white gap-2 pl-4 pr-5 h-10"
                  data-testid={`button-line-toggle-${devis.id}`}
                >
                  {toggleTargetTab === "translation" ? <Languages size={14} /> : <ListOrdered size={14} />}
                  <span className="text-[11px] font-bold uppercase tracking-widest">
                    Line {workingLine.lineNumber} — {toggleTargetTab === "translation" ? "View translation" : "View original"}
                  </span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="left" data-testid={`tooltip-line-toggle-${devis.id}`}>
                <span className="text-[11px]">
                  Shortcut: <kbd className="font-mono font-semibold">Alt</kbd>+<kbd className="font-mono font-semibold">T</kbd>
                </span>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      )}
    </Tabs>
  );
}

function DevisDetailInline({ devis, projectId, contractors, lots, isArchived = false, onOpenInvoiceUpload, onOpenAvenantDialog, onOpenPdfPopout, hasPdf, onCreateCertificat }: { devis: Devis; projectId: string; contractors: Contractor[]; lots: Lot[]; isArchived?: boolean; onOpenInvoiceUpload: () => void; onOpenAvenantDialog: () => void; onOpenPdfPopout: () => void; hasPdf: boolean; onCreateCertificat?: (context: { contractorId: number; devisId: number }) => void }) {
  const { toast } = useToast();
  const [stageRecoveryRequest, setStageRecoveryRequest] = useState<StageRecoveryRequest | null>(null);
  const [lineItemDialogOpen, setLineItemDialogOpen] = useState(false);
  const [addingNewLot, setAddingNewLot] = useState(false);
  const [newLotNumber, setNewLotNumber] = useState("");
  const [newLotDescription, setNewLotDescription] = useState("");
  const [newLotDescriptionUk, setNewLotDescriptionUk] = useState("");
  const [suggestingLotUk, setSuggestingLotUk] = useState(false);
  const [descriptionUkLocal, setDescriptionUkLocal] = useState(devis.descriptionUk || "");
  const [rescrapeConfirmOpen, setRescrapeConfirmOpen] = useState(false);
  // QueryClient retains pending mutations when this quotation is collapsed or
  // another project is opened. Do not allow a second request on remount.
  const extractionJob = useQuery<{ running?: boolean; job?: { state: string; message?: string } }>({
    queryKey: [`/api/devis/${devis.id}/extraction-review`],
    refetchOnMount: "always",
    refetchInterval: query => query.state.data?.running ? 4000 : false,
  });
  const rescrapeRunning = useIsMutating({ mutationKey: ["quotation-rescrape", devis.id] }) > 0 || !!extractionJob.data?.running;

  const rescrapeMutation = useMutation({
    mutationKey: ["quotation-rescrape", devis.id],
    onMutate: () => {
      setRescrapeConfirmOpen(false);
      toast({
        title: "Re-scraping in the background",
        description: "You can continue working elsewhere in the app. Return to Review source to see the saved result.",
      });
    },
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/devis/${devis.id}/rescrape`, {});
      return res.json();
    },
    onSuccess: (data: { pending?: boolean; prepared?: boolean; extraction?: { lineItemsExtracted?: number; lineItemsCreated?: number } }) => {
      setRescrapeConfirmOpen(false);
      const created = data?.extraction?.lineItemsCreated ?? 0;
      const extracted = data?.extraction?.lineItemsExtracted ?? 0;
      toast({
        title: data.pending ? "Source extraction started" : data.prepared ? "Re-extraction ready to review" : "Devis re-scraped",
        description:
          data.pending ? "The original quotation is preserved while source sections are checked. Follow progress in Extraction review."
          : data.prepared ? "Existing content has not changed. Open the prepared candidate in Review source to compare and explicitly apply it."
          : extracted > 0
            ? `Refreshed ${created} of ${extracted} line item${extracted === 1 ? "" : "s"} from the PDF.`
            : "Re-scraped, but the AI did not return any line items.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devis.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devis.id, "line-items"] });
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devis.id, "translation"] });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis") });
      queryClient.invalidateQueries({ queryKey: [`/api/devis/${devis.id}/extraction-review`] });
    },
    onError: (err: Error) => {
      toast({
        title: "Re-scrape failed",
        description: err instanceof ApiError ? (err.data as { message?: string } | null)?.message ?? err.message : err.message,
        variant: "destructive",
      });
    },
  });

  const { data: invoices } = useQuery<Invoice[]>({
    queryKey: ["/api/devis", devis.id, "invoices"],
  });
  const { data: avenants } = useQuery<Avenant[]>({
    queryKey: ["/api/devis", devis.id, "avenants"],
  });
  const {
    data: financialSummary,
    isError: isFinancialSummaryError,
    isFetching: isFinancialSummaryFetching,
    refetch: refetchFinancialSummary,
  } = useQuery<ProjectFinancialSummary>({
    queryKey: projectScopedKey(projectId, "financial-summary"),
  });
  const { data: lineItems } = useQuery<DevisLineItem[]>({
    queryKey: ["/api/devis", devis.id, "line-items"],
    enabled: devis.invoicingMode === "mode_b",
  });
  const { data: translationLineItems } = useQuery<DevisLineItem[]>({
    queryKey: ["/api/devis", devis.id, "line-items"],
  });

  const financial = financialSummary?.devis.find((summary) => summary.devisId === devis.id);
  const progress = financial && financial.adjustedHt > 0
    ? Math.min((financial.certifiedHt / financial.adjustedHt) * 100, 100)
    : 0;

  const lineItemForm = useForm<z.infer<typeof lineItemFormSchema>>({
    resolver: zodResolver(lineItemFormSchema),
    defaultValues: {
      devisId: devis.id,
      lineNumber: (lineItems?.length ?? 0) + 1,
      description: "",
      quantity: "1",
      unit: "u",
      unitPriceHt: "0.00",
      totalHt: "0.00",
      percentComplete: "0",
    },
  });

  const createLineItemMutation = useMutation({
    mutationFn: async (data: z.infer<typeof lineItemFormSchema>) => {
      const res = await apiRequest("POST", `/api/devis/${devis.id}/line-items`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devis.id, "line-items"] });
      setLineItemDialogOpen(false);
      lineItemForm.reset();
      toast({ title: "Line item added" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const updateLineItemMutation = useMutation({
    mutationFn: async ({ id, ...data }: { id: number; [key: string]: any }) => {
      const res = await apiRequest("PATCH", `/api/line-items/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devis.id, "line-items"] });
    },
  });

  const updateDevisMutation = useMutation({
    mutationFn: async (data: Record<string, string | null>) => {
      const res = await apiRequest("PATCH", `/api/devis/${devis.id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "intake") });
      queryClient.invalidateQueries({ queryKey: ["/api/devis", devis.id] });
    },
  });

  const { data: lotCatalog = [] } = useQuery<LotCatalog[]>({
    queryKey: ["/api/lot-catalog"],
  });

  const assignFromCatalogMutation = useMutation({
    mutationFn: async (catalogCode: string) => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/lots/assign-from-catalog`, {
        catalogCode,
        devisId: devis.id,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "lots") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "devis") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      toast({ title: "Lot assigned" });
    },
    onError: (error: Error) => {
      toast({ title: "Error assigning lot", description: error.message, variant: "destructive" });
    },
  });

  const createCatalogLotMutation = useMutation({
    mutationFn: async (data: { code: string; descriptionFr: string; descriptionUk?: string | null }) => {
      const res = await apiRequest("POST", `/api/lot-catalog`, data);
      return res.json();
    },
    onSuccess: (newEntry: LotCatalog) => {
      queryClient.invalidateQueries({ queryKey: ["/api/lot-catalog"] });
      assignFromCatalogMutation.mutate(newEntry.code);
      setAddingNewLot(false);
      setNewLotNumber("");
      setNewLotDescription("");
      setNewLotDescriptionUk("");
      toast({ title: "Lot added to master list and assigned" });
    },
    onError: (error: Error) => {
      toast({ title: "Error creating lot", description: error.message, variant: "destructive" });
    },
  });

  const suggestLotUkMutation = useMutation({
    mutationFn: async (data: { descriptionFr: string; code?: string }) => {
      const res = await apiRequest("POST", "/api/lot-catalog/translate", data);
      return (await res.json()) as { translation: string };
    },
    onError: (error: Error) => {
      toast({ title: "Could not suggest translation", description: error.message, variant: "destructive" });
    },
  });

  const handleSuggestNewLotUk = async () => {
    const fr = newLotDescription.trim();
    if (!fr) return;
    setSuggestingLotUk(true);
    try {
      const result = await suggestLotUkMutation.mutateAsync({ descriptionFr: fr, code: newLotNumber.trim() || undefined });
      if (result?.translation) setNewLotDescriptionUk(result.translation);
    } catch {
      // handled in onError
    } finally {
      setSuggestingLotUk(false);
    }
  };

  const currentLot = devis.lotId ? lots.find(l => l.id === devis.lotId) : undefined;
  const currentCatalogCode = currentLot?.lotNumber ?? "";

  const [voidDialogOpen, setVoidDialogOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");

  const recalcLineTotal = () => {
    const qty = parseFloat(lineItemForm.watch("quantity") || "0");
    const price = parseFloat(lineItemForm.watch("unitPriceHt") || "0");
    lineItemForm.setValue("totalHt", (qty * price).toFixed(2));
  };

  const isVoid = devis.status === "void";
  const missingLot = devis.lotId == null && !(devis.lotRefText ?? "").trim();
  const missingDescriptionUk = !devis.descriptionUk || devis.descriptionUk.trim() === "";
  const signOffBlocked = missingLot || missingDescriptionUk;

  const SIGN_OFF_STAGES = [
    { key: "received", label: "Received" },
    { key: "checked_internal", label: "Checked Internally" },
    { key: "approved_for_signing", label: "Approved for Signing" },
    { key: "sent_to_client", label: "Sent to Client" },
    { key: "client_signed_off", label: "Client Signed Off" },
  ];
  const currentStageIndex = SIGN_OFF_STAGES.findIndex(s => s.key === devis.signOffStage);
  const SENT_TO_CLIENT_INDEX = SIGN_OFF_STAGES.findIndex(s => s.key === "sent_to_client");
  // Open checks must be cleared before the architect can advance the devis to
  // 'sent_to_client' or beyond. The server enforces this with a 409, but we
  // also surface the lock visually on the stepper button.
  const openChecksQuery = useQuery<number>({
    queryKey: ["/api/devis", devis.id, "checks", "open-count"],
    queryFn: () => fetchOpenQuotationChecks(devis.id),
  });
  const openChecksCountForDevis = openChecksQuery.data;
  const checksUnavailable = openChecksQuery.isError || openChecksCountForDevis == null;
  const checksLocked = checksUnavailable || openChecksCountForDevis > 0;
  const { data: workflowReadiness, isError: readinessError, refetch: refetchReadiness } = useQuery<Record<number, DevisReadiness>>({
    queryKey: projectScopedKey(projectId, "devis-readiness"),
  });
  const readiness = workflowReadiness?.[devis.id];
  const workflowStatus = useDevisWorkflowStatus(devis.id);
  const checksRequirements: ActionRequirement[] = checksUnavailable
    ? [{ id: "checks-status", kind: openChecksQuery.isError ? "technical" : "waiting", message: openChecksQuery.isError ? "Contractor checks could not be loaded; clearance is unknown." : "Checking contractor questions before sending.", onResolve: () => { void openChecksQuery.refetch(); }, linkLabel: "Retry checks" }]
    : openChecksCountForDevis > 0 ? [quotationRequirement("checks", `${openChecksCountForDevis} unresolved contractor question(s).`, devis.id)] : [];
  const sendChecklist: ActionRequirement[] = [
    ...checksRequirements,
    ...(readiness ? readinessRequirements(readiness.blockers, devis.id, projectId).filter(item => !checksRequirements.length || item.id !== "checks") : [{
      id: "readiness", kind: readinessError ? "technical" as const : "waiting" as const,
      message: readinessError ? "Pre-send readiness is unavailable." : "Checking pre-send readiness.",
      onResolve: () => { void refetchReadiness(); }, linkLabel: "Retry readiness",
    }]),
  ];

  return (
    <div className={`ml-4 mt-1 mb-3 border-l-2 border-[rgba(0,0,0,0.08)] pl-4 space-y-4 ${isVoid ? "opacity-50" : ""}`} data-testid={`detail-devis-${devis.id}`}>
      <DevisWorkflow devisId={devis.id} stage={devis.signOffStage} status={devis.status}>
      {/* Keep one editor mounted independently of lazily visited workflow sections. */}
      <ArchitectQuotationEditor key={`architect-editor-${devis.id}`} devisId={devis.id} projectId={projectId} disabled={isArchived} hideTrigger />
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground" aria-label="Quotation workflow status">
        <span>{quotationAmountsUnavailable(devis) ? "Figures unavailable · review or re-extract the original PDF" : <>Quoted · <Amount value={parseFloat(devis.amountHt)} denomination="HT" /> · <Amount value={parseFloat(devis.amountTtc)} denomination="TTC" /></>}</span>
        <span>{financial ? commitmentLabel(financial) : "Commitment evidence · see financial summary"}</span>
        <span>{checksUnavailable ? (openChecksQuery.isError ? "Contractor checks unavailable" : "Checking contractor questions…") : `${openChecksCountForDevis} unresolved contractor question(s)`}{readiness ? ` · ${readiness.openClientChecks} client question(s)` : ""}</span>
      </div>
      {signOffBlocked && !isVoid && <WorkflowNotice group="review" message={`Sign-off blocked · ${missingLot ? "Lot assignment required. " : ""}${missingDescriptionUk ? "English works description required." : ""}`} />}
      {!isVoid && <div data-testid={`workflow-blockers-${devis.id}`}><ActionChecklist collapsible label="Before sending for signature" requirements={sendChecklist} reviewLinks={[
        quotationRequirement("lot", "Lot reference and saved quotation details.", devis.id),
        quotationRequirement("description", "English works description.", devis.id),
        quotationRequirement("translation", `Translated signature PDF${readiness ? ` · ${readiness.translationStatus}` : ""}.`, devis.id),
        quotationRequirement("checks", checksUnavailable ? "Contractor question clearance unknown." : `Contractor questions · ${openChecksCountForDevis} unresolved.`, devis.id),
        quotationRequirement("contact", "Client signing name and email.", devis.id, projectId),
        quotationRequirement("insurance", readiness?.insuranceOk ? "Insurance mirror check passed; live verdict is checked at send time." : "Insurance verdict and any recorded override.", devis.id),
      ]} /></div>}
      {workflowStatus.analysis.data?.quotationChanged && <WorkflowNotice group="prepare" tab="translation" message="Stale cost analysis · quotation changed. Review before sending; stale analysis is excluded from client packages." />}
      {workflowStatus.translation.data?.status === "failed" && <WorkflowNotice group="prepare" tab="translation" error message={`Translation failed · ${workflowStatus.translation.data.errorMessage ?? "Review Prepare package to retry."}`} />}
      {(workflowStatus.analysis.isError || workflowStatus.translation.isError) && <WorkflowNotice group="prepare" error message="Package status could not be loaded. Review before sending." onRetry={() => { void workflowStatus.analysis.refetch(); void workflowStatus.translation.refetch(); }} />}
      {updateDevisMutation.isError && <WorkflowNotice group="review" error message={`Quotation update failed · ${updateDevisMutation.error.message}`} />}
      {isFinancialSummaryError && <WorkflowNotice group="after" error message="Financial evidence could not be loaded." onRetry={() => void refetchFinancialSummary()} />}
      {devis.accountingState === "superseded" && ((invoices?.length ?? 0) > 0 || (avenants?.length ?? 0) > 0) && (
        <div
          className="mt-2 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300"
          data-testid={`warning-replaced-dangling-${devis.id}`}
        >
          This devis has been replaced, but{" "}
          {[
            (invoices?.length ?? 0) > 0 ? `${invoices!.length} invoice(s)` : null,
            (avenants?.length ?? 0) > 0 ? `${avenants!.length} avenant(s)` : null,
          ].filter(Boolean).join(" and ")}{" "}
          still reference it. They are not re-linked automatically — review them and re-attach to the replacement devis if needed.
        </div>
      )}
      <WorkflowSection group="review" summary={`${devis.status === "draft" ? "Draft · review required" : "Source & extraction"} · ${lineItems?.length ?? translationLineItems?.length ?? 0} lines`}>
      <div data-testid={`header-devis-detail-${devis.id}`}>
      <QuotationExtractionReview key={`review-${devis.id}`} devisId={devis.id} projectId={projectId} disabled={isArchived}
        hasPdf={hasPdf}
        documentLabel={devis.devisCode ?? undefined}
        rescrapeAction={<TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5 text-[11px] font-bold uppercase tracking-widest"
                    disabled={!hasPdf || rescrapeRunning}
                    onClick={() => setRescrapeConfirmOpen(true)}
                    data-testid={`button-rescrape-pdf-${devis.id}`}
                  >
                    {rescrapeRunning ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <RefreshCw size={13} />
                    )}
                    {rescrapeRunning ? "Re-scraping…" : "Re-scrape"}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-[10px] max-w-[240px]">
                {hasPdf
                  ? "Prepare a new extraction from the stored PDF in the background. Current content stays unchanged until you review and apply the candidate."
                  : "No PDF on file"}
              </TooltipContent>
            </Tooltip>
        </TooltipProvider>}
        viewPdfAction={<TooltipProvider delayDuration={200}><Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    className="h-8 gap-1.5 bg-[#0B2545] hover:bg-[#0B2545]/90 text-white text-[11px] font-bold uppercase tracking-widest"
                    disabled={!hasPdf}
                    onClick={onOpenPdfPopout}
                    data-testid={`button-view-pdf-prominent-${devis.id}`}
                  >
                    <FileText size={13} />
                    View PDF
                  </Button>
                </span>
              </TooltipTrigger>
              {!hasPdf && (
                <TooltipContent side="top" className="text-[10px]">No PDF on file</TooltipContent>
              )}
            </Tooltip></TooltipProvider>}
        documentActions={<TooltipProvider delayDuration={200}>
            {/* Task #451 — read-only Document Chain audit view. */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  href={`/devis/${devis.id}/document-chain`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-[11px] font-bold uppercase tracking-widest hover:bg-accent hover:text-accent-foreground"
                  data-testid={`link-document-chain-${devis.id}`}
                >
                  <FileText size={13} />
                  Chain
                </Link>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-[10px]">Document Chain — devis → situations → factures → certificats</TooltipContent>
            </Tooltip>
            {/* Task #198 — only rendered when the auto-upload to the
                 Renosud shared Drive has succeeded for this devis. */}
            {devis.driveWebViewLink && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <a
                    href={devis.driveWebViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-[11px] font-bold uppercase tracking-widest hover:bg-accent hover:text-accent-foreground"
                    data-testid={`link-view-on-drive-${devis.id}`}
                  >
                    <FileText size={13} />
                    Drive
                  </a>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-[10px]">Open in Renosud shared Drive</TooltipContent>
              </Tooltip>
            )}
        </TooltipProvider>}
        workingQuotationAction={<Button type="button" size="sm" variant="outline" disabled={isArchived}
          className="review-source-editor-trigger"
          onClick={() => window.dispatchEvent(new CustomEvent("quotation-review-open", { detail: devis.id }))}>
          Edit working quotation
        </Button>}
        extractionCorrectionAction={<ExtractionRowCorrection key={devis.id} devisId={devis.id} projectId={projectId} lines={lineItems ?? []} disabled={isArchived} compact />}
        correctionHistory={<DuplicateExtractionHistory key={devis.id} devisId={devis.id} />}
      />
      </div>
      {devis.notes && (
        <div
          className="rounded border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[12px] text-amber-900 dark:text-amber-200 whitespace-pre-wrap"
          data-testid={`text-devis-notes-${devis.id}`}
        >
          <span className="mr-1.5 text-[10px] font-semibold uppercase tracking-widest text-amber-600 dark:text-amber-400">Notes</span>
          {devis.notes}
        </div>
      )}
      <AlertDialog
        open={rescrapeConfirmOpen}
        onOpenChange={setRescrapeConfirmOpen}
      >
        <AlertDialogContent data-testid={`dialog-confirm-rescrape-${devis.id}`}>
          <AlertDialogHeader>
            <AlertDialogTitle>Re-scrape this devis?</AlertDialogTitle>
            <AlertDialogDescription>
              The AI will read <span className="font-semibold">{devis.devisCode}</span> again and
              prepare a candidate for comparison. Current line items, totals, wording,
              images and questions will not change. Review the proposed extraction
              against the original PDF before explicitly applying it.
              Existing human corrections and linked financial evidence remain protected.
              The window will close when you start, so you can continue working elsewhere in the app.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rescrapeMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={rescrapeMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                rescrapeMutation.mutate();
              }}
              data-testid={`button-confirm-rescrape-${devis.id}`}
            >
              {rescrapeMutation.isPending ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 size={13} className="animate-spin" />
                  Re-scraping…
                </span>
              ) : (
                "Re-scrape"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {!isVoid && (() => {
        const lotRefWarnings = ((devis.validationWarnings as any[]) || []).filter(
          (w: any) => w?.field === "lotReferences",
        );
        if (lotRefWarnings.length === 0) return null;
        return (
          <LotReferenceWarningBanner
            warnings={lotRefWarnings}
            projectId={projectId}
            devisId={devis.id}
            isArchived={isArchived}
          />
        );
      })()}
      <div className="space-y-1.5" data-testid={`section-advisories-${devis.id}`}>
        <TechnicalLabel>Extraction Advisories</TechnicalLabel>
        <AdvisoriesList subject={{ type: "devis", id: devis.id }} />
      </div>
      <DevisRefEditsHistory devisId={devis.id} projectId={projectId} />
      {isVoid && (
        <div className="flex items-center gap-3 p-3 rounded-xl bg-red-50 border border-red-200">
          <Ban size={16} className="text-red-500 shrink-0" />
          <div>
            <p className="text-[12px] font-bold text-red-700">This quotation is void</p>
            {devis.voidReason && <p className="text-[10px] text-red-600 mt-0.5">{devis.voidReason}</p>}
            <p className="text-[9px] text-red-500 mt-0.5">Excluded from all financial calculations</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="ml-auto h-7 text-[9px] font-bold uppercase tracking-widest border-red-300 text-red-600 hover:bg-red-100"
            onClick={() => {
              updateDevisMutation.mutate({ status: "pending", voidReason: null });
              toast({ title: "Quotation restored", description: "Devis is no longer void" });
            }}
            disabled={isArchived}
            data-testid={`button-unvoid-${devis.id}`}
          >
            Restore
          </Button>
        </div>
      )}

      {!isVoid && (
        <div className="space-y-3" data-testid={`section-signoff-requirements-${devis.id}`}>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <TechnicalLabel>Lot Assignment</TechnicalLabel>
              <p className="text-[9px] text-muted-foreground">Required for Certificat de Paiement</p>
              {!addingNewLot ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <Select
                    value={currentCatalogCode}
                    onValueChange={(val) => {
                      if (val === "__new__") {
                        setAddingNewLot(true);
                      } else {
                        assignFromCatalogMutation.mutate(val);
                      }
                    }}
                    disabled={isArchived || assignFromCatalogMutation.isPending}
                  >
                    <SelectTrigger className="flex-1" data-testid={`select-lot-${devis.id}`}>
                      <SelectValue placeholder="Select a lot..." />
                    </SelectTrigger>
                    <SelectContent>
                      {lotCatalog.map((entry) => (
                        <SelectItem key={entry.id} value={entry.code} data-testid={`option-lot-${entry.code}`}>
                          {entry.code} — {formatLotDescription(entry)}
                        </SelectItem>
                      ))}
                      <SelectItem value="__new__">+ Add new lot</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="space-y-2 p-2 rounded-lg border border-[rgba(0,0,0,0.08)] bg-white/50">
                  <p className="text-[9px] text-muted-foreground">Adds to the master list — available across all projects.</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      placeholder="Code (e.g. LOT3)"
                      value={newLotNumber}
                      onChange={(e) => setNewLotNumber(e.target.value)}
                      className="text-[11px]"
                      data-testid={`input-new-lot-number-${devis.id}`}
                    />
                    <Input
                      placeholder="French description"
                      value={newLotDescription}
                      onChange={(e) => setNewLotDescription(e.target.value)}
                      className="text-[11px]"
                      data-testid={`input-new-lot-desc-${devis.id}`}
                    />
                  </div>
                  <div className="relative">
                    <Input
                      placeholder="English description (optional)"
                      value={newLotDescriptionUk}
                      onChange={(e) => setNewLotDescriptionUk(e.target.value)}
                      className="text-[11px] pr-8"
                      data-testid={`input-new-lot-desc-uk-${devis.id}`}
                    />
                    <button
                      type="button"
                      onClick={handleSuggestNewLotUk}
                      disabled={suggestingLotUk || newLotDescription.trim().length === 0 || isArchived}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
                      title="Suggest English translation"
                      data-testid={`button-suggest-new-lot-uk-${devis.id}`}
                    >
                      {suggestingLotUk ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />}
                    </button>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!newLotNumber.trim() || !newLotDescription.trim() || createCatalogLotMutation.isPending || assignFromCatalogMutation.isPending || isArchived}
                      onClick={() => createCatalogLotMutation.mutate({ code: newLotNumber.trim(), descriptionFr: newLotDescription.trim(), descriptionUk: newLotDescriptionUk.trim() || null })}
                      data-testid={`button-save-new-lot-${devis.id}`}
                    >
                      <span className="text-[9px] font-bold uppercase tracking-widest">
                        {createCatalogLotMutation.isPending ? "Saving..." : "Save & Assign"}
                      </span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => { setAddingNewLot(false); setNewLotNumber(""); setNewLotDescription(""); setNewLotDescriptionUk(""); }}
                      data-testid={`button-cancel-new-lot-${devis.id}`}
                    >
                      <span className="text-[9px] font-bold uppercase tracking-widest">Cancel</span>
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <TechnicalLabel>Works Description (English)</TechnicalLabel>
              <p className="text-[9px] text-muted-foreground">Required for Certificat de Paiement</p>
              <div className="relative">
                <div className="absolute left-0 top-0 bottom-0 w-[3px] rounded-l-md" style={{ backgroundColor: "#c1a27b" }} />
                <Input
                  className="pl-4 text-[11px]"
                  placeholder="Enter works description in English..."
                  value={descriptionUkLocal}
                  onChange={(e) => setDescriptionUkLocal(e.target.value)}
                  onBlur={(e) => {
                    const val = e.target.value.trim();
                    if (val !== (devis.descriptionUk || "")) {
                      updateDevisMutation.mutate({ descriptionUk: val || null });
                      toast({ title: "Works description updated" });
                    }
                  }}
                  disabled={isArchived}
                  data-testid={`input-description-uk-${devis.id}`}
                />
              </div>
            </div>
          </div>

          {signOffBlocked && (
            <div className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200" data-testid={`warning-signoff-blocked-${devis.id}`}>
              <AlertTriangle size={14} className="text-amber-500 shrink-0" />
              <p className="text-[10px] text-amber-700 font-medium">
                Lot assignment and English works description are required before sign-off can proceed
              </p>
            </div>
          )}
        </div>
      )}

      </WorkflowSection>
      <div className="flex items-center gap-1.5 py-2 overflow-x-auto" data-testid={`stepper-signoff-${devis.id}`}>
        {SIGN_OFF_STAGES.map((stage, idx) => {
          const isCompleted = idx <= currentStageIndex && !isVoid;
          const isCurrent = idx === currentStageIndex && !isVoid;
          // Checks gate: we cannot advance to 'sent_to_client' (or any later
          // stage) while there are open contractor questions.
          // Opening the send composer is not a send. It must remain reachable
          // for an explicit architect authorization; the panel/server own it.
          const opensSendComposer = stage.key === "sent_to_client" && devis.signOffStage === "approved_for_signing";
          const lockedByChecks = checksLocked && !opensSendComposer && idx >= SENT_TO_CLIENT_INDEX && currentStageIndex < SENT_TO_CLIENT_INDEX;
          const lockTitle = lockedByChecks
            ? checksUnavailable ? "Contractor check status must be available before sending." : `Resolve ${openChecksCountForDevis} contractor question(s) before sending.`
            : undefined;
          const requirements: ActionRequirement[] = [
            ...(isVoid || isArchived ? [{ id: "readonly", kind: "readonly" as const, message: isVoid ? "This quotation is void. Restore it before changing its stage." : "This project is archived. Restore the project before making changes." }] : []),
            ...(idx > currentStageIndex && idx > 0 ? stageRequirements(devis) : []),
            ...(lockedByChecks ? checksRequirements : []),
            ...(idx >= SENT_TO_CLIENT_INDEX && idx > currentStageIndex && !requiresStageReopenConfirmation(devis.signOffStage, stage.key) && (stage.key === "client_signed_off" || devis.signOffStage !== "approved_for_signing")
              ? [quotationRequirement("signature", stage.key === "client_signed_off" ? "A recorded client signature is required. This stage cannot be set manually here." : "Approve this quotation for signing before sending to the client.", devis.id)] : []),
          ];
          return (
            <div key={stage.key} className="flex items-center gap-1.5 flex-1">
              <BlockedAction
                type="button"
                actionLabel={`Before ${stage.label}`}
                requirements={requirements}
                title={lockTitle}
                aria-disabled={lockedByChecks ? "true" : undefined}
                className={`flex-1 px-2 py-1.5 rounded-lg border text-[9px] font-bold uppercase tracking-wide text-center transition-all flex items-center justify-center gap-1
                  ${isVoid
                    ? "border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed"
                    : lockedByChecks
                      ? "border-amber-300 bg-amber-50 text-amber-600 cursor-not-allowed"
                      : isCurrent
                        ? "border-[#0B2545] bg-[#0B2545] text-white shadow-sm"
                        : isCompleted
                          ? "border-emerald-300 bg-emerald-50 text-emerald-700 cursor-pointer hover:bg-emerald-100"
                          : "border-slate-200 bg-white text-slate-400 cursor-pointer hover:border-slate-300 hover:text-slate-600"
                  }`}
                onClick={() => {
                  if (isVoid || isArchived) return;
                  if (idx === currentStageIndex) return;
                  if (requiresStageReopenConfirmation(devis.signOffStage, stage.key)) {
                    setStageRecoveryRequest({
                      action: "reopen",
                      expectedStage: devis.signOffStage!,
                      targetStage: stage.key,
                      targetLabel: stage.label,
                    });
                    return;
                  }
                  // IMPORTANT: do not use `disabled` for the locked-by-checks
                  // case — disabled buttons swallow the click and we lose the
                  // chance to explain why to the user via toast.
                  if (lockedByChecks) {
                    toast({ title: "Sign-off bloqué", description: lockTitle!, variant: "destructive" });
                    return;
                  }
                  if (signOffBlocked && idx > currentStageIndex && idx > 0) {
                    toast({ title: "Sign-off blocked", description: "Lot assignment and English works description are required before advancing", variant: "destructive" });
                    return;
                  }
                  // Task #257 — forward moves into `sent_to_client` /
                  // `client_signed_off` are sealed server-side (409): the
                  // ONLY way to send is the SigningPanel's Archisign flow,
                  // which also delivers the mandatory client-context email.
                  // Protected backward moves use the audited recovery dialog above.
                  if (idx >= SENT_TO_CLIENT_INDEX && idx > currentStageIndex) {
                    if (stage.key === "sent_to_client" && devis.signOffStage === "approved_for_signing") {
                      toast({
                        title: "Envoi via signature électronique",
                        description:
                          "L'envoi au client passe par le panneau « Signature électronique » : rédigez le message d'accompagnement puis confirmez.",
                      });
                      window.dispatchEvent(
                        new CustomEvent(OPEN_SIGNING_SEND_EVENT, { detail: { devisId: devis.id } }),
                      );
                    } else if (stage.key === "client_signed_off") {
                      toast({
                        title: "Étape automatique",
                        description:
                          "« Client Signed Off » est enregistré automatiquement lorsque le client signe le devis via Archisign.",
                        variant: "destructive",
                      });
                    } else {
                      toast({
                        title: "Étape non disponible",
                        description:
                          "Le devis doit d'abord atteindre « Approved for Signing » avant l'envoi au client via la signature électronique.",
                        variant: "destructive",
                      });
                    }
                    return;
                  }
                  updateDevisMutation.mutate({ signOffStage: stage.key }, {
                    onSuccess: () => toast({ title: `Stage: ${stage.label}` }),
                    onError: (error: Error) => toast({ title: "Could not update stage", description: error.message, variant: "destructive" }),
                  });
                }}
                disabled={!!stageRecoveryRequest || updateDevisMutation.isPending}
                data-testid={`button-stage-${stage.key}-${devis.id}`}
              >
                {lockedByChecks && <Ban size={9} />}
                {stage.label}
              </BlockedAction>
              {idx < SIGN_OFF_STAGES.length - 1 && (
                <ChevronRight size={10} className={isCompleted && idx < currentStageIndex ? "text-emerald-400" : "text-slate-300"} />
              )}
            </div>
          );
        })}
        {!isVoid && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2 gap-1 ml-2 border-red-200 text-red-500 hover:bg-red-50 hover:text-red-700 shrink-0"
            onClick={() => setVoidDialogOpen(true)}
            disabled={isArchived}
            data-testid={`button-void-${devis.id}`}
          >
            <Ban size={10} />
            <span className="text-[8px] font-bold uppercase tracking-widest">Void</span>
          </Button>
        )}
      </div>

      {!isVoid && canRestoreSignedStage(devis) && (
        <div className="flex flex-wrap items-center gap-2" data-testid={`stage-recovery-actions-${devis.id}`}>
          <Button variant="outline" size="sm" disabled={isArchived || !!stageRecoveryRequest || updateDevisMutation.isPending}
            onClick={() => setStageRecoveryRequest({ action: "restore", expectedStage: devis.signOffStage! })}
            data-testid={`button-restore-signed-status-${devis.id}`}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Restore signed status
          </Button>
          <p className="text-[11px] text-muted-foreground">Use the existing signed PDF. No new signature or emails; original dates and insurance checks are preserved.</p>
        </div>
      )}
      {stageRecoveryRequest && <StageRecoveryDialog devisId={devis.id} projectId={projectId}
        request={stageRecoveryRequest} onClose={() => setStageRecoveryRequest(null)} />}

      <WorkflowSection group="prepare" summary={`Translation · ${workflowStatus.translation.data?.status ?? readiness?.translationStatus ?? "loading"} · analysis ${workflowStatus.analysis.data?.analysis?.status ?? "not attached"}`}>
      <SupportingPdfsPanel
        devisId={devis.id}
        isArchived={isArchived}
        signOffStage={devis.signOffStage}
        status={devis.status}
        hasSigningSnapshot={!!devis.archisignPinnedPdfStorageKey || !!devis.signedPdfStorageKey}
      />
      <ClientWorksheetPanel devisId={devis.id} isArchived={isArchived} hasLines={(lineItems?.length ?? 0) > 0} />
      <QuotationChecksPanel devisId={devis.id} isArchived={isArchived} hasLines={(lineItems?.length ?? 0) > 0}
        linesSignature={(lineItems ?? []).map(l => `${l.id}:${l.quantity}:${l.unitPriceHt}:${l.totalHt}:${l.description.length}`).join("|")} />
      <DevisDetailTabs
        devis={devis}
        lineItems={lineItems}
        translationLineItems={translationLineItems}
        avenants={avenants}
        invoices={invoices}
        isArchived={isArchived}
        onOpenAvenantDialog={onOpenAvenantDialog}
        onOpenInvoiceUpload={onOpenInvoiceUpload}
        onAddLineItem={() => {
          lineItemForm.reset({ devisId: devis.id, lineNumber: (lineItems?.length ?? 0) + 1, description: "", quantity: "1", unit: "u", unitPriceHt: "0.00", totalHt: "0.00", percentComplete: "0" });
          setLineItemDialogOpen(true);
        }}
        onUpdateLineItem={(id, data) => updateLineItemMutation.mutateAsync({ id, ...data })}
      />
      </WorkflowSection>

      {/* Bottom-mirror digest of contractor questions sits BELOW the line-items
          table (Variant B layout from the canvas). Architects flag rows red in
          the table above, the popover seeds the question, and this panel
          summarises what will go out in the next email round. Kept above the
          sign-off stepper so checksLocked gating stays visually adjacent to
          the gated SENT_TO_CLIENT button. */}
      <WorkflowSection group="send" summary={`${checksUnavailable ? openChecksQuery.isError ? "Checks unavailable" : "Checking questions…" : `${openChecksCountForDevis} contractor questions`} · ${readiness?.signature ?? devis.signOffStage ?? "Not sent"}`}>
      {!isVoid && (
        <ChecksPanel
          devisId={devis.id}
          projectId={projectId}
          isArchived={isArchived}
          contractorEmail={contractors.find((c) => c.id === devis.contractorId)?.email ?? null}
          lineItems={lineItems ?? []}
        />
      )}
      {isVoid && <p className="text-[11px] text-muted-foreground">This quotation is void. Sending and signing are unavailable.</p>}
      </WorkflowSection>
      <DevisAfterSigning devis={devis} projectId={projectId} isArchived={isArchived} financial={financial}
        progress={progress} invoiceCount={invoices?.length ?? 0} avenantCount={avenants?.length ?? 0}
        isError={isFinancialSummaryError} isFetching={isFinancialSummaryFetching} onRetry={() => void refetchFinancialSummary()}
        onCreateCertificat={onCreateCertificat} />
      </DevisWorkflow>

      <Dialog open={voidDialogOpen} onOpenChange={setVoidDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-[16px] font-black uppercase tracking-tight text-red-700">Mark Quotation as Void</DialogTitle>
            <DialogDescription className="text-[11px]">
              This quotation will be excluded from all financial calculations and tracking. You can restore it later.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <TechnicalLabel>Reason for voiding</TechnicalLabel>
              <Textarea
                className="mt-1 resize-none text-[11px]"
                placeholder="e.g. Mistake, change of contractor, budget revision..."
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                data-testid="input-void-reason"
              />
            </div>
            <Button
              className="w-full bg-red-600 hover:bg-red-700 text-white"
              onClick={() => {
                updateDevisMutation.mutate({ status: "void", voidReason: voidReason || null });
                toast({ title: "Quotation voided", description: "Excluded from all calculations" });
                setVoidDialogOpen(false);
                setVoidReason("");
              }}
              disabled={updateDevisMutation.isPending}
              data-testid="button-confirm-void"
            >
              <Ban size={14} />
              <span className="text-[9px] font-bold uppercase tracking-widest">
                {updateDevisMutation.isPending ? "Voiding..." : "Confirm Void"}
              </span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={lineItemDialogOpen} onOpenChange={setLineItemDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[16px] font-black uppercase tracking-tight">Add Line Item</DialogTitle>
            <DialogDescription className="text-[11px]">Add a line item to this devis for progress tracking</DialogDescription>
          </DialogHeader>
          <Form {...lineItemForm}>
            <form onSubmit={lineItemForm.handleSubmit((d) => createLineItemMutation.mutate(d))} className="space-y-4">
              <FormField control={lineItemForm.control} name="description" render={({ field }) => (
                <FormItem>
                  <FormLabel><TechnicalLabel>Description</TechnicalLabel></FormLabel>
                  <FormControl><Input {...field} data-testid="input-line-desc" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <div className="grid grid-cols-3 gap-4">
                <FormField control={lineItemForm.control} name="quantity" render={({ field }) => (
                  <FormItem>
                    <FormLabel><TechnicalLabel>Qty</TechnicalLabel></FormLabel>
                    <FormControl><Input {...field} type="number" step="0.001" onBlur={() => recalcLineTotal()} data-testid="input-line-qty" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={lineItemForm.control} name="unitPriceHt" render={({ field }) => (
                  <FormItem>
                    <FormLabel><TechnicalLabel>Unit Price</TechnicalLabel></FormLabel>
                    <FormControl><Input {...field} type="number" step="0.01" onBlur={() => recalcLineTotal()} data-testid="input-line-price" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={lineItemForm.control} name="totalHt" render={({ field }) => (
                  <FormItem>
                    <FormLabel><TechnicalLabel>Total HT</TechnicalLabel></FormLabel>
                    <FormControl><Input {...field} type="number" step="0.01" readOnly data-testid="input-line-total" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
              <Button type="submit" className="w-full" disabled={createLineItemMutation.isPending} data-testid="button-submit-line">
                <span className="text-[9px] font-bold uppercase tracking-widest">
                  {createLineItemMutation.isPending ? "Adding..." : "Add Line Item"}
                </span>
              </Button>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
