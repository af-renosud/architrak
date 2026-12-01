import { useState, useEffect, useMemo } from "react";
import { ArchitectInvoiceBadge } from "@/components/certificats/ArchitectInvoiceSection";
import { useInvoiceAwareCertificatSend } from "@/hooks/use-invoice-aware-certificat-send";
import { AppLayout } from "@/components/layout/AppLayout";
import { SectionHeader } from "@/components/ui/section-header";
import { LuxuryCard } from "@/components/ui/luxury-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { TechnicalLabel } from "@/components/ui/technical-label";
import { CertificateRefBadge } from "@/components/ui/certificate-ref-badge";
import { FolderOpen, ArrowLeft, MapPin, User, FileText, Layers, ScrollText, Award, Coins, BarChart3, Plus, Eye, EyeOff, ChevronRight, Pencil, Upload, Download, ExternalLink, MessageSquare, Send, Clock, RefreshCw, FileCheck, AlertTriangle, Settings, Loader2, FolderDown, Archive, ArchiveRestore, Mail, Phone, Lock, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { Link, useParams, useSearch } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { insertFeeSchema, insertFeeEntrySchema, insertLotSchema, insertMarcheSchema } from "@shared/schema";
import type { Project, Devis, Lot, Marche, Certificat, CertificatPayment, Fee, FeeEntry, Contractor, Invoice, ProjectDocument, ProjectCommunication, PaymentReminder } from "@shared/schema";
import {
  ContextEmailResendButton,
  parseDevisIdFromContextEmailDedupeKey,
} from "@/components/communications/ContextEmailResendButton";
import { DevisTab } from "@/components/devis/DevisTab";
import { PreservedTabsContent } from "@/components/devis/DevisWorkflow";
import { IntakeTab } from "@/components/intake/IntakeTab";
import { OutstandingFeesPanel } from "@/components/fees/OutstandingFeesPanel";
import { OutstandingFeesBanner } from "@/components/fees/OutstandingFeesBanner";
import { DesignContractCard } from "@/components/projects/DesignContractCard";
import { ProjectContactEditor } from "@/components/projects/ProjectContactEditor";
import { BlockedAction, focusActionTarget } from "@/components/ui/blocked-action";
import { certificateSendRequirements } from "@/components/certificats/certificate-action-requirements";
import { CreateMultiCertificatDialog, FacturesTab } from "@/components/factures/FacturesTab";
import { openPendingTab, showPdfInTab } from "@/lib/pdf-blob-tab";
import {
  CertificateCreationRouter,
  resolveCertificateCreationOptions,
  type CertificateCreationOptions,
} from "@/components/certificats/CertificateCreationRouter";
import { NeedsReviewTab } from "@/components/reconciliation/NeedsReviewTab";
import { AccountingStatusBadge } from "@/components/reconciliation/AccountingStatusBadge";
import { Receipt, Inbox } from "lucide-react";
import { z } from "zod";
import { format } from "date-fns";
import { apiRequest, queryClient, ApiError, projectScopedKey } from "@/lib/queryClient";
import { getManualCertificatCreationErrorToast } from "@/lib/certificat-creation-errors";
import {
  canSendCertificat,
  hasCertificatDeliveryEvidence,
  isFalseSentCertificat,
  type CertificatWithDelivery,
} from "@/lib/certificat-delivery";
import { PvReceptionBadge, PvReceptionDialog } from "@/components/marche/PvReceptionDialog";
import { CertificatDetailDialog } from "@/components/certificats/CertificatDetailDialog";
import {
  AutomaticTvaFields,
  type ManualCertificatPreview,
} from "@/components/certificats/AutomaticTvaFields";
import {
  ManualCertificateTotals,
  RetentionReview,
} from "@/components/certificats/ManualCertificateTotals";
import {
  manualCertificatPreviewKey,
  manualCertificatPreviewQueryOptions,
} from "@/lib/manual-certificat-preview";
import { PlanningEnvelopeTab } from "@/components/projects/PlanningEnvelopeTab";
import { CommitmentEvidenceSummary } from "@/components/projects/CommitmentEvidenceSummary";
import { GlobalProjectBudget } from "@/components/projects/GlobalProjectBudget";
import { commitmentLabel, isSignedCommitment, type FinancialSummary } from "@/lib/financial-summary";

import { Amount } from "@/components/ui/amount";
import { formatCurrency as fmt } from "@/lib/utils";

interface AccountingStatusSummary {
  projectId: number;
  status: "clean" | "pending_analysis" | "needs_review" | "resolved";
  provisionalCount: number;
  supersededCount: number;
  needsReviewCount: number;
  eurosAtRisk: number;
}

function CommissionInput({ projectId, initialValue }: { projectId: number; initialValue: string }) {
  const { toast } = useToast();
  const [value, setValue] = useState(initialValue);
  const [savedValue, setSavedValue] = useState(initialValue);

  useEffect(() => {
    setValue(initialValue);
    setSavedValue(initialValue);
  }, [initialValue]);

  const saveMutation = useMutation({
    mutationFn: async (newPct: string) => {
      await apiRequest("PATCH", `/api/projects/${projectId}`, { feePercentage: newPct });
    },
    onSuccess: (_data, newPct) => {
      setSavedValue(newPct);
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId) });
      toast({ title: "Commission rate saved" });
    },
    onError: (error: Error) => {
      setValue(savedValue);
      toast({ title: "Failed to save commission rate", description: error.message, variant: "destructive" });
    },
  });
  return (
    <div className="flex items-center gap-1.5 mt-1">
      <Input
        type="number"
        step="0.1"
        min="0"
        max="100"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => {
          if (value !== savedValue) saveMutation.mutate(value);
        }}
        className="w-20 h-8 text-[13px] font-semibold border-[#c1a27b]/40 focus:border-[#c1a27b]"
        data-testid="input-commission-pct"
      />
      <span className="text-[12px] text-muted-foreground">%</span>
      {saveMutation.isPending && <span className="text-[10px] text-muted-foreground">Saving...</span>}
    </div>
  );
}

// Task #243 — project-wide Compte Prorata levy rate. Applied to every marché's
// certificats except the prorata-manager marché (which collects the fund).
function ProrataInput({ projectId, initialValue }: { projectId: number; initialValue: string }) {
  const { toast } = useToast();
  const [value, setValue] = useState(initialValue);
  const [savedValue, setSavedValue] = useState(initialValue);

  useEffect(() => {
    setValue(initialValue);
    setSavedValue(initialValue);
  }, [initialValue]);

  const saveMutation = useMutation({
    mutationFn: async (newPct: string) => {
      await apiRequest("PATCH", `/api/projects/${projectId}`, { prorataPercentage: newPct });
    },
    onSuccess: (_data, newPct) => {
      setSavedValue(newPct);
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId) });
      toast({ title: "Compte Prorata rate saved" });
    },
    onError: (error: Error) => {
      setValue(savedValue);
      toast({ title: "Failed to save Compte Prorata rate", description: error.message, variant: "destructive" });
    },
  });
  return (
    <div className="flex items-center gap-1.5 mt-1">
      <Input
        type="number"
        step="0.1"
        min="0"
        max="100"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => {
          if (value !== savedValue) saveMutation.mutate(value);
        }}
        className="w-20 h-8 text-[13px] font-semibold border-[#c1a27b]/40 focus:border-[#c1a27b]"
        data-testid="input-prorata-pct"
      />
      <span className="text-[12px] text-muted-foreground">%</span>
      {saveMutation.isPending && <span className="text-[10px] text-muted-foreground">Saving...</span>}
    </div>
  );
}

const certFormSchema = z.object({
  projectId: z.number().int().positive(),
  contractorId: z.number().int().positive("Select a contractor"),
  // Task #874 — period entries chain by issue date, so it is required.
  dateIssued: z
    .string()
    .nullable()
    .refine((value) => !!value, "Enter the issue date"),
  totalWorksAmount: z.string().min(1, "Enter the works carried out this period"),
  totalWorksAmountBasis: z.enum(["ht", "ttc"]),
  pvMvAdjustment: z.string().default("0.00"),
  retenueOverride: z.string().optional(),
  status: z.enum(["draft", "ready", "paid"]).default("draft"),
  notes: z.string().nullable(),
  // Task #874 — manual entry is an exception; the reason is required and
  // stored with the certificate.
  manualExceptionReason: z.string().trim().min(10, "Explain why no invoice is available"),
});
type CertFormValues = z.infer<typeof certFormSchema>;

const feeFormSchema = insertFeeSchema.extend({
  feeAmountHt: z.string().min(1, "Required"),
  remainingAmount: z.string().min(1, "Required"),
});
type FeeFormValues = z.infer<typeof feeFormSchema>;

const entryFormSchema = insertFeeEntrySchema.extend({
  baseHt: z.string().min(1, "Required"),
  feeRate: z.string().min(1, "Required"),
  feeAmount: z.string().min(1, "Required"),
});
type EntryFormValues = z.infer<typeof entryFormSchema>;

interface ArchidocClientEntry {
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  homeAddress?: string;
}

