import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  Award,
  BarChart3,
  ChevronRight,
  Coins,
  FileCheck,
  FileText,
  Inbox,
  Layers,
  MessageSquare,
  Paperclip,
  Receipt,
  ScrollText,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  PROJECT_PRIMARY_TABS,
  primaryTabOf,
  visibleSubViews,
  type ProjectPrimaryTab,
  type ProjectSubView,
} from "@/pages/project-tabs";

const PRIMARY_META: Record<ProjectPrimaryTab, { label: string; icon: LucideIcon }> = {
  overview: { label: "Overview", icon: BarChart3 },
  inbox: { label: "Inbox", icon: Inbox },
  quotations: { label: "Quotations", icon: FileText },
  payments: { label: "Invoicing", icon: Wallet },
  fees: { label: "Fees", icon: Coins },
};

const SUB_META: Record<ProjectSubView, { label: string; icon: LucideIcon }> = {
  resume: { label: "Financial Summary", icon: BarChart3 },
  intake: { label: "Intake", icon: Inbox },
  review: { label: "Review", icon: AlertTriangle },
  documents: { label: "Pièces jointes", icon: Paperclip },
  communications: { label: "Communications", icon: MessageSquare },
  devis: { label: "Devis", icon: FileText },
  lots: { label: "Lots", icon: Layers },
  marche: { label: "Marché", icon: ScrollText },
  "planning-envelope": { label: "Planning Envelope", icon: FileCheck },
  factures: { label: "Factures", icon: Receipt },
  certificats: { label: "Certificats", icon: Award },
  honoraires: { label: "Honoraires", icon: Coins },
};

export interface ProjectStageCounts {
  review: number;
  documents: number;
  communications: number;
  communicationsNeedingAction: number;
}

interface ProjectStageTabsProps {
  active: ProjectSubView;
  onSelect: (target: ProjectPrimaryTab | ProjectSubView) => void;
  visibility: { hasMarche: boolean; hasDocuments: boolean };
  counts: ProjectStageCounts;
}

/** Badge shown on each sub-view (the same figures the old tabs showed). */
function subViewCount(sub: ProjectSubView, counts: ProjectStageCounts): number {
  if (sub === "review") return counts.review;
  if (sub === "documents") return counts.documents;
  if (sub === "communications") return counts.communications;
  return 0;
}

/**
 * Five tabs that follow the order of the work, each hosting the original
 * screens as sub-views. Sub-view buttons keep the historical `tab-<id>`
 * test ids; primary tabs use `tab-<primary>`.
 */
export function ProjectStageTabs({ active, onSelect, visibility, counts }: ProjectStageTabsProps) {
  const activePrimary = primaryTabOf(active);
  const subViews = visibleSubViews(activePrimary, visibility);
  // The Inbox total counts what needs action, not the full message history.
  const inboxTotal =
    counts.review
    + (visibility.hasDocuments ? counts.documents : 0)
    + counts.communicationsNeedingAction;

  return (
    <div className="space-y-2">
      <div
        role="tablist"
        aria-label="Project sections"
        className="flex h-auto min-h-10 w-full flex-nowrap items-center justify-start gap-1 overflow-x-auto rounded-md bg-muted p-1 text-muted-foreground"
        data-testid="tabs-project-stages"
      >
        {PROJECT_PRIMARY_TABS.map((primary) => {
          const meta = PRIMARY_META[primary];
          const selected = primary === activePrimary;
          return (
            <button
              key={primary}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onSelect(primary)}
              className={cn(
                "inline-flex shrink-0 items-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                selected ? "bg-background text-foreground shadow-sm" : "hover:text-foreground",
              )}
              data-testid={`tab-${primary}`}
            >
              <meta.icon size={12} className="mr-1" aria-hidden="true" />
              {meta.label}
              {primary === "inbox" && inboxTotal > 0 && (
                <span
                  className="ml-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white"
                  data-testid="badge-tab-inbox"
                  title={`${inboxTotal} item${inboxTotal === 1 ? "" : "s"} need${inboxTotal === 1 ? "s" : ""} action`}
                >
                  {inboxTotal}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {subViews.length > 1 && (
        <div
          role="tablist"
          aria-label={`${PRIMARY_META[activePrimary].label} views`}
          className="flex flex-nowrap items-center gap-1 overflow-x-auto"
          data-testid={`subtabs-${activePrimary}`}
        >
          {subViews.map((sub) => {
            const meta = SUB_META[sub];
            const selected = sub === active;
            const count = subViewCount(sub, counts);
            return (
              <button
                key={sub}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onSelect(sub)}
                className={cn(
                  "inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-3 py-1 text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "border-foreground bg-foreground text-background font-medium"
                    : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
                data-testid={`tab-${sub}`}
              >
                <meta.icon size={11} className="mr-1" aria-hidden="true" />
                {meta.label}
                {count > 0 ? ` (${count})` : ""}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface NeedsAttentionItem {
  view: ProjectSubView;
  label: string;
  count: number;
}

/** Compact strip of counts the page already loads, each linking to its view. */
export function ProjectNeedsAttentionStrip({
  items,
  onSelect,
}: {
  items: NeedsAttentionItem[];
  onSelect: (view: ProjectSubView) => void;
}) {
  const pending = items.filter((item) => item.count > 0);
  return (
    <div
      className={cn(
        "mb-6 flex flex-wrap items-center gap-2 rounded-lg border px-4 py-2.5 text-xs",
        pending.length > 0
          ? "border-amber-300 bg-amber-50/70 dark:border-amber-700 dark:bg-amber-950/30"
          : "border-border bg-muted/40",
      )}
      role="region"
      aria-label="Needs attention"
      data-testid="strip-needs-attention"
    >
      <span className="font-semibold uppercase tracking-wide text-[10px] text-muted-foreground">Needs attention</span>
      {pending.length === 0 ? (
        <span className="text-muted-foreground" data-testid="text-needs-attention-clear">Nothing waiting on this project.</span>
      ) : (
        pending.map((item) => (
          <button
            key={item.view}
            type="button"
            onClick={() => onSelect(item.view)}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-background px-3 py-1 font-medium text-amber-900 transition-colors hover:bg-amber-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-amber-500 dark:text-amber-200 dark:hover:bg-amber-900/40"
            data-testid={`link-needs-attention-${item.view}`}
          >
            <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white">
              {item.count}
            </span>
            {item.label}
            <ChevronRight size={12} aria-hidden="true" />
          </button>
        ))
      )}
    </div>
  );
}