function ClientCard({
  project,
  onRefresh,
  refreshing,
  disabled,
}: {
  project: Project;
  onRefresh: () => void;
  refreshing: boolean;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const archidocId = project.archidocId;
  const archidocClientsRaw: unknown = project.archidocClients;
  const archidocClients: ArchidocClientEntry[] = Array.isArray(archidocClientsRaw)
    ? (archidocClientsRaw as ArchidocClientEntry[])
    : [];
  const lastSyncedAt = project.lastSyncedAt;

  const fallbackEntry: ArchidocClientEntry | null =
    archidocClients.length === 0 && (project.clientName || project.clientContactEmail || project.clientAddress)
      ? {
          name: project.clientContactName ?? project.clientName ?? undefined,
          email: project.clientContactEmail ?? undefined,
          address: project.clientAddress ?? undefined,
        }
      : null;
  const entries: ArchidocClientEntry[] =
    archidocClients.length > 0 ? archidocClients : fallbackEntry ? [fallbackEntry] : [];

  return (
    <LuxuryCard className="py-3" data-testid="card-client-record">
      <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex flex-1 items-center gap-3 min-w-0 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-4"
          data-testid="button-toggle-client-record"
        >
          <ChevronRight size={16} aria-hidden="true" className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
          <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
            <Users size={16} className="text-primary" />
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-bold uppercase tracking-tight text-foreground">
              Client Record
            </p>
            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-widest text-muted-foreground">
                <Lock size={9} /> Read-only · managed in Archidoc
              </span>
              {archidocId && (
                <span className="text-[9px] text-muted-foreground font-mono" data-testid="text-client-archidoc-id">
                  AD-{String(archidocId).slice(0, 8).toUpperCase()}
                </span>
              )}
            </div>
          </div>
          <span className="ml-auto text-xs text-muted-foreground whitespace-nowrap">
            {open ? "Hide details" : "Show details"}
          </span>
        </button>
        </CollapsibleTrigger>
        <div className="flex items-center gap-2 flex-wrap">
          {lastSyncedAt && (
            <span className="text-[9px] text-muted-foreground" data-testid="text-client-last-synced">
              Last synced:{" "}
              {new Date(lastSyncedAt).toLocaleDateString("fr-FR", {
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
          {archidocId && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2"
              onClick={onRefresh}
              disabled={refreshing || disabled}
              data-testid="button-refresh-client"
            >
              <RefreshCw size={10} className={refreshing ? "animate-spin" : ""} />
              <span className="text-[8px] font-bold uppercase tracking-widest">
                {refreshing ? "Refreshing..." : "Refresh from Archidoc"}
              </span>
            </Button>
          )}
        </div>
      </div>

      <CollapsibleContent className="pt-4" data-testid="client-record-details">
      {entries.length === 0 ? (
        <div className="text-center py-6" data-testid="empty-client-record">
          <p className="text-[11px] text-muted-foreground">
            No client details synced from Archidoc yet.
          </p>
          {archidocId && (
            <p className="text-[10px] text-muted-foreground mt-1">
              Click "Refresh from Archidoc" to pull the latest data.
            </p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {entries.map((c, idx) => {
            const name = (c.name ?? "").trim();
            const email = (c.email ?? "").trim();
            const phone = (c.phone ?? "").trim();
            const address = (c.homeAddress ?? c.address ?? "").trim();
            return (
              <div
                key={idx}
                className="rounded-lg border border-border bg-muted/20 p-3 space-y-2"
                data-testid={`card-client-entry-${idx}`}
              >
                <div className="flex items-center gap-2">
                  <User size={12} className="text-muted-foreground" />
                  <span
                    className="text-[12px] font-semibold text-foreground"
                    data-testid={`text-client-name-${idx}`}
                  >
                    {name || <span className="text-muted-foreground italic">No name on file</span>}
                  </span>
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <Mail size={11} className="text-muted-foreground flex-shrink-0" />
                  {email ? (
                    <a
                      href={`mailto:${email}`}
                      className="text-[11px] text-primary hover:underline truncate"
                      data-testid={`link-client-email-${idx}`}
                    >
                      {email}
                    </a>
                  ) : (
                    <span className="text-[11px] text-muted-foreground italic">No email</span>
                  )}
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <Phone size={11} className="text-muted-foreground flex-shrink-0" />
                  {phone ? (
                    <a
                      href={`tel:${phone.replace(/\s+/g, "")}`}
                      className="text-[11px] text-primary hover:underline truncate"
                      data-testid={`link-client-phone-${idx}`}
                    >
                      {phone}
                    </a>
                  ) : (
                    <span className="text-[11px] text-muted-foreground italic">No phone</span>
                  )}
                </div>
                <div className="flex items-start gap-2 min-w-0">
                  <MapPin size={11} className="text-muted-foreground flex-shrink-0 mt-0.5" />
                  {address ? (
                    <span
                      className="text-[11px] text-muted-foreground"
                      data-testid={`text-client-address-${idx}`}
                    >
                      {address}
                    </span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground italic">No address</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      </CollapsibleContent>
      </Collapsible>
    </LuxuryCard>
  );
}

export default function ProjectDetail() {
  const params = useParams<{ id: string }>();
  const projectId = params.id;
  const search = useSearch();
  const searchParams = new URLSearchParams(search);
  const deepLinkDevisId = (() => {
    const raw = searchParams.get("devis");
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  })();
  const deepLinkTab = searchParams.get("tab");
  const deepLinkPvMarcheId = (() => {
    const raw = searchParams.get("pvMarche");
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  })();
  // `?invoice=<id>` deep-links (from the intake list's "View invoice") land on
  // the Factures tab even without an explicit `?tab=` param.
  const deepLinkInvoiceId = (() => {
    const raw = searchParams.get("invoice");
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  })();
  const [activeTab, setActiveTab] = useState<string>(
    deepLinkTab && deepLinkTab.length > 0
      ? deepLinkTab
      : deepLinkDevisId
        ? "devis"
        : deepLinkInvoiceId
          ? "factures"
          : "resume",
  );
  // Internal intake/destination links can change only the search string while
  // this same project component stays mounted.
  useEffect(() => {
    setActiveTab(deepLinkTab || (deepLinkDevisId ? "devis" : deepLinkInvoiceId ? "factures" : "resume"));
  }, [projectId, deepLinkTab, deepLinkDevisId, deepLinkInvoiceId]);
  const deepLinkCheckId = (() => {
    const raw = searchParams.get("check");
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  })();
  const { toast } = useToast();

  const [certDialogOpen, setCertDialogOpen] = useState(false);
  const [certContextDialogOpen, setCertContextDialogOpen] = useState(false);
  const [routingCertDevisId, setRoutingCertDevisId] = useState<number | null>(null);
  const [sourceCertContext, setSourceCertContext] = useState<{
    devis: Devis;
    contractor: Contractor;
    invoices: Invoice[];
  } | null>(null);
  const [lockedCertContext, setLockedCertContext] = useState<{
    contractorId: number;
    devisId: number;
  } | null>(null);
  const [certRouterContext, setCertRouterContext] = useState<{
    devis: Devis;
    contractor: Contractor;
    options: CertificateCreationOptions;
  } | null>(null);
  const [viewingCert, setViewingCert] = useState<CertificatWithDelivery | null>(null);
  const [feeDialogOpen, setFeeDialogOpen] = useState(false);
  const [entryDialogOpen, setEntryDialogOpen] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<number | null>(null);
  const [lotDialogOpen, setLotDialogOpen] = useState(false);
  const [editingLot, setEditingLot] = useState<Lot | null>(null);
  const [marcheDialogOpen, setMarcheDialogOpen] = useState(false);
  const [markInvoicedEntryId, setMarkInvoicedEntryId] = useState<number | null>(null);
  const [markInvoicedRef, setMarkInvoicedRef] = useState("");
  const [showVoidSummary, setShowVoidSummary] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewingCertId, setPreviewingCertId] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  const { data: project, isLoading } = useQuery<Project>({
    queryKey: projectScopedKey(projectId),
  });

  const devisQuery = useQuery<Devis[]>({
    queryKey: projectScopedKey(projectId, "devis"),
    enabled: !!project,
  });
  const devisList = devisQuery.data;

  const { data: lotsList } = useQuery<Lot[]>({
    queryKey: projectScopedKey(projectId, "lots"),
    enabled: !!project,
  });

  const { data: marchesList } = useQuery<Marche[]>({
    queryKey: projectScopedKey(projectId, "marches"),
    enabled: !!project && !!project.hasMarche,
  });

  // Task #465 — client-payment ledger for paid/partial badges + summary.
  const { data: projectPayments } = useQuery<CertificatPayment[]>({
    queryKey: projectScopedKey(projectId, "certificat-payments"),
  });
  const paidByCert = useMemo(() => {
    const map = new Map<number, number>();
    for (const p of projectPayments ?? []) {
      map.set(p.certificatId, (map.get(p.certificatId) ?? 0) + parseFloat(p.amount));
    }
    return map;
  }, [projectPayments]);
  const totalClientPaid = useMemo(
    () => Array.from(paidByCert.values()).reduce((s, v) => s + v, 0),
    [paidByCert],
  );

  const certificatsQuery = useQuery<CertificatWithDelivery[]>({
    queryKey: projectScopedKey(projectId, "certificats"),
    enabled: !!project,
  });
  const certificatsList = certificatsQuery.data;

  const { data: feesList } = useQuery<Fee[]>({
    queryKey: projectScopedKey(projectId, "fees"),
    enabled: !!project,
  });

  const { data: feeEntries } = useQuery<FeeEntry[]>({
    queryKey: projectScopedKey(projectId, "fee-entries"),
    enabled: !!project,
  });

  const contractorsQuery = useQuery<Contractor[]>({
    queryKey: ["/api/contractors"],
    enabled: !!project,
  });
  const contractors = contractorsQuery.data;

  const projectInvoicesQuery = useQuery<Invoice[]>({
    queryKey: projectScopedKey(projectId, "invoices"),
    enabled: !!project,
  });
  const projectInvoices = projectInvoicesQuery.data;

  const certificatInvoiceLinksQuery = useQuery<Array<{ invoiceId: number }>>({
    queryKey: projectScopedKey(projectId, "certificat-invoice-links"),
    enabled: !!project,
  });

  const { data: financialSummary } = useQuery<FinancialSummary>({
    queryKey: projectScopedKey(projectId, "financial-summary"),
    enabled: !!project,
  });

  const { data: accountingStatus } = useQuery<AccountingStatusSummary>({
    queryKey: projectScopedKey(projectId, "accounting-status"),
    enabled: !!project,
  });

  const { data: projectDocuments } = useQuery<ProjectDocument[]>({
    queryKey: projectScopedKey(projectId, "documents"),
    enabled: !!project,
  });

  // The "Pièces jointes" tab competes for attention with the Devis and
  // Factures tabs, but every uploaded devis/facture PDF gets duplicated
  // into project_documents (see devis-upload.service / invoice-upload.service)
  // so the tab is mostly noise. We split documents into:
  //   - "duplicated": docs whose PDF is already viewable elsewhere
  //     (devis + factures + situations). These are the noise.
  //   - "orphan": everything else (avenant, plan, photo, other, unknown,
  //     manual misc uploads). These are the docs that would be lost without
  //     this tab.
  // Tab badge counts orphans only, tab is hidden entirely when the project
  // has zero attachments at all.
  const DUPLICATE_DOC_TYPES = new Set(["quotation", "invoice", "situation"]);
  const orphanDocs = (projectDocuments ?? []).filter(
    (d) => !DUPLICATE_DOC_TYPES.has(d.documentType ?? "other"),
  );
  const orphanDocCount = orphanDocs.length;
  const hasAnyDocs = (projectDocuments?.length ?? 0) > 0;
  const [docFilter, setDocFilter] = useState<"orphans" | "all">("orphans");
  const visibleDocs = docFilter === "orphans" ? orphanDocs : (projectDocuments ?? []);
  // Plans are project reference material rather than supplier source PDFs.
  // Keep the first attached plan available to Planning Envelope as an independent
  // review aid; it deliberately remains available on archived projects.
  const floorPlanDocument = (projectDocuments ?? []).find(
    (document) => document.documentType?.toLowerCase() === "plan",
  );
  const floorPlan = floorPlanDocument
    ? {
        fileName: floorPlanDocument.fileName,
        previewUrl: floorPlanDocument.sourceEmailDocumentId
          ? `/api/email-documents/${floorPlanDocument.sourceEmailDocumentId}/preview`
          : `/api/documents/${floorPlanDocument.id}/preview`,
        downloadUrl: floorPlanDocument.sourceEmailDocumentId
          ? `/api/email-documents/${floorPlanDocument.sourceEmailDocumentId}/download`
          : `/api/documents/${floorPlanDocument.id}/download`,
      }
    : null;

  const { data: projectComms } = useQuery<ProjectCommunication[]>({
    queryKey: projectScopedKey(projectId, "communications"),
    enabled: !!project,
  });

  const { data: reminders } = useQuery<PaymentReminder[]>({
    queryKey: projectScopedKey(projectId, "reminders"),
    enabled: !!project,
  });

  const certForm = useForm<z.input<typeof certFormSchema>, unknown, CertFormValues>({
    resolver: zodResolver(certFormSchema),
    defaultValues: {
      projectId: 0, contractorId: 0, dateIssued: null,
      totalWorksAmount: "0.00", totalWorksAmountBasis: "ht",
      pvMvAdjustment: "0.00",
      retenueOverride: undefined, status: "draft", notes: null,
      manualExceptionReason: "",
    },
  });

  const certTotalWorksAmount = certForm.watch("totalWorksAmount");
  const certTotalWorksAmountBasis = certForm.watch("totalWorksAmountBasis");
  const certContractorId = certForm.watch("contractorId");
  const certPvMvAdjustment = certForm.watch("pvMvAdjustment");
  const certRetenueOverride = certForm.watch("retenueOverride");
  const certPreviewQuery = useQuery<ManualCertificatPreview>({
    queryKey: manualCertificatPreviewKey(
      projectId ?? "",
      lockedCertContext?.devisId,
      certContractorId,
      certTotalWorksAmount,
      certTotalWorksAmountBasis,
      certPvMvAdjustment,
      "period",
      certRetenueOverride,
    ),
    queryFn: async () => {
      const response = await apiRequest(
        "POST",
        `/api/projects/${projectId}/certificats/manual-preview`,
        {
          contractorId: lockedCertContext!.contractorId,
          contextDevisId: lockedCertContext!.devisId,
          totalWorksAmount: certTotalWorksAmount,
          totalWorksAmountBasis: certTotalWorksAmountBasis,
          totalWorksEntry: "period",
          pvMvAdjustment: certPvMvAdjustment,
          retenueOverride: certRetenueOverride || undefined,
        },
      );
      return response.json();
    },
    enabled:
      certDialogOpen &&
      lockedCertContext != null &&
      certContractorId > 0 &&
      certTotalWorksAmount !== "" &&
      Number.isFinite(Number(certTotalWorksAmount)),
    retry: false,
    ...manualCertificatPreviewQueryOptions,
  });

  const feeForm = useForm<FeeFormValues>({
    resolver: zodResolver(feeFormSchema),
    defaultValues: {
      projectId: 0, feeType: "works_percentage", baseAmountHt: "0.00",
      feeRate: null, feeAmountHt: "0.00",
      invoicedAmount: "0.00", remainingAmount: "0.00", pennylaneRef: null, status: "pending",
    },
  });

  const entryForm = useForm<EntryFormValues>({
    resolver: zodResolver(entryFormSchema),
    defaultValues: {
      feeId: 0, invoiceId: null, devisId: null, baseHt: "0.00",
      feeRate: "0.00", feeAmount: "0.00", pennylaneInvoiceRef: null,
      dateInvoiced: null, status: "pending",
    },
  });

  const lotFormSchema = insertLotSchema.extend({
    lotNumber: z.string().min(1, "Required"),
    descriptionFr: z.string().min(1, "Description is required"),
  });
  const lotForm = useForm<z.infer<typeof lotFormSchema>>({
    resolver: zodResolver(lotFormSchema),
    defaultValues: { projectId: parseInt(projectId!), lotNumber: "", descriptionFr: "", descriptionUk: null },
  });

  // Task #464 — GPA (garantie de parfait achèvement) ends one year after
  // réception des travaux; derived, never stored.
  // Date-only arithmetic in UTC: constructing local midnight and calling
  // toISOString() shifts a positive-offset timezone (Europe/Paris) to the
  // PREVIOUS UTC day, making the GPA end display/trigger a day early.
  const gpaEndDate = (receptionDate: string): string | null => {
    const d = new Date(`${receptionDate}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return null;
    d.setUTCFullYear(d.getUTCFullYear() + 1);
    return d.toISOString().split("T")[0];
  };

  const localTodayIso = (): string => {
    const now = new Date();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    return `${now.getFullYear()}-${mm}-${dd}`;
  };

  // Release due: GPA expired, no caution bancaire, money is actually
  // WITHHELD (latest non-superseded certificat carries a positive cumulative
  // retenue), and no non-superseded certificat has released it yet.
  const isRetenueReleaseDue = (m: Marche): boolean => {
    if (!m.receptionDate || m.hasBankGuarantee) return false;
    const end = gpaEndDate(m.receptionDate);
    if (!end || end > localTodayIso()) return false;
    const certs = (certificatsList ?? []).filter(
      (c) => c.contractorId === m.contractorId && c.status !== "superseded",
    );
    if (certs.some((c) => c.retenueReleased)) return false;
    const latest = certs
      .slice()
      .sort((a, b) => {
        const da = a.dateIssued ?? "";
        const db = b.dateIssued ?? "";
        if (da !== db) return da < db ? -1 : 1;
        return a.id - b.id;
      })
      .at(-1);
    // Nothing withheld (no certificat yet, or 0% retenue) ⇒ nothing to release.
    return latest != null && parseFloat(latest.retenueGarantie ?? "0") > 0;
  };

  const marcheFormSchema = insertMarcheSchema.extend({
    totalHt: z.string().min(1, "Required"),
    totalTtc: z.string().min(1, "Required"),
  });
  const marcheForm = useForm<z.input<typeof marcheFormSchema>, unknown, z.output<typeof marcheFormSchema>>({
    resolver: zodResolver(marcheFormSchema),
    defaultValues: {
      projectId: parseInt(projectId!), contractorId: 0, marcheNumber: null,
      priceType: "forfaitaire", totalHt: "0.00", totalTtc: "0.00",
      retenueGarantiePercent: "5.00", paymentSchedule: null, signedDate: null, status: "draft",
      hasBankGuarantee: false, isProrataManager: false,
      acompteRecoupmentRule: "asap", acompteRecoupmentPercent: null, acompteRecoupmentThresholdPercent: null,
      tvaRatePercent: null, tvaAutoliquidation: false,
      receptionDate: null,
    },
  });

  const createLotMutation = useMutation({
    mutationFn: async (data: z.infer<typeof lotFormSchema>) => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/lots`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "lots") });
      setLotDialogOpen(false);
      lotForm.reset();
      toast({ title: "Lot created successfully" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const updateLotMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: z.infer<typeof lotFormSchema> }) => {
      const res = await apiRequest("PATCH", `/api/lots/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "lots") });
      setEditingLot(null);
      setLotDialogOpen(false);
      lotForm.reset();
      toast({ title: "Lot updated" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const createMarcheMutation = useMutation({
    mutationFn: async (data: z.infer<typeof marcheFormSchema>) => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/marches`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "marches") });
      queryClient.invalidateQueries({
        queryKey: projectScopedKey(
          projectId,
          "certificats",
          "manual-preview",
        ),
      });
      setMarcheDialogOpen(false);
      marcheForm.reset();
      toast({ title: "Marché created successfully" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const createCertMutation = useMutation({
    mutationFn: async (data: CertFormValues) => {
      if (!lockedCertContext) {
        throw new Error("Choose a signed quotation before entering a certificate by hand.");
      }
      const payload = {
        ...data,
        contractorId: lockedCertContext.contractorId,
        contextDevisId: lockedCertContext.devisId,
        totalWorksEntry: "period" as const,
      };
      const res = await apiRequest("POST", `/api/projects/${projectId}/certificats`, payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "certificats") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "invoices") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "certificat-invoice-links") });
      setCertDialogOpen(false);
      setLockedCertContext(null);
      certForm.reset();
      toast({ title: "Certificat created successfully" });
    },
    onError: (error: Error) => {
      toast(getManualCertificatCreationErrorToast(error));
    },
  });

  const onCreateCertSubmit = (data: CertFormValues) => {
    if (
      certPreviewQuery.isFetching ||
      certPreviewQuery.error ||
      !certPreviewQuery.data
    ) {
      return;
    }
    createCertMutation.mutate(data);
  };

  const updateCertStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: number; status: string }) => {
      const res = await apiRequest("PATCH", `/api/certificats/${id}`, { status });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "certificats") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      toast({ title: "Status updated" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const createFeeMutation = useMutation({
    mutationFn: async (data: FeeFormValues) => {
      const res = await apiRequest("POST", "/api/fees", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "fees") });
      setFeeDialogOpen(false);
      feeForm.reset();
      toast({ title: "Fee created successfully" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const createEntryMutation = useMutation({
    mutationFn: async (data: EntryFormValues) => {
      const res = await apiRequest("POST", `/api/fees/${data.feeId}/entries`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "fee-entries") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "fees") });
      setEntryDialogOpen(false);
      entryForm.reset();
      toast({ title: "Entry created" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const updateEntryMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: Partial<EntryFormValues> }) => {
      const res = await apiRequest("PATCH", `/api/fee-entries/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "fee-entries") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "fees") });
      setEntryDialogOpen(false);
      setEditingEntryId(null);
      entryForm.reset();
      toast({ title: "Entry updated" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const markInvoicedMutation = useMutation({
    mutationFn: async ({ entryId, pennylaneInvoiceRef }: { entryId: number; pennylaneInvoiceRef?: string }) => {
      const res = await apiRequest("POST", `/api/fee-entries/${entryId}/mark-invoiced`, {
        pennylaneInvoiceRef: pennylaneInvoiceRef || undefined,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "fee-entries") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "fees") });
      setMarkInvoicedEntryId(null);
      setMarkInvoicedRef("");
      toast({ title: "Commission marked as invoiced" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const uploadDocMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`/api/projects/${projectId}/documents/upload`, { method: "POST", body: formData });
      if (!res.ok) throw new Error("Upload failed");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "documents") });
      toast({ title: "Document uploaded" });
    },
    onError: (error: Error) => {
      toast({ title: "Upload failed", description: error.message, variant: "destructive" });
    },
  });

  const sendCertMutation = useInvoiceAwareCertificatSend<unknown, number>({
    target: (certId) => ({ projectId: projectId!, certId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "communications") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "certificats") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      queryClient.invalidateQueries({ queryKey: ["/api/certificats/unsent"] });
      toast({ title: "Certificat sent" });
    },
    onError: (error: Error) => {
      // Task #566 — PV de réception gate on the solde certificat.
      if (error instanceof ApiError && error.status === 422 && error.code === "PV_RECEPTION_REQUIRED") {
        toast({
          title: "PV de r\u00E9ception requis",
          description: error.message,
          variant: "destructive",
          duration: 12000,
        });
        return;
      }
      // Task #225 — same banking-gate translation as previewCertPdf.
      if (error instanceof ApiError && error.status === 422 && error.code === "BANKING_DETAILS_MISSING") {
        const data = error.data as { contractorName?: string } | undefined;
        toast({
          title: "Coordonn\u00E9es bancaires manquantes",
          description: `${error.message}${data?.contractorName ? ` (${data.contractorName})` : ""}`,
          variant: "destructive",
          duration: 12000,
        });
        return;
      }
      if (error instanceof ApiError && error.status === 422 && error.code === "BANKING_MISMATCH") {
        const data = error.data as { contractorName?: string; mismatches?: Array<{ docKind: string; docCode: string }> } | undefined;
        const docsList = (data?.mismatches ?? []).map(m => `${m.docKind === "devis" ? "Devis" : "Facture"} ${m.docCode}`).join(", ");
        toast({
          title: "Coordonn\u00E9es bancaires divergentes",
          description: `${error.message}${data?.contractorName ? ` (${data.contractorName})` : ""}${docsList ? ` — ${docsList}` : ""}`,
          variant: "destructive",
          duration: 15000,
        });
        return;
      }
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const sendCommMutation = useMutation({
    mutationFn: async (commId: number) => {
      const res = await apiRequest("POST", `/api/communications/${commId}/send`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "communications") });
      toast({ title: "Communication sent" });
    },
    onError: (error: Error) => {
      toast({ title: "Send failed", description: error.message, variant: "destructive" });
    },
  });

  const cancelReminderMutation = useMutation({
    mutationFn: async (reminderId: number) => {
      const res = await apiRequest("POST", `/api/reminders/${reminderId}/cancel`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "reminders") });
      toast({ title: "Reminder cancelled" });
    },
  });

  const unarchiveProjectMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/unarchive`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId) });
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      toast({ title: "Project restored", description: "Project is back in the active list." });
    },
    onError: (error: Error) => {
      toast({ title: "Restore failed", description: error.message, variant: "destructive" });
    },
  });

  const refreshProjectMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/refresh`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId) });
      queryClient.invalidateQueries({ queryKey: ["/api/contractors"] });
      toast({ title: "Project refreshed from ArchiDoc" });
    },
    onError: (error: Error) => {
      toast({ title: "Refresh failed", description: error.message, variant: "destructive" });
    },
  });

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await window.fetch(`/api/projects/${projectId}/export`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Export failed" }));
        throw new Error(err.message);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${project?.code ?? "Project"}_Export.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err: unknown) {
      toast({
        title: "Export failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setExporting(false);
    }
  };

  const handleFileUpload = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx";
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) uploadDocMutation.mutate(file);
    };
    input.click();
  };

  const getContractorName = (id: number) => contractors?.find((c) => c.id === id)?.name ?? `#${id}`;

  const recalcFee = () => {
    const base = parseFloat(feeForm.watch("baseAmountHt") || "0");
    const rate = parseFloat(feeForm.watch("feeRate") || "0");
    const feeType = feeForm.watch("feeType");
    let feeHt = feeType === "works_percentage" ? base * (rate / 100) : parseFloat(feeForm.watch("feeAmountHt") || "0");
    feeForm.setValue("feeAmountHt", feeHt.toFixed(2));
    feeForm.setValue("remainingAmount", (feeHt - parseFloat(feeForm.watch("invoicedAmount") || "0")).toFixed(2));
  };

  const recalcEntry = () => {
    const base = parseFloat(entryForm.watch("baseHt") || "0");
    const rate = parseFloat(entryForm.watch("feeRate") || "0");
    entryForm.setValue("feeAmount", (base * rate / 100).toFixed(2));
  };

  const previewCertPdf = async (certId: number) => {
    setPreviewingCertId(certId);
    const tab = openPendingTab();
    try {
      const res = await fetch(`/api/certificats/${certId}/preview`, { method: "POST" });
      if (!res.ok) {
        if (tab && !tab.closed) tab.close();
        const body = await res.json().catch(() => ({ message: "Preview failed" }));
        // Task #225 — banking-gate blocker. The server returns 422 with
        // code BANKING_DETAILS_MISSING and the French user message.
        if (res.status === 422 && body?.code === "BANKING_DETAILS_MISSING") {
          toast({
            title: "Coordonn\u00E9es bancaires manquantes",
            description: `${body.message}${body.contractorName ? ` (${body.contractorName})` : ""}`,
            variant: "destructive",
            duration: 12000,
          });
          return;
        }
        if (res.status === 422 && body?.code === "BANKING_MISMATCH") {
          const docsList = (body.mismatches ?? []).map((m: { docKind: string; docCode: string }) => `${m.docKind === "devis" ? "Devis" : "Facture"} ${m.docCode}`).join(", ");
          toast({
            title: "Coordonn\u00E9es bancaires divergentes",
            description: `${body.message}${body.contractorName ? ` (${body.contractorName})` : ""}${docsList ? ` — ${docsList}` : ""}`,
            variant: "destructive",
            duration: 15000,
          });
          return;
        }
        throw new Error(body.message);
      }
      showPdfInTab(await res.blob(), `certificat-${certId}-preview.pdf`, tab);
    } catch (err: unknown) {
      if (tab && !tab.closed) tab.close();
      toast({ title: "Preview failed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
    } finally {
      setPreviewingCertId(null);
    }
  };

  // Task #874 — manual entry is only reachable from the router's exception
  // action, always locked to a quotation, never prefilled with invoice sums.
  const openManualExceptionCert = (
    context: { contractorId: number; devisId: number },
    reason: string,
  ) => {
    certForm.reset({
      projectId: parseInt(projectId!), contractorId: context.contractorId,
      dateIssued: format(new Date(), "yyyy-MM-dd"),
      totalWorksAmount: "",
      totalWorksAmountBasis: "ht",
      pvMvAdjustment: "0.00",
      retenueOverride: undefined, status: "draft", notes: null,
      manualExceptionReason: reason,
    });
    setLockedCertContext(context);
    setCertDialogOpen(true);
  };

  const routeProjectCertCreation = (devisId: number) => {
    void (async () => {
      setRoutingCertDevisId(devisId);
      try {
        const [devisResult, invoiceResult, linkResult, contractorResult, certResult] = await Promise.all([
          devisQuery.refetch(),
          projectInvoicesQuery.refetch(),
          certificatInvoiceLinksQuery.refetch(),
          contractorsQuery.refetch(),
          certificatsQuery.refetch(),
        ]);
        const failed = [devisResult, invoiceResult, linkResult, contractorResult, certResult].find(
          (result) => result.isError,
        );
        if (failed?.error) throw failed.error;

        const devis = devisResult.data?.find((candidate) => candidate.id === devisId);
        if (!devis || devis.status === "void" || devis.signOffStage !== "client_signed_off") {
          toast({
            title: "Devis signé requis",
            description: "Ce devis n’est plus disponible pour créer un certificat.",
            variant: "destructive",
          });
          return;
        }
        const contractor = contractorResult.data?.find(
          (candidate) => candidate.id === devis.contractorId,
        );
        if (!contractor) {
          toast({
            title: "Entreprise introuvable",
            description: "Actualisez le projet puis réessayez.",
            variant: "destructive",
          });
          return;
        }

        const options = resolveCertificateCreationOptions({
          devis,
          contractor,
          invoices: invoiceResult.data ?? [],
          linkedInvoiceIds: new Set((linkResult.data ?? []).map((link) => link.invoiceId)),
          certificats: certResult.data ?? [],
        });

        setCertContextDialogOpen(false);
        if (options.goStraightToInvoices) {
          setSourceCertContext({ devis, contractor, invoices: options.eligibleInvoices });
          return;
        }
        setCertRouterContext({ devis, contractor, options });
      } catch (error) {
        toast({
          title: "Impossible de préparer le certificat",
          description:
            error instanceof Error ? error.message : "Actualisez le projet puis réessayez.",
          variant: "destructive",
        });
      } finally {
        setRoutingCertDevisId(null);
      }
    })();
  };

  const openCreateFee = () => {
    feeForm.reset({
      projectId: parseInt(projectId!), feeType: "works_percentage",
      baseAmountHt: "0.00", feeRate: null, feeAmountHt: "0.00",
      invoicedAmount: "0.00", remainingAmount: "0.00",
      pennylaneRef: null, status: "pending",
    });
    setFeeDialogOpen(true);
  };

  const openCreateEntry = (feeId: number) => {
    const fee = feesList?.find((f) => f.id === feeId);
    setEditingEntryId(null);
    entryForm.reset({
      feeId, invoiceId: null, devisId: null, baseHt: "0.00",
      feeRate: fee?.feeRate ?? "0.00", feeAmount: "0.00",
      pennylaneInvoiceRef: null, dateInvoiced: null, status: "pending",
    });
    setEntryDialogOpen(true);
  };

  const openEditEntry = (entry: FeeEntry) => {
    setEditingEntryId(entry.id);
    entryForm.reset({
      feeId: entry.feeId, invoiceId: entry.invoiceId, devisId: entry.devisId,
      baseHt: entry.baseHt, feeRate: entry.feeRate, feeAmount: entry.feeAmount,
      pennylaneInvoiceRef: entry.pennylaneInvoiceRef, dateInvoiced: entry.dateInvoiced,
      status: entry.status,
    });
    setEntryDialogOpen(true);
  };

  const isArchived = !!project?.archivedAt;

  const getNextCertStatus = (s: string) => ({ draft: "ready", sent: "paid" }[s] ?? null);
  const getNextCertLabel = (s: string) => ({ draft: "Mark Ready", sent: "Mark Paid" }[s] ?? null);

  if (isLoading) {
    return (
      <AppLayout>
        <div className="space-y-6">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-32 w-full rounded-[2rem]" />
        </div>
      </AppLayout>
    );
  }

  if (!project) {
    return (
      <AppLayout>
        <div className="space-y-6">
          <p className="text-muted-foreground">Project not found.</p>
          <Link href="/projets">
            <Button variant="outline" data-testid="button-back-projects">
              <ArrowLeft size={14} />
              <span className="text-[9px] font-bold uppercase tracking-widest">Back to Projects</span>
            </Button>
          </Link>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      {sendCertMutation.confirmationDialog}
      <div className="space-y-8">
        <div className="flex items-center gap-3 flex-wrap">
          <Link href="/projets">
            <Button variant="ghost" size="icon" data-testid="button-back">
              <ArrowLeft size={16} />
            </Button>
          </Link>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-[22px] font-light uppercase tracking-tight text-foreground" data-testid="text-project-name">
                <Link
                  href={`/projets/${projectId}`}
                  title="View project financial summary"
                  className="rounded-sm hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4"
                  data-testid="link-project-summary"
                  onClick={(event) => {
                    // Tab changes are local state: navigating to the same URL
                    // alone would not reset a manually selected tab.
                    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
                      setActiveTab("resume");
                    }
                  }}
                >
                  {project.name}
                </Link>
              </h1>
              <StatusBadge status={isArchived ? "archived" : project.status} />
              {accountingStatus && accountingStatus.status === "needs_review" && (
                <button
                  type="button"
                  onClick={() => setActiveTab("review")}
                  className="cursor-pointer"
                  data-testid="button-header-accounting-status"
                >
                  <AccountingStatusBadge
                    status={accountingStatus.status}
                    eurosAtRisk={accountingStatus.eurosAtRisk}
                    needsReviewCount={accountingStatus.needsReviewCount}
                  />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <TechnicalLabel data-testid="text-project-code">{project.code}</TechnicalLabel>
              <span className="text-[11px] text-muted-foreground">—</span>
              <div className="flex items-center gap-1">
                <User size={10} className="text-muted-foreground" />
                <span className="text-[11px] text-muted-foreground">{project.clientName}</span>
              </div>
              {project.clientAddress && (
                <>
                  <span className="text-[11px] text-muted-foreground">—</span>
                  <div className="flex items-center gap-1">
                    <MapPin size={10} className="text-muted-foreground" />
                    <span className="text-[11px] text-muted-foreground">{project.clientAddress}</span>
                  </div>
                </>
              )}
              {(project as any).siteAddress && (project as any).siteAddress !== project.clientAddress && (
                <>
                  <span className="text-[11px] text-muted-foreground">—</span>
                  <div className="flex items-center gap-1">
                    <MapPin size={10} className="text-emerald-600" />
                    <span className="text-[11px] text-emerald-600">Site: {(project as any).siteAddress}</span>
                  </div>
                </>
              )}
            </div>
            {(project as any).lastSyncedAt && (
              <div className="flex items-center gap-2 mt-1">
                <span className="text-[9px] text-muted-foreground">
                  Last synced: {new Date((project as any).lastSyncedAt).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-5 px-2"
                  onClick={() => refreshProjectMutation.mutate()}
                  disabled={refreshProjectMutation.isPending || isArchived}
                  data-testid="button-refresh-project"
                >
                  <RefreshCw size={10} className={refreshProjectMutation.isPending ? "animate-spin" : ""} />
                  <span className="text-[8px] font-bold uppercase tracking-widest">Refresh</span>
                </Button>
              </div>
            )}
          </div>
        </div>

        {isArchived && (
          <LuxuryCard
            className="border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30"
            data-testid="banner-archived"
          >
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center flex-shrink-0">
                  <Archive size={16} className="text-amber-700 dark:text-amber-300" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-amber-900 dark:text-amber-100" data-testid="text-archived-title">
                    This project is archived
                  </p>
                  <p className="text-[11px] text-amber-800/80 dark:text-amber-200/80 mt-0.5">
                    Hidden from the active list. Financial records remain on file. New uploads, devis edits and other write actions are disabled — restore the project to make changes.
                    {project.archivedAt && (
                      <>
                        {" "}<span className="font-semibold">Archived on {new Date(project.archivedAt).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" })}.</span>
                      </>
                    )}
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="border-amber-400 text-amber-900 hover:bg-amber-100 dark:text-amber-100 dark:hover:bg-amber-900/40"
                onClick={() => unarchiveProjectMutation.mutate()}
                disabled={unarchiveProjectMutation.isPending}
                data-testid="button-restore-project"
              >
                <ArchiveRestore size={12} />
                <span className="text-[9px] font-bold uppercase tracking-widest">
                  {unarchiveProjectMutation.isPending ? "Restoring..." : "Restore Project"}
                </span>
              </Button>
            </div>
          </LuxuryCard>
        )}

        <ClientCard
          project={project}
          onRefresh={() => refreshProjectMutation.mutate()}
          refreshing={refreshProjectMutation.isPending}
          disabled={isArchived}
        />

        <div className="flex items-center justify-end gap-2 mb-1 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExport}
            disabled={exporting}
            data-testid="button-export-project"
          >
            {exporting ? <Loader2 size={12} className="animate-spin" /> : <FolderDown size={12} />}
            {exporting ? "Exporting..." : "Export Project Folder"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-[10px] px-3 gap-1.5"
            onClick={() => setSettingsOpen(true)}
            data-testid="button-project-settings"
          >
            <Settings size={12} />
            Honoraires: {project.feeType === "percentage" ? `${project.feePercentage ?? 0}%` : "Fixed"} · Marché: {project.hasMarche ? "Yes" : "No"}
          </Button>
        </div>

        <ProjectContactEditor project={project} isArchived={isArchived} />
        <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="text-[16px] font-black uppercase tracking-tight">Project Settings</DialogTitle>
              <DialogDescription className="text-[11px] text-muted-foreground">
                Commission and contract settings for this project
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 pt-2">
              <div>
                <TechnicalLabel>Honoraires Type</TechnicalLabel>
                <p className="text-[13px] font-semibold text-foreground mt-1" data-testid="text-fee-type">
                  {project.feeType === "percentage" ? "Percentage" : "Fixed"}
                </p>
              </div>
              <div>
                <TechnicalLabel>Honoraires %</TechnicalLabel>
                {isArchived ? (
                  <p className="text-[13px] font-semibold text-muted-foreground mt-1" data-testid="text-fee-pct-readonly">
                    {project.feePercentage ?? "0"}%
                  </p>
                ) : (
                  <CommissionInput projectId={parseInt(projectId!)} initialValue={project.feePercentage ?? "0"} />
                )}
              </div>
              <div>
                <TechnicalLabel>Compte Prorata %</TechnicalLabel>
                {isArchived ? (
                  <p className="text-[13px] font-semibold text-muted-foreground mt-1" data-testid="text-prorata-pct-readonly">
                    {project.prorataPercentage ?? "0"}%
                  </p>
                ) : (
                  <ProrataInput projectId={parseInt(projectId!)} initialValue={project.prorataPercentage ?? "0"} />
                )}
              </div>
              <div>
                <TechnicalLabel>Marché</TechnicalLabel>
                <p className="text-[13px] font-semibold text-foreground mt-1" data-testid="text-has-marche">
                  {project.hasMarche ? "Yes" : "No"}
                </p>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        <OutstandingFeesBanner
          scope="project"
          projectId={parseInt(projectId!)}
          href={`/projets/${projectId}?tab=honoraires&filter=outstanding`}
          dismissKey={`project-${projectId}`}
          onView={() => setActiveTab("honoraires")}
        />

        <Tabs value={activeTab} onValueChange={setActiveTab} data-testid="tabs-project-detail">
          <TabsList className="h-auto min-h-10 w-full flex-nowrap overflow-x-auto justify-start gap-1 md:flex-wrap [&>button]:shrink-0">
            <TabsTrigger value="resume" data-testid="tab-resume">
              <BarChart3 size={12} className="mr-1" />
              Financial Summary
            </TabsTrigger>
            <TabsTrigger value="intake" data-testid="tab-intake">
              <Inbox size={12} className="mr-1" />
              Intake
            </TabsTrigger>
            <TabsTrigger value="planning-envelope" data-testid="tab-planning-envelope">
              <FileCheck size={12} className="mr-1" />
              Planning Envelope
            </TabsTrigger>
            <TabsTrigger value="devis" data-testid="tab-devis">
              <FileText size={12} className="mr-1" />
              Devis
            </TabsTrigger>
            <TabsTrigger value="factures" data-testid="tab-factures">
              <Receipt size={12} className="mr-1" />
              Factures
            </TabsTrigger>
            <TabsTrigger value="review" data-testid="tab-review">
              <AlertTriangle size={12} className="mr-1" />
              Review{accountingStatus && accountingStatus.needsReviewCount > 0 ? ` (${accountingStatus.needsReviewCount})` : ""}
            </TabsTrigger>
            <TabsTrigger value="lots" data-testid="tab-lots">
              <Layers size={12} className="mr-1" />
              Lots
            </TabsTrigger>
            {project.hasMarche && (
              <TabsTrigger value="marche" data-testid="tab-marche">
                <ScrollText size={12} className="mr-1" />
                Marché
              </TabsTrigger>
            )}
            <TabsTrigger value="certificats" data-testid="tab-certificats">
              <Award size={12} className="mr-1" />
              Certificats
            </TabsTrigger>
            <TabsTrigger value="honoraires" data-testid="tab-honoraires">
              <Coins size={12} className="mr-1" />
              Honoraires
            </TabsTrigger>
            {hasAnyDocs && (
              <TabsTrigger value="documents" data-testid="tab-documents">
                <FileText size={12} className="mr-1" />
                Pièces jointes{orphanDocCount > 0 ? ` (${orphanDocCount})` : ""}
              </TabsTrigger>
            )}
            <TabsTrigger value="communications" data-testid="tab-communications">
              <MessageSquare size={12} className="mr-1" />
              Communications {projectComms && projectComms.length > 0 ? `(${projectComms.length})` : ""}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="resume">
            {financialSummary ? (
              <div className="space-y-6">
                <DesignContractCard projectId={project.id} />
                <GlobalProjectBudget key={project.id} projectId={project.id} summary={financialSummary} readOnly={isArchived} />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <LuxuryCard data-testid="card-total-contracted">
                    <TechnicalLabel>Total Contracted — Signed</TechnicalLabel>
                    <p className="text-[20px] font-light text-foreground mt-2" data-testid="text-total-contracted">
                       <Amount value={financialSummary.totalContractedTtc} denomination="TTC" />
                    </p>
                     <p className="text-[12px] text-muted-foreground"><Amount value={financialSummary.totalContractedHt} denomination="HT" /></p>
                  </LuxuryCard>
                  <LuxuryCard data-testid="card-total-certified">
                    <TechnicalLabel>Total Certified — Signed</TechnicalLabel>
                    <p className="text-[20px] font-light text-emerald-600 dark:text-emerald-400 mt-2" data-testid="text-total-certified">
                       <Amount value={financialSummary.totalCertifiedTtc} denomination="TTC" />
                    </p>
                     <p className="text-[12px] text-muted-foreground"><Amount value={financialSummary.totalCertifiedHt} denomination="HT" /></p>
                    {/* Task #465 — payments actually received from the client
                        against the certified totals (structured ledger). */}
                    <p className="text-[12px] text-muted-foreground mt-1" data-testid="text-total-client-paid">
                       Encaissé client : <span className="font-semibold text-foreground"><Amount value={totalClientPaid} denomination="TTC" /></span>
                    </p>
                  </LuxuryCard>
                  <LuxuryCard data-testid="card-total-reste">
                    <TechnicalLabel>Reste à Réaliser — Signed</TechnicalLabel>
                    <p className="text-[20px] font-light text-amber-600 dark:text-amber-400 mt-2" data-testid="text-total-reste">
                       <Amount value={financialSummary.totalResteARealiserTtc} denomination="TTC" />
                    </p>
                     <p className="text-[12px] text-muted-foreground"><Amount value={financialSummary.totalResteARealiser} denomination="HT" /></p>
                  </LuxuryCard>
                </div>

                <CommitmentEvidenceSummary summary={financialSummary} />
                {financialSummary.devis.length > 0 ? (
                  <LuxuryCard data-testid="card-devis-breakdown">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-[14px] font-black uppercase tracking-tight text-foreground">
                        Breakdown by Devis
                      </h3>
                      {financialSummary.devis.filter(ds => ds.status === "void").length > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-[10px] px-3 gap-1.5"
                          onClick={() => setShowVoidSummary(!showVoidSummary)}
                          data-testid="button-toggle-void-summary"
                        >
                          {showVoidSummary ? <EyeOff size={12} /> : <Eye size={12} />}
                          {showVoidSummary ? "Hide" : "Show"} Void [{financialSummary.devis.filter(ds => ds.status === "void").length}]
                        </Button>
                      )}
                    </div>
                    <div className="space-y-4">
                      {financialSummary.devis.filter(ds => showVoidSummary || ds.status !== "void").map((ds) => {
                        const progress = ds.adjustedHt > 0
                          ? Math.min((ds.certifiedHt / ds.adjustedHt) * 100, 100)
                          : 0;
                        return (
                          <div
                            key={ds.devisId}
                            className="p-4 rounded-xl border border-[rgba(0,0,0,0.05)] dark:border-[rgba(255,255,255,0.06)] space-y-3"
                            data-testid={`card-devis-summary-${ds.devisId}`}
                          >
                            <div className="flex items-start justify-between gap-2 flex-wrap">
                              <div>
                                <TechnicalLabel>{ds.devisCode}</TechnicalLabel>
                                <p className="text-[12px] text-foreground mt-0.5">{ds.descriptionFr}</p>
                                <p className="text-[10px] text-muted-foreground mt-1" data-testid={`text-commitment-status-${ds.devisId}`}>{commitmentLabel(ds)}</p>
                              </div>
                              <StatusBadge status={ds.status} />
                            </div>
                            <div className="grid grid-cols-3 gap-4">
                              <div>
                                <TechnicalLabel>{isSignedCommitment(ds) ? "Contracted — Signed" : "Quotation value — Excluded"}</TechnicalLabel>
                                <p className="text-[12px] font-semibold text-foreground mt-0.5">
                                  <Amount value={ds.adjustedTtc} denomination="TTC" />
                                </p>
                                <p className="text-[10px] text-muted-foreground"><Amount value={ds.adjustedHt} denomination="HT" /></p>
                              </div>
                              <div>
                                <TechnicalLabel>{isSignedCommitment(ds) ? "Certified" : "Certified — Outside commitment"}</TechnicalLabel>
                                <p className="text-[12px] font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                                  <Amount value={ds.certifiedTtc} denomination="TTC" />
                                </p>
                                <p className="text-[10px] text-muted-foreground"><Amount value={ds.certifiedHt} denomination="HT" /></p>
                              </div>
                              <div>
                                <TechnicalLabel>{isSignedCommitment(ds) ? "Remaining" : "Quotation balance — Excluded"}</TechnicalLabel>
                                <p className="text-[12px] font-semibold text-amber-600 dark:text-amber-400 mt-0.5">
                                  <Amount value={ds.resteARealiserTtc} denomination="TTC" />
                                </p>
                                <p className="text-[10px] text-muted-foreground"><Amount value={ds.resteARealiser} denomination="HT" /></p>
                              </div>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800">
                              <div
                                className="h-full rounded-full bg-emerald-500 transition-all"
                                style={{ width: `${progress}%` }}
                              />
                            </div>
                            <div className="flex items-center gap-4 flex-wrap">
                              <span className="text-[10px] text-muted-foreground">
                                {ds.invoiceCount} invoice{ds.invoiceCount !== 1 ? "s" : ""}
                              </span>
                              <span className="text-[10px] text-muted-foreground">
                                {ds.avenantCount} avenant{ds.avenantCount !== 1 ? "s" : ""} 
                              </span>
                              {ds.pvTotal > 0 && (
                                <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                                  PV: +{<Amount value={ds.pvTotal} denomination="HT" />}
                                </span>
                              )}
                              {ds.mvTotal > 0 && (
                                <span className="text-[10px] text-red-600 dark:text-red-400">
                                  MV: -{<Amount value={ds.mvTotal} denomination="HT" />}
                                </span>
                              )}
                              {(ds.acompteCertifiedHt ?? 0) > 0 && (
                                <span className="text-[10px] text-emerald-600 dark:text-emerald-400" data-testid={`text-acompte-certified-${ds.devisId}`}>
                                  incl. acompte {<Amount value={ds.acompteCertifiedHt ?? 0} denomination="HT" />}
                                </span>
                              )}
                              {(ds.acompteAppliedTtc ?? 0) > 0 && (
                                <span className="text-[10px] text-blue-600 dark:text-blue-400" data-testid={`text-acompte-applied-${ds.devisId}`}>
                                  Opening deposit applied: <Amount value={ds.acompteAppliedTtc ?? 0} denomination="TTC" />
                                </span>
                              )}
                              {ds.currentInvoiceBalanceTtc != null && (
                                <span className="text-[10px] text-muted-foreground" data-testid={`text-current-invoice-balance-${ds.devisId}`}>
                                  Current invoice balance: <Amount value={ds.currentInvoiceBalanceTtc} denomination="TTC" />
                                </span>
                              )}
                              {ds.acomptePaymentConflict && (
                                <span className="text-[10px] text-amber-700 dark:text-amber-300" data-testid={`text-acompte-payment-conflict-${ds.devisId}`}>
                                  Payment evidence dates or references conflict — review preserved records.
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </LuxuryCard>
                ) : (
                  <LuxuryCard data-testid="card-no-devis-summary">
                    <p className="text-[12px] text-muted-foreground text-center py-8">
                      No Devis for this project.
                    </p>
                  </LuxuryCard>
                )}
              </div>
            ) : (
              <LuxuryCard>
                <Skeleton className="h-20 w-full" />
              </LuxuryCard>
            )}
          </TabsContent>

          <TabsContent value="intake">
            <IntakeTab projectId={projectId!} isArchived={isArchived} />
          </TabsContent>

          <TabsContent value="planning-envelope">
            <PlanningEnvelopeTab
              key={projectId}
              projectId={projectId!}
              contractors={contractors ?? []}
              isArchived={isArchived}
              floorPlan={floorPlan}
            />
          </TabsContent>

          <PreservedTabsContent activeTab={activeTab} value="devis">
            <DevisTab
              projectId={projectId!}
              contractors={contractors ?? []}
              lots={lotsList ?? []}
              isArchived={isArchived}
              initialExpandedDevisId={deepLinkDevisId}
              initialFocusedCheckId={deepLinkCheckId}
              onGoToIntake={() => setActiveTab("intake")}
              onCreateCertificat={(context) => {
                setActiveTab("certificats");
                routeProjectCertCreation(context.devisId);
              }}
            />
          </PreservedTabsContent>

          <TabsContent value="factures">
            <FacturesTab
              projectId={projectId!}
              contractors={contractors ?? []}
              isArchived={isArchived}
              initialExpandedInvoiceId={deepLinkInvoiceId}
              onGoToIntake={() => setActiveTab("intake")}
            />
          </TabsContent>

          <TabsContent value="review">
            <NeedsReviewTab projectId={projectId!} />
          </TabsContent>

          <TabsContent value="lots">
            <div className="space-y-4">
              <div className="flex items-center justify-end">
                <Button onClick={() => {
                  setEditingLot(null);
                  lotForm.reset({ projectId: parseInt(projectId!), lotNumber: "", descriptionFr: "", descriptionUk: null });
                  setLotDialogOpen(true);
                }} disabled={isArchived} data-testid="button-new-lot">
                  <Plus size={14} />
                  <span className="text-[9px] font-bold uppercase tracking-widest">New Lot</span>
                </Button>
              </div>
              <LuxuryCard data-testid="card-lots-tab">
                {lotsList && lotsList.length > 0 ? (
                  <div className="space-y-3">
                    <h3 className="text-[14px] font-black uppercase tracking-tight text-foreground mb-4">
                      Lots ({lotsList.length})
                    </h3>
                    {lotsList.map((lot) => (
                      <div
                        key={lot.id}
                        className="p-3 rounded-xl border border-[rgba(0,0,0,0.05)] dark:border-[rgba(255,255,255,0.06)] flex items-center gap-3 flex-wrap"
                        data-testid={`row-lot-${lot.id}`}
                      >
                        <TechnicalLabel>Lot {lot.lotNumber}</TechnicalLabel>
                        <span className="text-[12px] text-foreground" data-testid={`text-lot-fr-${lot.id}`}>{lot.descriptionFr}</span>
                        {lot.descriptionUk ? (
                          <span className="text-[11px] text-muted-foreground italic" data-testid={`text-lot-uk-${lot.id}`}>({lot.descriptionUk})</span>
                        ) : (
                          <span className="text-[11px] text-amber-600 dark:text-amber-400 italic" data-testid={`text-lot-uk-missing-${lot.id}`}>(no English description)</span>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="ml-auto h-7 px-2 gap-1"
                          disabled={isArchived}
                          onClick={() => {
                            setEditingLot(lot);
                            lotForm.reset({
                              projectId: parseInt(projectId!),
                              lotNumber: lot.lotNumber,
                              descriptionFr: lot.descriptionFr,
                              descriptionUk: lot.descriptionUk,
                            });
                            setLotDialogOpen(true);
                          }}
                          data-testid={`button-edit-lot-${lot.id}`}
                        >
                          <Pencil size={11} />
                          <span className="text-[9px] font-bold uppercase tracking-widest">Edit</span>
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[12px] text-muted-foreground text-center py-8">
                    No Lots defined for this project.
                  </p>
                )}
              </LuxuryCard>
              <Dialog open={lotDialogOpen} onOpenChange={(open) => { setLotDialogOpen(open); if (!open) setEditingLot(null); }}>
                <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle className="text-[16px] font-black uppercase tracking-tight">
                      {editingLot ? `Edit Lot ${editingLot.lotNumber}` : "New Lot"}
                    </DialogTitle>
                    {editingLot && (
                      <DialogDescription className="text-[11px]">
                        Override the descriptions for this project's lot. Other projects are not affected.
                      </DialogDescription>
                    )}
                  </DialogHeader>
                  <Form {...lotForm}>
                    <form onSubmit={lotForm.handleSubmit((d) => editingLot ? updateLotMutation.mutate({ id: editingLot.id, data: d }) : createLotMutation.mutate(d))} className="space-y-4">
                      <FormField control={lotForm.control} name="lotNumber" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Lot Number</TechnicalLabel></FormLabel>
                          <FormControl><Input {...field} type="number" onChange={(e) => field.onChange(parseInt(e.target.value))} data-testid="input-lot-number" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={lotForm.control} name="descriptionFr" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Description (FR)</TechnicalLabel></FormLabel>
                          <FormControl><Input {...field} placeholder="ex: Gros Oeuvre" data-testid="input-lot-desc-fr" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={lotForm.control} name="descriptionUk" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Description (EN)</TechnicalLabel></FormLabel>
                          <FormControl><Input {...field} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value || null)} placeholder="ex: Structural Works" data-testid="input-lot-desc-uk" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <Button type="submit" className="w-full" disabled={createLotMutation.isPending || updateLotMutation.isPending} data-testid="button-submit-lot">
                        <span className="text-[9px] font-bold uppercase tracking-widest">
                          {editingLot
                            ? (updateLotMutation.isPending ? "Saving..." : "Save Changes")
                            : (createLotMutation.isPending ? "Creating..." : "Create Lot")}
                        </span>
                      </Button>
                    </form>
                  </Form>
                </DialogContent>
              </Dialog>
            </div>
          </TabsContent>

          {project.hasMarche && (
            <TabsContent value="marche">
              <div className="space-y-4">
                <div className="flex items-center justify-end">
                  <Button onClick={() => {
                    marcheForm.reset({
                      projectId: parseInt(projectId!), contractorId: 0, marcheNumber: null,
                      priceType: "forfaitaire", totalHt: "0.00", totalTtc: "0.00",
                      retenueGarantiePercent: "5.00", paymentSchedule: null, signedDate: null, status: "draft",
                      hasBankGuarantee: false, isProrataManager: false,
                      acompteRecoupmentRule: "asap", acompteRecoupmentPercent: null, acompteRecoupmentThresholdPercent: null,
      tvaRatePercent: null, tvaAutoliquidation: false,
                      receptionDate: null,
                    });
                    setMarcheDialogOpen(true);
                  }} disabled={isArchived} data-testid="button-new-marche">
                    <Plus size={14} />
                    <span className="text-[9px] font-bold uppercase tracking-widest">New Marché</span>
                  </Button>
                </div>
                <LuxuryCard data-testid="card-marche-tab">
                  {marchesList && marchesList.length > 0 ? (
                    <div className="space-y-3">
                      <h3 className="text-[14px] font-black uppercase tracking-tight text-foreground mb-4">
                        Marchés ({marchesList.length})
                      </h3>
                      {marchesList.map((m) => (
                        <div
                          key={m.id}
                          id={`marche-${m.id}`}
                          className="p-3 rounded-xl border border-[rgba(0,0,0,0.05)] dark:border-[rgba(255,255,255,0.06)] flex items-center justify-between gap-3 flex-wrap"
                          data-testid={`row-marche-${m.id}`}
                        >
                          <div>
                            {m.marcheNumber && <TechnicalLabel>{m.marcheNumber}</TechnicalLabel>}
                            <p className="text-[12px] text-foreground mt-0.5">
                              {m.priceType === "forfaitaire" ? "Forfaitaire" : "Unitaire"}
                            </p>
                            <span className="text-[10px] text-muted-foreground">{getContractorName(m.contractorId)}</span>
                          </div>
                          <div className="flex items-center gap-3 flex-wrap">
                            {/* Task #464 — GPA indicator: réception + 1 an. Once
                                past, a still-withholding contract owes the RG. */}
                            {m.receptionDate && (
                              <span className="text-[10px] text-muted-foreground" data-testid={`text-marche-gpa-${m.id}`}>
                                GPA → {gpaEndDate(m.receptionDate)}
                              </span>
                            )}
                            {isRetenueReleaseDue(m) && (
                              <span
                                className="text-[9px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                                data-testid={`badge-marche-release-due-${m.id}`}
                              >
                                Libération RG due
                              </span>
                            )}
                            <span className="text-[12px] font-semibold text-foreground">
                               <Amount value={parseFloat(m.totalTtc)} denomination="TTC" />
                               <span className="text-[10px] text-muted-foreground font-normal"> · <Amount value={parseFloat(m.totalHt)} denomination="HT" /></span>
                            </span>
                            <StatusBadge status={m.status} />
                            {/* Task #566 — PV de réception status + record/approve dialog. */}
                            <PvReceptionBadge marche={m} />
                            <PvReceptionDialog
                              marche={m}
                              projectId={projectId!}
                              disabled={isArchived}
                              initialOpen={deepLinkPvMarcheId === m.id}
                            />
                          </div>
                        </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[12px] text-muted-foreground text-center py-8">
                    No Marché for this project.
                  </p>
                )}
              </LuxuryCard>
              <Dialog open={marcheDialogOpen} onOpenChange={setMarcheDialogOpen}>
                <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle className="text-[16px] font-black uppercase tracking-tight">New Marché</DialogTitle>
                  </DialogHeader>
                  <Form {...marcheForm}>
                    <form onSubmit={marcheForm.handleSubmit((d) => createMarcheMutation.mutate(d))} className="space-y-4">
                      <FormField control={marcheForm.control} name="contractorId" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Contractor</TechnicalLabel></FormLabel>
                          <Select onValueChange={(v) => field.onChange(parseInt(v))} value={field.value ? String(field.value) : ""}>
                            <FormControl><SelectTrigger data-testid="select-marche-contractor"><SelectValue placeholder="Select" /></SelectTrigger></FormControl>
                            <SelectContent>
                              {(contractors ?? []).filter((c) => !c.archidocOrphanedAt).map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={marcheForm.control} name="marcheNumber" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Marché Number</TechnicalLabel></FormLabel>
                          <FormControl><Input {...field} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value || null)} placeholder="ex: MTP-2024-001" data-testid="input-marche-number" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={marcheForm.control} name="priceType" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Price Type</TechnicalLabel></FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl><SelectTrigger data-testid="select-marche-price"><SelectValue /></SelectTrigger></FormControl>
                            <SelectContent>
                              <SelectItem value="forfaitaire">Forfaitaire</SelectItem>
                              <SelectItem value="unitaire">Unitaire</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <div className="grid grid-cols-2 gap-4">
                        <FormField control={marcheForm.control} name="totalHt" render={({ field }) => (
                          <FormItem>
                            <FormLabel><TechnicalLabel>Total HT</TechnicalLabel></FormLabel>
                            <FormControl><Input {...field} type="number" step="0.01" data-testid="input-marche-ht" /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                        <FormField control={marcheForm.control} name="totalTtc" render={({ field }) => (
                          <FormItem>
                            <FormLabel><TechnicalLabel>Total TTC</TechnicalLabel></FormLabel>
                            <FormControl><Input {...field} type="number" step="0.01" data-testid="input-marche-ttc" /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                      </div>
                      <FormField control={marcheForm.control} name="retenueGarantiePercent" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Retenue de Garantie (%)</TechnicalLabel></FormLabel>
                          <FormControl><Input {...field} value={field.value ?? "5.00"} type="number" step="0.01" data-testid="input-marche-retenue" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={marcheForm.control} name="acompteRecoupmentRule" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Récupération de l'Acompte</TechnicalLabel></FormLabel>
                          <Select onValueChange={(v) => {
                            field.onChange(v);
                            if (v !== "percent") marcheForm.setValue("acompteRecoupmentPercent", null);
                            if (v !== "progress_threshold") marcheForm.setValue("acompteRecoupmentThresholdPercent", null);
                          }} value={field.value ?? "asap"}>
                            <FormControl><SelectTrigger data-testid="select-marche-acompte-rule"><SelectValue /></SelectTrigger></FormControl>
                            <SelectContent>
                              <SelectItem value="asap">Dès le premier certificat (asap)</SelectItem>
                              <SelectItem value="percent">% de chaque certificat</SelectItem>
                              <SelectItem value="progress_threshold">À partir d'un seuil d'avancement</SelectItem>
                            </SelectContent>
                          </Select>
                          <p className="text-[10px] text-muted-foreground mt-0.5">How a paid deposit is recovered on certificats de paiement.</p>
                          <FormMessage />
                        </FormItem>
                      )} />
                      {marcheForm.watch("acompteRecoupmentRule") === "percent" && (
                        <FormField control={marcheForm.control} name="acompteRecoupmentPercent" render={({ field }) => (
                          <FormItem>
                            <FormLabel><TechnicalLabel>Récupération par certificat (%)</TechnicalLabel></FormLabel>
                            <FormControl><Input {...field} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value || null)} type="number" step="0.01" min="0" max="100" placeholder="ex: 10.00" data-testid="input-marche-acompte-percent" /></FormControl>
                            <p className="text-[10px] text-muted-foreground mt-0.5">Empty = full recovery on the first certificat.</p>
                            <FormMessage />
                          </FormItem>
                        )} />
                      )}
                      {marcheForm.watch("acompteRecoupmentRule") === "progress_threshold" && (
                        <FormField control={marcheForm.control} name="acompteRecoupmentThresholdPercent" render={({ field }) => (
                          <FormItem>
                            <FormLabel><TechnicalLabel>Seuil d'avancement (%)</TechnicalLabel></FormLabel>
                            <FormControl><Input {...field} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value || null)} type="number" step="0.01" min="0" max="100" placeholder="ex: 30.00" data-testid="input-marche-acompte-threshold" /></FormControl>
                            <p className="text-[10px] text-muted-foreground mt-0.5">Recovery starts once cumulative works reach this share of the marché total.</p>
                            <FormMessage />
                          </FormItem>
                        )} />
                      )}
                      {/* TVA regime for this contract's certificats. Leaving the
                          rate to the contractor requires an explicit contractor
                          TVA configuration; no standard rate is invented. */}
                      <FormItem>
                        <FormLabel><TechnicalLabel>Régime de TVA</TechnicalLabel></FormLabel>
                        <Select
                          onValueChange={(v) => {
                            if (v === "autoliquidation") {
                              marcheForm.setValue("tvaAutoliquidation", true);
                              marcheForm.setValue("tvaRatePercent", null);
                            } else if (v === "default") {
                              marcheForm.setValue("tvaAutoliquidation", false);
                              marcheForm.setValue("tvaRatePercent", null);
                            } else if (v === "custom") {
                              marcheForm.setValue("tvaAutoliquidation", false);
                              marcheForm.setValue("tvaRatePercent", marcheForm.getValues("tvaRatePercent") ?? "0.00");
                            } else {
                              marcheForm.setValue("tvaAutoliquidation", false);
                              marcheForm.setValue("tvaRatePercent", v);
                            }
                          }}
                          value={(() => {
                            if (marcheForm.watch("tvaAutoliquidation")) return "autoliquidation";
                            const r = marcheForm.watch("tvaRatePercent");
                            if (r == null) return "default";
                            if (["20.00", "10.00", "5.50"].includes(r)) return r;
                            return "custom";
                          })()}
                        >
                          <FormControl><SelectTrigger data-testid="select-marche-tva-regime"><SelectValue /></SelectTrigger></FormControl>
                          <SelectContent>
                            <SelectItem value="default">Défaut entrepreneur (sinon 20 %)</SelectItem>
                            <SelectItem value="20.00">Taux normal — 20 %</SelectItem>
                            <SelectItem value="10.00">Taux intermédiaire — 10 %</SelectItem>
                            <SelectItem value="5.50">Taux réduit — 5,5 %</SelectItem>
                            <SelectItem value="custom">Taux personnalisé</SelectItem>
                            <SelectItem value="autoliquidation">Autoliquidation (art. 283 CGI) — 0 %</SelectItem>
                          </SelectContent>
                        </Select>
                        <p className="text-[10px] text-muted-foreground mt-0.5">Applied to this contract's certificats de paiement.</p>
                      </FormItem>
                      {!marcheForm.watch("tvaAutoliquidation") &&
                        marcheForm.watch("tvaRatePercent") != null &&
                        !["20.00", "10.00", "5.50"].includes(marcheForm.watch("tvaRatePercent") ?? "") && (
                        <FormField control={marcheForm.control} name="tvaRatePercent" render={({ field }) => (
                          <FormItem>
                            <FormLabel><TechnicalLabel>Taux de TVA personnalisé (%)</TechnicalLabel></FormLabel>
                            <FormControl><Input {...field} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value || null)} type="number" step="0.01" min="0" max="100" placeholder="ex: 8.50" data-testid="input-marche-tva-rate" /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                      )}
                      {/* Task #464 — réception des travaux; the GPA (art.
                          1792-6 C. civ.) runs one year from this date. */}
                      <FormField control={marcheForm.control} name="receptionDate" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Réception des Travaux</TechnicalLabel></FormLabel>
                          <FormControl>
                            <Input type="date" {...field} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value || null)} data-testid="input-marche-reception-date" />
                          </FormControl>
                          {field.value && (
                            <p className="text-[10px] text-muted-foreground mt-0.5">
                              Fin de GPA : {gpaEndDate(field.value) ?? "—"} (réception + 1 an)
                            </p>
                          )}
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={marcheForm.control} name="hasBankGuarantee" render={({ field }) => (
                        <FormItem className="flex items-center justify-between gap-2 rounded-lg border border-[rgba(0,0,0,0.05)] dark:border-[rgba(255,255,255,0.06)] p-3">
                          <div>
                            <FormLabel><TechnicalLabel>Caution Bancaire (bank guarantee)</TechnicalLabel></FormLabel>
                            <p className="text-[10px] text-muted-foreground mt-0.5">Bypasses the Retenue de Garantie (set to 0).</p>
                          </div>
                          <FormControl>
                            <Switch checked={field.value ?? false} onCheckedChange={field.onChange} data-testid="switch-marche-bank-guarantee" />
                          </FormControl>
                        </FormItem>
                      )} />
                      <FormField control={marcheForm.control} name="isProrataManager" render={({ field }) => (
                        <FormItem className="flex items-center justify-between gap-2 rounded-lg border border-[rgba(0,0,0,0.05)] dark:border-[rgba(255,255,255,0.06)] p-3">
                          <div>
                            <FormLabel><TechnicalLabel>Gestionnaire du Compte Prorata</TechnicalLabel></FormLabel>
                            <p className="text-[10px] text-muted-foreground mt-0.5">This marché collects the fund — exempt from the Compte Prorata levy.</p>
                          </div>
                          <FormControl>
                            <Switch checked={field.value ?? false} onCheckedChange={field.onChange} data-testid="switch-marche-prorata-manager" />
                          </FormControl>
                        </FormItem>
                      )} />
                      <Button type="submit" className="w-full" disabled={createMarcheMutation.isPending} data-testid="button-submit-marche">
                        <span className="text-[9px] font-bold uppercase tracking-widest">
                          {createMarcheMutation.isPending ? "Creating..." : "Create Marché"}
                        </span>
                      </Button>
                    </form>
                  </Form>
                </DialogContent>
              </Dialog>
            </div>
            </TabsContent>
          )}

          <TabsContent value="certificats">
            <div className="space-y-4">
              <div className="flex items-center justify-end">
                 <Button onClick={() => setCertContextDialogOpen(true)} disabled={isArchived} data-testid="button-new-cert-tab">
                  <Plus size={14} />
                  <span className="text-[9px] font-bold uppercase tracking-widest">New Certificat</span>
                </Button>
              </div>
              {certificatsList && certificatsList.length > 0 ? (
                <div className="space-y-3">
                  {certificatsList.map((c) => {
                    const delivered = hasCertificatDeliveryEvidence(c);
                    const falseSent = isFalseSentCertificat(c);
                    const nextStatus = getNextCertStatus(c.status);
                    const nextLabel = getNextCertLabel(c.status);
                    return (
                      <LuxuryCard key={c.id} data-testid={`card-certificat-tab-${c.id}`}>
                        <ArchitectInvoiceBadge certId={c.id} />
                        {(() => {
                          const certContractor = contractors?.find((ct) => ct.id === c.contractorId);
                          const missingIban = certContractor && !certContractor.iban && (c.status === "draft" || c.status === "ready");
                          return missingIban ? (
                            <div
                              className="flex items-start gap-2 rounded-md border border-red-300/70 dark:border-red-500/30 bg-red-50/70 dark:bg-red-950/20 px-3 py-2 mb-3"
                              data-testid={`warning-iban-missing-tab-${c.id}`}
                            >
                              <AlertTriangle size={12} className="mt-0.5 shrink-0 text-red-600 dark:text-red-400" />
                              <p className="text-[11px] text-red-800 dark:text-red-300 leading-snug">
                                <span className="font-semibold">{certContractor.name}</span> : IBAN indisponible dans le dossier ArchiTrak — la prévisualisation et l&apos;émission du certificat seront bloquées. Enregistrez les coordonnées dans ArchiDoc, puis laissez la synchronisation se terminer.{" "}
                                <a href={`/entreprises/${c.contractorId}#banking`} className="underline font-semibold hover:opacity-80">
                                  Voir les coordonnées bancaires
                                </a>
                              </p>
                            </div>
                          ) : null;
                        })()}
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                          <div>
                            <CertificateRefBadge data-testid={`text-cert-ref-tab-${c.id}`}>{c.certificateRef}</CertificateRefBadge>
                            <p className="text-[12px] text-foreground mt-0.5">{getContractorName(c.contractorId)}</p>
                            {c.dateIssued && (
                              <p className="text-[10px] text-muted-foreground mt-0.5">{c.dateIssued}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-3 flex-wrap">
                            <div className="text-right">
                              <span className="text-[14px] font-semibold text-foreground" data-testid={`text-cert-ttc-tab-${c.id}`}>
                                 <Amount value={parseFloat(c.netToPayTtc)} denomination="TTC" />
                              </span>
                            </div>
                            {c.status !== "paid" && (paidByCert.get(c.id) ?? 0) > 0 && (
                              <span
                                className="text-[9px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                                data-testid={`badge-cert-partial-tab-${c.id}`}
                                title={`Encaissé ${fmt(paidByCert.get(c.id) ?? 0)} sur ${fmt(parseFloat(c.netToPayTtc))}`}
                              >
                                Partiel <Amount value={paidByCert.get(c.id) ?? 0} denomination="TTC" />
                              </span>
                            )}
                            <StatusBadge status={c.status} />
                            {falseSent && (
                              <span
                                className="text-[9px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                                data-testid={`badge-cert-not-emailed-tab-${c.id}`}
                              >
                                Not emailed
                              </span>
                            )}
                            {delivered && (
                              <span
                                className="text-[9px] text-muted-foreground"
                                data-testid={`text-cert-sent-info-tab-${c.id}`}
                              >
                                Envoyé à <span className="font-semibold text-foreground">{c.sentToEmail}</span>{" "}
                                le {new Date(c.sentAt!).toLocaleDateString("fr-FR")}
                              </span>
                            )}
                            {(
                              <BlockedAction
                                actionLabel="Before sending this certificate"
                                requirements={[
                                  ...certificateSendRequirements(c, () => focusActionTarget(`[data-testid="button-advance-cert-tab-${c.id}"]`)),
                                  ...(isArchived ? [{ id: "archived", kind: "readonly" as const, message: "This project is archived. Restore it before sending certificates." }] : []),
                                ]}
                                variant="outline"
                                onClick={() => sendCertMutation.mutate(c.id)}
                                disabled={sendCertMutation.isPending}
                                data-testid={`button-send-cert-tab-${c.id}`}
                              >
                                {sendCertMutation.isPending ? (
                                  <Loader2 size={12} className="animate-spin" />
                                ) : (
                                  <Send size={12} />
                                )}
                                <span className="text-[8px] font-bold uppercase tracking-widest">Send to client</span>
                              </BlockedAction>
                            )}
                            {/* Task #465 — sealed certificats flip to paid via
                                the payment ledger (Certificats page), never a
                                manual status shortcut. */}
                            {nextStatus && nextLabel && !(nextStatus === "paid" && c.pdfStorageKey) && (
                              <BlockedAction
                                actionLabel="Before changing this certificate's status"
                                requirements={[
                                  ...(isArchived ? [{ id: "archived", kind: "readonly" as const, message: "This project is archived. Restore it before changing certificates." }] : []),
                                  ...(nextStatus === "ready" && c.certificateTrack !== "supplier_direct_payment" && contractors?.some(contractor => contractor.id === c.contractorId && !contractor.iban) ? [{ id: "banking", message: "No IBAN is available in the ArchiTrak record. Save banking details in ArchiDoc and allow synchronisation before issuing this certificate.", href: `/entreprises/${c.contractorId}#banking`, linkLabel: "View banking details" }] : []),
                                ]}
                                variant="outline"
                                onClick={() => updateCertStatusMutation.mutate({ id: c.id, status: nextStatus })}
                                disabled={updateCertStatusMutation.isPending}
                                data-testid={`button-advance-cert-tab-${c.id}`}
                              >
                                <ChevronRight size={12} />
                                <span className="text-[8px] font-bold uppercase tracking-widest">{nextLabel}</span>
                              </BlockedAction>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-[10px] px-3 gap-1.5"
                              onClick={() => previewCertPdf(c.id)}
                              disabled={previewingCertId === c.id}
                              data-testid={`button-preview-cert-${c.id}`}
                            >
                              {previewingCertId === c.id ? <Loader2 size={12} className="animate-spin" /> : <FileCheck size={12} />}
                              Preview PDF
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setViewingCert(c)}
                              data-testid={`button-view-cert-tab-${c.id}`}
                            >
                              <Eye size={14} />
                            </Button>
                          </div>
                        </div>
                        <div className="grid grid-cols-4 gap-3 mt-3 pt-3 border-t border-[rgba(0,0,0,0.05)] dark:border-[rgba(255,255,255,0.06)]">
                          <div>
                            <TechnicalLabel>Travaux HT</TechnicalLabel>
                             <p className="text-[11px] font-semibold text-foreground mt-0.5"><Amount value={parseFloat(c.totalWorksHt)} denomination="HT" /></p>
                          </div>
                          <div>
                            <TechnicalLabel>PV/MV</TechnicalLabel>
                             <p className="text-[11px] font-semibold text-foreground mt-0.5"><Amount value={parseFloat(c.pvMvAdjustment ?? "0")} denomination="HT" /></p>
                          </div>
                          <div>
                            <TechnicalLabel>Retenue</TechnicalLabel>
                             <p className="text-[11px] font-semibold text-foreground mt-0.5"><Amount value={parseFloat(c.retenueGarantie ?? "0")} denomination="HT" /></p>
                          </div>
                          <div>
                            <TechnicalLabel>Net HT</TechnicalLabel>
                             <p className="text-[11px] font-semibold text-foreground mt-0.5"><Amount value={parseFloat(c.netToPayHt)} denomination="HT" /></p>
                          </div>
                        </div>
                      </LuxuryCard>
                    );
                  })}
                </div>
              ) : (
                <LuxuryCard data-testid="card-empty-certs-tab">
                  <p className="text-[12px] text-muted-foreground text-center py-8">
                    No Certificat de Paiement for this project.
                  </p>
                </LuxuryCard>
              )}
            </div>

            {/* Task #573 — shared payment-capable dialog replaces the local read-only one */}
            {viewingCert && (
              <CertificatDetailDialog
                cert={viewingCert}
                contractor={contractors?.find((c) => c.id === viewingCert.contractorId)}
                onClose={() => setViewingCert(null)}
              />
            )}

            <Dialog open={certContextDialogOpen} onOpenChange={setCertContextDialogOpen}>
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle className="text-[16px] font-black uppercase tracking-tight">
                    Choose a signed quotation
                  </DialogTitle>
                  <DialogDescription>
                    Pick the quotation to certify. You will then see its deposit and approved invoices.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-2" data-testid="list-certificat-contexts">
                  {(devisList ?? [])
                    .filter(
                      (devis) =>
                        devis.status !== "void" &&
                        devis.signOffStage === "client_signed_off" &&
                        contractors?.some((contractor) => contractor.id === devis.contractorId),
                    )
                    .map((devis) => {
                      const contractor = contractors?.find(
                        (candidate) => candidate.id === devis.contractorId,
                      );
                      const isRouting = routingCertDevisId === devis.id;
                      return (
                        <Button
                          key={devis.id}
                          variant="outline"
                          className="h-auto w-full justify-between gap-3 px-3 py-3 text-left"
                          disabled={routingCertDevisId !== null}
                          onClick={() => routeProjectCertCreation(devis.id)}
                          data-testid={`button-certificat-context-${devis.id}`}
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-[12px] font-semibold text-foreground">
                              {devis.devisCode || `Devis #${devis.id}`}
                            </span>
                            <span className="block truncate text-[10px] text-muted-foreground">
                              {contractor?.name}
                              {contractor?.archidocPartnerType === "supplier" ? " · Supplier" : ""}
                            </span>
                          </span>
                          {isRouting ? (
                            <Loader2 size={14} className="shrink-0 animate-spin" />
                          ) : (
                            <ChevronRight size={14} className="shrink-0" />
                          )}
                        </Button>
                      );
                    })}
                  {(devisList ?? []).filter(
                    (devis) =>
                      devis.status !== "void" &&
                      devis.signOffStage === "client_signed_off" &&
                      contractors?.some((contractor) => contractor.id === devis.contractorId),
                  ).length === 0 && (
                    <p
                      className="rounded-lg border border-dashed px-3 py-6 text-center text-[12px] text-muted-foreground"
                      data-testid="empty-certificat-contexts"
                    >
                      No signed quotation is available for certificate creation.
                    </p>
                  )}
                </div>
              </DialogContent>
            </Dialog>

            {certRouterContext && (
              <CertificateCreationRouter
                open
                onOpenChange={(open) => {
                  if (!open) setCertRouterContext(null);
                }}
                devis={certRouterContext.devis}
                contractorName={certRouterContext.contractor.name}
                options={certRouterContext.options}
                onCertifyInvoices={() => {
                  const { devis, contractor, options } = certRouterContext;
                  setCertRouterContext(null);
                  setSourceCertContext({ devis, contractor, invoices: options.eligibleInvoices });
                }}
                onGenerateDeposit={async () => {
                  const res = await apiRequest(
                    "POST",
                    `/api/devis/${certRouterContext.devis.id}/acompte/generate-certificat`,
                    {},
                  );
                  const cert: { certificateRef?: string } = await res.json();
                  for (const segment of ["devis", "certificats", "financial-summary"]) {
                    queryClient.invalidateQueries({
                      queryKey: projectScopedKey(projectId, segment),
                    });
                  }
                  toast({
                    title: "Deposit certificate created",
                    description: cert.certificateRef
                      ? `${cert.certificateRef} — draft, no invoice needed. It does not prove the deposit was paid.`
                      : "Draft created, no invoice needed. It does not prove the deposit was paid.",
                  });
                }}
                onReviewInvoices={() => {
                  setCertRouterContext(null);
                  setActiveTab("factures");
                }}
                onManualException={(reason) => {
                  const { devis } = certRouterContext;
                  setCertRouterContext(null);
                  openManualExceptionCert(
                    { contractorId: devis.contractorId, devisId: devis.id },
                    reason,
                  );
                }}
              />
            )}

            {sourceCertContext && (
              <CreateMultiCertificatDialog
                invoices={sourceCertContext.invoices}
                contractorName={sourceCertContext.contractor.name}
                contractorIban={sourceCertContext.contractor.iban}
                projectId={String(projectId)}
                context={{
                  projectLabel: project?.name ?? `Projet #${projectId}`,
                  devisLabel:
                    sourceCertContext.devis.devisCode || `Devis #${sourceCertContext.devis.id}`,
                }}
                onClose={() => setSourceCertContext(null)}
                onCreated={() => {
                  for (const segment of [
                    "certificats",
                    "financial-summary",
                    "invoices",
                    "certificat-invoice-links",
                  ]) {
                    queryClient.invalidateQueries({
                      queryKey: projectScopedKey(projectId, segment),
                    });
                  }
                }}
              />
            )}

            <Dialog open={certDialogOpen} onOpenChange={(open) => {
              if (!open) setLockedCertContext(null);
              setCertDialogOpen(open);
            }}>
              <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle className="text-[16px] font-black uppercase tracking-tight">Certify without an invoice</DialogTitle>
                  <DialogDescription>
                    Exception: you are entering the figures by hand. The project, quotation and contractor are fixed from the quotation you selected.
                  </DialogDescription>
                </DialogHeader>
                <Form {...certForm}>
                  <form onSubmit={certForm.handleSubmit(onCreateCertSubmit)} className="space-y-4">
                    {lockedCertContext && (
                      <div
                        className="grid grid-cols-1 gap-2 rounded-lg border border-[#0B2545]/15 bg-[#0B2545]/5 px-3 py-2 sm:grid-cols-2"
                        data-testid="context-certificat-manual"
                      >
                        <div>
                          <TechnicalLabel>Projet verrouillé</TechnicalLabel>
                          <p className="text-[12px] font-semibold text-[#0B2545]">
                            {project?.name ?? `Projet #${projectId}`}
                          </p>
                        </div>
                        <div>
                          <TechnicalLabel>Devis verrouillé</TechnicalLabel>
                          <p className="text-[12px] font-semibold text-[#0B2545]">
                            {devisList?.find((devis) => devis.id === lockedCertContext.devisId)?.devisCode ??
                              `Devis #${lockedCertContext.devisId}`}
                          </p>
                        </div>
                      </div>
                    )}
                    <FormField control={certForm.control} name="manualExceptionReason" render={({ field }) => (
                      <FormItem>
                        <FormLabel><TechnicalLabel>Reason for certifying without an invoice</TechnicalLabel></FormLabel>
                        <FormControl><Textarea {...field} className="resize-none" maxLength={1000} data-testid="input-cert-exception-reason-tab" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={certForm.control} name="contractorId" render={({ field }) => (
                      <FormItem>
                        <FormLabel><TechnicalLabel>Contractor</TechnicalLabel></FormLabel>
                        <Select disabled={lockedCertContext !== null} onValueChange={(v) => field.onChange(parseInt(v))} value={field.value ? String(field.value) : ""}>
                          <FormControl><SelectTrigger data-testid="select-cert-contractor-tab"><SelectValue placeholder="Select" /></SelectTrigger></FormControl>
                          <SelectContent>
                            {(contractors ?? [])
                              .filter((c) => !c.archidocOrphanedAt && c.archidocPartnerType !== "supplier")
                              .map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={certForm.control} name="dateIssued" render={({ field }) => (
                      <FormItem>
                        <FormLabel><TechnicalLabel>Date</TechnicalLabel></FormLabel>
                        <FormControl><Input type="date" {...field} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value || null)} data-testid="input-cert-date-tab" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <AutomaticTvaFields
                      enteredAmount={certTotalWorksAmount}
                      basis={certTotalWorksAmountBasis}
                      preview={certPreviewQuery.data}
                      isLoading={certPreviewQuery.isFetching}
                      error={certPreviewQuery.error}
                      onEdit={(basis, value) => {
                        certForm.setValue("totalWorksAmountBasis", basis, {
                          shouldValidate: true,
                        });
                        certForm.setValue("totalWorksAmount", value, {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                      }}
                      testIdPrefix="input-cert-works-tab"
                    />
                    <div className="grid grid-cols-2 gap-4">
                      <FormField control={certForm.control} name="pvMvAdjustment" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Variations to date, PV/MV (HT)</TechnicalLabel></FormLabel>
                          <FormControl><Input {...field} value={field.value ?? "0.00"} type="number" step="0.01" data-testid="input-cert-pvmv-tab" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    </div>
                    <FormField control={certForm.control} name="retenueOverride" render={({ field }) => (
                      <RetentionReview
                        preview={certPreviewQuery.data}
                        isLoading={certPreviewQuery.isFetching}
                        error={certPreviewQuery.error}
                        value={field.value}
                        onChange={field.onChange}
                        inputId="input-cert-retenue-tab"
                      />
                    )} />
                    <ManualCertificateTotals
                      preview={certPreviewQuery.data}
                      isLoading={certPreviewQuery.isFetching}
                      error={certPreviewQuery.error}
                    />
                    <FormField control={certForm.control} name="notes" render={({ field }) => (
                      <FormItem>
                        <FormLabel><TechnicalLabel>Notes</TechnicalLabel></FormLabel>
                        <FormControl><Textarea {...field} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value || null)} className="resize-none" data-testid="input-cert-notes-tab" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <Button
                      type="submit"
                      className="w-full"
                      disabled={
                        createCertMutation.isPending ||
                        certPreviewQuery.isFetching ||
                        !!certPreviewQuery.error ||
                        !certPreviewQuery.data
                      }
                      data-testid="button-submit-cert-tab"
                    >
                      <span className="text-[9px] font-bold uppercase tracking-widest">
                        {createCertMutation.isPending ? "Creating..." : "Create certificate"}
                      </span>
                    </Button>
                  </form>
                </Form>
              </DialogContent>
            </Dialog>
          </TabsContent>

          <TabsContent value="honoraires">
            <div className="space-y-4">
              {projectId && (
                <OutstandingFeesPanel scope="project" projectId={parseInt(projectId)} />
              )}
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div className="grid grid-cols-3 gap-4 flex-1">
                  <div>
                    <TechnicalLabel>Total Honoraires</TechnicalLabel>
                    <p className="text-[16px] font-light text-foreground mt-1" data-testid="text-tab-fee-total">
                       <Amount value={(feesList ?? []).reduce((s, f) => s + parseFloat(f.feeAmountHt), 0)} denomination="HT" />
                    </p>
                  </div>
                  <div>
                    <TechnicalLabel>Invoiced</TechnicalLabel>
                    <p className="text-[16px] font-light text-emerald-600 dark:text-emerald-400 mt-1" data-testid="text-tab-fee-invoiced">
                       <Amount value={(feesList ?? []).reduce((s, f) => s + parseFloat(f.invoicedAmount ?? "0"), 0)} denomination="HT" />
                    </p>
                  </div>
                  <div>
                    <TechnicalLabel>Remaining</TechnicalLabel>
                    <p className="text-[16px] font-light text-amber-600 dark:text-amber-400 mt-1" data-testid="text-tab-fee-remaining">
                       <Amount value={(feesList ?? []).reduce((s, f) => s + parseFloat(f.feeAmountHt) - parseFloat(f.invoicedAmount ?? "0"), 0)} denomination="HT" />
                    </p>
                  </div>
                </div>
                <Button onClick={openCreateFee} disabled={isArchived} data-testid="button-new-fee-tab">
                  <Plus size={14} />
                  <span className="text-[9px] font-bold uppercase tracking-widest">New Fee</span>
                </Button>
              </div>

              {feesList && feesList.length > 0 ? (
                <div className="space-y-4">
                  {feesList.map((f) => {
                    const feeTypeLabel = f.feeType === "works_percentage" ? "% Works" : f.feeType === "conception" ? "Conception" : "Planning";
                    const entries = (feeEntries ?? []).filter((e) => e.feeId === f.id);
                    const feeHt = parseFloat(f.feeAmountHt);
                    const invoiced = parseFloat(f.invoicedAmount ?? "0");
                    const progress = feeHt > 0 ? Math.min((invoiced / feeHt) * 100, 100) : 0;

                    return (
                      <LuxuryCard key={f.id} data-testid={`card-fee-tab-${f.id}`}>
                        <div className="flex items-start justify-between gap-3 mb-3 flex-wrap">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-[14px] font-black uppercase tracking-tight text-foreground">{feeTypeLabel}</h3>
                              <StatusBadge status={f.status} />
                            </div>
                            {f.feeRate && <p className="text-[11px] text-muted-foreground mt-0.5">Rate: {f.feeRate}%</p>}
                            {f.pennylaneRef && <p className="text-[10px] text-muted-foreground">PL: {f.pennylaneRef}</p>}
                          </div>
                          <Button variant="outline" onClick={() => openCreateEntry(f.id)} disabled={isArchived} data-testid={`button-add-entry-tab-${f.id}`}>
                            <Plus size={12} />
                            <span className="text-[8px] font-bold uppercase tracking-widest">Entry</span>
                          </Button>
                        </div>

                        <div className="grid grid-cols-3 gap-4 mb-3">
                          <div>
                            <TechnicalLabel>Amount HT</TechnicalLabel>
                             <p className="text-[13px] font-semibold text-foreground mt-0.5" data-testid={`text-fee-ht-tab-${f.id}`}><Amount value={feeHt} denomination="HT" /></p>
                          </div>
                          <div>
                            <TechnicalLabel>Invoiced</TechnicalLabel>
                             <p className="text-[13px] font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5"><Amount value={invoiced} denomination="HT" /></p>
                          </div>
                          <div>
                            <TechnicalLabel>Remaining</TechnicalLabel>
                             <p className="text-[13px] font-semibold text-amber-600 dark:text-amber-400 mt-0.5"><Amount value={feeHt - invoiced} denomination="HT" /></p>
                          </div>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 mb-3">
                          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${progress}%` }} />
                        </div>

                        {entries.length > 0 && (
                          <div className="border-t border-[rgba(0,0,0,0.05)] dark:border-[rgba(255,255,255,0.06)] pt-3">
                            <TechnicalLabel>Entries ({entries.length})</TechnicalLabel>
                            <div className="mt-2 space-y-2">
                              {entries.map((entry) => (
                                <div
                                  key={entry.id}
                                  className="p-3 rounded-xl border border-[rgba(0,0,0,0.05)] dark:border-[rgba(255,255,255,0.06)] flex items-center justify-between gap-3 flex-wrap"
                                  data-testid={`row-entry-tab-${entry.id}`}
                                >
                                  <div>
                                    {entry.invoiceId && (() => {
                                      const linkedInv = (projectInvoices ?? []).find(i => i.id === entry.invoiceId);
                                      const linkedContractor = linkedInv ? contractors?.find(c => c.id === linkedInv.contractorId) : null;
                                      return linkedInv ? (
                                        <p className="text-[10px] font-semibold text-[#0B2545] mb-0.5">
                                          Facture #{linkedInv.invoiceNumber}{linkedContractor ? ` — ${linkedContractor.name}` : ""}
                                        </p>
                                      ) : null;
                                    })()}
                                    <span className="text-[11px] text-foreground">Base: <Amount value={parseFloat(entry.baseHt)} denomination="HT" /> x {entry.feeRate}%</span>
                                    {entry.pennylaneInvoiceRef && <p className="text-[10px] text-muted-foreground mt-0.5">Ref: {entry.pennylaneInvoiceRef}</p>}
                                    {entry.status === "invoiced" && !entry.pennylaneInvoiceRef && (
                                      <div className="flex items-center gap-1 mt-0.5 text-amber-600 dark:text-amber-400" data-testid={`warning-missing-ref-${entry.id}`}>
                                        <AlertTriangle size={10} />
                                        <span className="text-[10px] font-semibold">Missing invoice ref</span>
                                      </div>
                                    )}
                                    {entry.dateInvoiced && <p className="text-[10px] text-muted-foreground">{entry.dateInvoiced}</p>}
                                  </div>
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[12px] font-semibold text-foreground">{<Amount value={parseFloat(entry.feeAmount)} denomination="HT" />}</span>
                                    <StatusBadge status={entry.status} />
                                    {entry.status === "pending" && (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-7 text-[10px] px-2 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                                        onClick={() => { setMarkInvoicedEntryId(entry.id); setMarkInvoicedRef(""); }}
                                        disabled={isArchived}
                                        data-testid={`button-mark-invoiced-${entry.id}`}
                                      >
                                        <FileCheck size={12} className="mr-1" />
                                        Mark Invoiced
                                      </Button>
                                    )}
                                    <Button variant="ghost" size="icon" onClick={() => openEditEntry(entry)} disabled={isArchived} data-testid={`button-edit-entry-tab-${entry.id}`}>
                                      <Pencil size={12} />
                                    </Button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </LuxuryCard>
                    );
                  })}
                </div>
              ) : (
                <LuxuryCard data-testid="card-empty-fees-tab">
                  <p className="text-[12px] text-muted-foreground text-center py-8">
                    No Honoraires defined for this project.
                  </p>
                </LuxuryCard>
              )}
            </div>

            <Dialog open={feeDialogOpen} onOpenChange={setFeeDialogOpen}>
              <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle className="text-[16px] font-black uppercase tracking-tight">New Fee</DialogTitle>
                </DialogHeader>
                <Form {...feeForm}>
                  <form onSubmit={feeForm.handleSubmit((d) => createFeeMutation.mutate(d))} className="space-y-4">
                    <FormField control={feeForm.control} name="feeType" render={({ field }) => (
                      <FormItem>
                        <FormLabel><TechnicalLabel>Type</TechnicalLabel></FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl><SelectTrigger data-testid="select-fee-type-tab"><SelectValue /></SelectTrigger></FormControl>
                          <SelectContent>
                            <SelectItem value="works_percentage">% Works</SelectItem>
                            <SelectItem value="conception">Conception</SelectItem>
                            <SelectItem value="planning">Planning</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <div className="grid grid-cols-2 gap-4">
                      <FormField control={feeForm.control} name="baseAmountHt" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Base HT</TechnicalLabel></FormLabel>
                          <FormControl><Input {...field} type="number" step="0.01" onBlur={() => recalcFee()} data-testid="input-fee-base-tab" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={feeForm.control} name="feeRate" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Rate (%)</TechnicalLabel></FormLabel>
                          <FormControl><Input {...field} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value || null)} type="number" step="0.01" onBlur={() => recalcFee()} data-testid="input-fee-rate-tab" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    </div>
                    <FormField control={feeForm.control} name="feeAmountHt" render={({ field }) => (
                      <FormItem>
                        <FormLabel><TechnicalLabel>Fee Amount HT</TechnicalLabel></FormLabel>
                        <FormControl><Input {...field} type="number" step="0.01" onBlur={() => recalcFee()} data-testid="input-fee-ht-tab" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={feeForm.control} name="pennylaneRef" render={({ field }) => (
                      <FormItem>
                        <FormLabel><TechnicalLabel>Ref Penny Lane</TechnicalLabel></FormLabel>
                        <FormControl><Input {...field} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value || null)} data-testid="input-fee-pl-tab" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <Button type="submit" className="w-full" disabled={createFeeMutation.isPending} data-testid="button-submit-fee-tab">
                      <span className="text-[9px] font-bold uppercase tracking-widest">
                        {createFeeMutation.isPending ? "Creating..." : "Create Fee"}
                      </span>
                    </Button>
                  </form>
                </Form>
              </DialogContent>
            </Dialog>

            <Dialog open={entryDialogOpen} onOpenChange={setEntryDialogOpen}>
              <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle className="text-[16px] font-black uppercase tracking-tight">
                    {editingEntryId ? "Edit Entry" : "New Entry"}
                  </DialogTitle>
                </DialogHeader>
                <Form {...entryForm}>
                  <form onSubmit={entryForm.handleSubmit((d) => editingEntryId ? updateEntryMutation.mutate({ id: editingEntryId, data: d }) : createEntryMutation.mutate(d))} className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <FormField control={entryForm.control} name="baseHt" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Base HT</TechnicalLabel></FormLabel>
                          <FormControl><Input {...field} type="number" step="0.01" onBlur={() => recalcEntry()} data-testid="input-entry-base-tab" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={entryForm.control} name="feeRate" render={({ field }) => (
                        <FormItem>
                          <FormLabel><TechnicalLabel>Rate (%)</TechnicalLabel></FormLabel>
                          <FormControl><Input {...field} type="number" step="0.01" onBlur={() => recalcEntry()} data-testid="input-entry-rate-tab" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    </div>
                    <FormField control={entryForm.control} name="feeAmount" render={({ field }) => (
                      <FormItem>
                        <FormLabel><TechnicalLabel>Amount</TechnicalLabel></FormLabel>
                        <FormControl><Input {...field} type="number" step="0.01" readOnly data-testid="input-entry-amount-tab" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={entryForm.control} name="pennylaneInvoiceRef" render={({ field }) => (
                      <FormItem>
                        <FormLabel><TechnicalLabel>Penny Lane Invoice Ref</TechnicalLabel></FormLabel>
                        <FormControl><Input {...field} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value || null)} data-testid="input-entry-pl-tab" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={entryForm.control} name="dateInvoiced" render={({ field }) => (
                      <FormItem>
                        <FormLabel><TechnicalLabel>Invoice Date</TechnicalLabel></FormLabel>
                        <FormControl><Input type="date" {...field} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value || null)} data-testid="input-entry-date-tab" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={entryForm.control} name="status" render={({ field }) => (
                      <FormItem>
                        <FormLabel><TechnicalLabel>Status</TechnicalLabel></FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl><SelectTrigger data-testid="select-entry-status-tab"><SelectValue /></SelectTrigger></FormControl>
                          <SelectContent>
                            <SelectItem value="pending">Pending</SelectItem>
                            <SelectItem value="invoiced">Invoiced</SelectItem>
                            <SelectItem value="paid">Paid</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <Button type="submit" className="w-full" disabled={createEntryMutation.isPending || updateEntryMutation.isPending} data-testid="button-submit-entry-tab">
                      <span className="text-[9px] font-bold uppercase tracking-widest">
                        {(createEntryMutation.isPending || updateEntryMutation.isPending) ? "Saving..." : editingEntryId ? "Update" : "Create Entry"}
                      </span>
                    </Button>
                  </form>
                </Form>
              </DialogContent>
            </Dialog>

            <Dialog open={markInvoicedEntryId !== null} onOpenChange={(open) => { if (!open) { setMarkInvoicedEntryId(null); setMarkInvoicedRef(""); } }}>
              <DialogContent className="max-w-sm" data-testid="dialog-mark-invoiced">
                <DialogHeader>
                  <DialogTitle className="text-[14px]">Mark Commission as Invoiced</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 pt-2">
                  <p className="text-[12px] text-muted-foreground">
                    Enter the invoice number from your accounting software (optional — you can add it later).
                  </p>
                  <div>
                    <TechnicalLabel>Accounting Invoice Number</TechnicalLabel>
                    <Input
                      value={markInvoicedRef}
                      onChange={(e) => setMarkInvoicedRef(e.target.value)}
                      placeholder="e.g. FA-2026-001"
                      className="mt-1"
                      data-testid="input-accounting-invoice-ref"
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      className="flex-1"
                      onClick={() => { setMarkInvoicedEntryId(null); setMarkInvoicedRef(""); }}
                      data-testid="button-cancel-mark-invoiced"
                    >
                      <span className="text-[9px] font-bold uppercase tracking-widest">Cancel</span>
                    </Button>
                    <Button
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                      disabled={markInvoicedMutation.isPending}
                      onClick={() => {
                        if (markInvoicedEntryId) {
                          markInvoicedMutation.mutate({
                            entryId: markInvoicedEntryId,
                            pennylaneInvoiceRef: markInvoicedRef.trim() || undefined,
                          });
                        }
                      }}
                      data-testid="button-confirm-mark-invoiced"
                    >
                      <FileCheck size={14} className="mr-1" />
                      <span className="text-[9px] font-bold uppercase tracking-widest">
                        {markInvoicedMutation.isPending ? "Saving..." : "Mark Invoiced"}
                      </span>
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          </TabsContent>

          <TabsContent value="documents">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-1 rounded-full border border-border p-0.5" data-testid="group-doc-filter">
                  <button
                    type="button"
                    onClick={() => setDocFilter("orphans")}
                    className={`px-3 py-1 text-[9px] font-bold uppercase tracking-widest rounded-full transition-colors ${
                      docFilter === "orphans"
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                    data-testid="button-doc-filter-orphans"
                  >
                    Hors devis &amp; factures ({orphanDocCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocFilter("all")}
                    className={`px-3 py-1 text-[9px] font-bold uppercase tracking-widest rounded-full transition-colors ${
                      docFilter === "all"
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                    data-testid="button-doc-filter-all"
                  >
                    Tout afficher ({projectDocuments?.length ?? 0})
                  </button>
                </div>
                <Button onClick={handleFileUpload} disabled={uploadDocMutation.isPending || isArchived} data-testid="button-upload-doc">
                  <Upload size={14} />
                  <span className="text-[9px] font-bold uppercase tracking-widest">
                    {uploadDocMutation.isPending ? "Uploading..." : "Upload Document"}
                  </span>
                </Button>
              </div>
              {docFilter === "orphans" && orphanDocCount === 0 && (projectDocuments?.length ?? 0) > 0 && (
                <p className="text-[10px] text-muted-foreground" data-testid="text-doc-filter-hint">
                  Tous les documents de ce projet sont déjà visibles dans les onglets Devis et Factures. Cliquez sur « Tout afficher » pour les lister ici aussi.
                </p>
              )}
              {visibleDocs.length > 0 ? (
                <div className="space-y-2" data-testid="list-project-docs">
                  {visibleDocs.map((doc) => (
                    <LuxuryCard key={doc.id} className="p-4" data-testid={`card-project-doc-${doc.id}`}>
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/30 flex items-center justify-center flex-shrink-0">
                            <FileText size={14} className="text-blue-600" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[12px] font-semibold text-foreground truncate" data-testid={`text-doc-name-${doc.id}`}>
                              {doc.fileName}
                            </p>
                            <div className="flex items-center gap-2 mt-0.5">
                              {doc.documentType && (
                                <span className="text-[9px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                  {doc.documentType}
                                </span>
                              )}
                              <span className="text-[10px] text-muted-foreground">
                                {doc.sourceEmailDocumentId ? "Auto-extracted" : "Manual upload"}
                              </span>
                              {doc.createdAt && (
                                <span className="text-[10px] text-muted-foreground">
                                  {new Date(doc.createdAt).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" })}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <a href={doc.sourceEmailDocumentId ? `/api/email-documents/${doc.sourceEmailDocumentId}/download` : `/api/documents/${doc.id}/download`} download>
                          <Button variant="ghost" size="icon" className="h-8 w-8" data-testid={`button-download-doc-${doc.id}`}>
                            <Download size={14} />
                          </Button>
                        </a>
                      </div>
                    </LuxuryCard>
                  ))}
                </div>
              ) : (
                <LuxuryCard data-testid="card-empty-docs">
                  <div className="text-center py-8">
                    <FileText size={28} className="mx-auto mb-3 text-muted-foreground" />
                    <p className="text-[12px] text-muted-foreground">No documents for this project yet.</p>
                    <p className="text-[10px] text-muted-foreground mt-1">Upload documents manually or they will appear here when extracted from Gmail.</p>
                  </div>
                </LuxuryCard>
              )}
            </div>
          </TabsContent>

          <TabsContent value="communications">
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                  <div className="text-center">
                    <TechnicalLabel>Sent</TechnicalLabel>
                    <p className="text-[16px] font-semibold text-emerald-600 mt-1" data-testid="text-comms-sent">
                      {projectComms?.filter(c => c.status === "sent").length ?? 0}
                    </p>
                  </div>
                  <div className="text-center">
                    <TechnicalLabel>Queued</TechnicalLabel>
                    <p className="text-[16px] font-semibold text-amber-600 mt-1" data-testid="text-comms-queued">
                      {projectComms?.filter(c => c.status === "queued").length ?? 0}
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  {certificatsList && certificatsList.filter(canSendCertificat).length > 0 && (
                    <div className="flex gap-1">
                      {certificatsList.filter(canSendCertificat).map(cert => (
                        <div key={cert.id} className="flex flex-col items-start gap-1">
                        <ArchitectInvoiceBadge certId={cert.id} />
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => sendCertMutation.mutate(cert.id)}
                          disabled={sendCertMutation.isPending || isArchived}
                          data-testid={`button-send-cert-${cert.id}`}
                        >
                          <Send size={12} />
                          <span className="text-[8px] font-bold uppercase tracking-widest">Send {cert.certificateRef}</span>
                        </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {projectComms && projectComms.length > 0 ? (
                <div className="space-y-3">
                  <h3 className="text-[14px] font-black uppercase tracking-tight text-foreground">
                    Communication History
                  </h3>
                  {projectComms.map((comm) => {
                    const typeIcon = comm.type === "certificat_sent" ? FileCheck :
                      comm.type === "payment_chase" ? Clock : MessageSquare;
                    const TypeIcon = typeIcon;
                    const contextEmailDevisId =
                      comm.type === "devis_signature_context" && comm.status !== "sent"
                        ? parseDevisIdFromContextEmailDedupeKey(comm.dedupeKey)
                        : null;
                    return (
                      <LuxuryCard key={comm.id} className="p-4" data-testid={`card-comm-${comm.id}`}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 flex items-center justify-center flex-shrink-0">
                              <TypeIcon size={14} className="text-indigo-600" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-[12px] font-semibold text-foreground truncate">{comm.subject}</p>
                                <StatusBadge status={comm.status} size="sm" />
                              </div>
                              <p className="text-[10px] text-muted-foreground mt-0.5">
                                To: {comm.recipientName || comm.recipientEmail || "—"}
                                <span className="mx-1">·</span>
                                {comm.sentAt ? new Date(comm.sentAt).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "Not sent"}
                              </p>
                              <span className="text-[9px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 mt-1 inline-block">
                                {comm.type.replace(/_/g, " ")}
                              </span>
                            </div>
                          </div>
                          {contextEmailDevisId !== null ? (
                            <ContextEmailResendButton
                              devisId={contextEmailDevisId}
                              communicationId={comm.id}
                              projectId={comm.projectId}
                            />
                          ) : (comm.status === "draft" || comm.status === "queued" || comm.status === "failed") &&
                            comm.type !== "devis_signature_context" && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => sendCommMutation.mutate(comm.id)}
                              disabled={sendCommMutation.isPending || isArchived}
                              data-testid={`button-send-comm-${comm.id}`}
                            >
                              <Send size={12} />
                              <span className="text-[8px] font-bold uppercase tracking-widest">Send</span>
                            </Button>
                          )}
                        </div>
                      </LuxuryCard>
                    );
                  })}
                </div>
              ) : (
                <LuxuryCard data-testid="card-empty-comms">
                  <div className="text-center py-8">
                    <MessageSquare size={28} className="mx-auto mb-3 text-muted-foreground" />
                    <p className="text-[12px] text-muted-foreground">No communications yet.</p>
                    <p className="text-[10px] text-muted-foreground mt-1">Send Certificats and chase payments from this tab.</p>
                  </div>
                </LuxuryCard>
              )}

              {reminders && reminders.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-[14px] font-black uppercase tracking-tight text-foreground">
                    Payment Reminders
                  </h3>
                  {reminders.map((rem) => (
                    <LuxuryCard key={rem.id} className="p-4" data-testid={`card-reminder-${rem.id}`}>
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/30 flex items-center justify-center flex-shrink-0">
                            <Clock size={14} className="text-amber-600" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-[12px] font-semibold text-foreground capitalize">{rem.reminderType} reminder</p>
                              <StatusBadge status={rem.status} size="sm" />
                            </div>
                            <p className="text-[10px] text-muted-foreground mt-0.5">
                              Scheduled: {rem.scheduledDate}
                              {rem.recipientEmail && <span className="ml-1">· To: {rem.recipientEmail}</span>}
                            </p>
                          </div>
                        </div>
                        {rem.status === "scheduled" && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => cancelReminderMutation.mutate(rem.id)}
                            data-testid={`button-cancel-reminder-${rem.id}`}
                          >
                            <span className="text-[8px] font-bold uppercase tracking-widest text-rose-500">Cancel</span>
                          </Button>
                        )}
                      </div>
                    </LuxuryCard>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </AppLayout>
  );
}
