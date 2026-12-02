import { useEffect, useState } from "react";
import { Mail, MessageSquare } from "lucide-react";
import { useLocation } from "wouter";
import { AppLayout } from "@/components/layout/AppLayout";
import { useInboxCounts } from "@/hooks/use-inbox-counts";
import { cn } from "@/lib/utils";
import EmailDocuments from "@/pages/email-documents";
import Communications from "@/pages/communications";

export type InboxView = "documents" | "messages";

export const INBOX_VIEW_STORAGE_KEY = "architrak:inbox-view";

function isInboxView(value: string | null): value is InboxView {
  return value === "documents" || value === "messages";
}

function readStoredView(): InboxView | null {
  try {
    const stored = window.localStorage.getItem(INBOX_VIEW_STORAGE_KEY);
    return isInboxView(stored) ? stored : null;
  } catch {
    return null;
  }
}

/** Initial view: explicit ?view= wins, then the last view used, then Documents. */
function resolveInitialView(): InboxView {
  const param = new URLSearchParams(window.location.search).get("view");
  if (isInboxView(param)) return param;
  return readStoredView() ?? "documents";
}

/** Build the Inbox address for a view, keeping any other query parameters. */
export function inboxHref(view: InboxView, search = ""): string {
  const params = new URLSearchParams(search);
  params.delete("view");
  const rest = params.toString();
  return `/inbox?view=${view}${rest ? `&${rest}` : ""}`;
}

const VIEWS: { id: InboxView; label: string; icon: typeof Mail }[] = [
  { id: "documents", label: "Documents", icon: Mail },
  { id: "messages", label: "Messages", icon: MessageSquare },
];

/**
 * One Inbox for everything that arrives by email: the existing Documents
 * (emailed quotations/invoices) and Messages (communication hub) screens,
 * hosted unchanged as two switchable views.
 */
export default function InboxPage() {
  const [view, setView] = useState<InboxView>(resolveInitialView);
  const counts = useInboxCounts();

  useEffect(() => {
    try {
      window.localStorage.setItem(INBOX_VIEW_STORAGE_KEY, view);
    } catch {
      // Blocked storage only loses the remembered view.
    }
    // Keep the address shareable and reload-safe for the visible view.
    const url = new URL(window.location.href);
    if (url.searchParams.get("view") !== view) {
      url.searchParams.set("view", view);
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
  }, [view]);

  const switchView = (next: InboxView) => {
    if (next === view) return;
    // Filters belong to the view they were set on; start the other view clean.
    window.history.replaceState(window.history.state, "", `/inbox?view=${next}`);
    setView(next);
  };

  return (
    <AppLayout>
      <div className="space-y-6">
        <div
          role="tablist"
          aria-label="Inbox views"
          className="inline-flex items-center gap-1 rounded-xl border border-border bg-muted/40 p-1"
          data-testid="inbox-view-switch"
        >
          {VIEWS.map((item) => {
            const active = item.id === view;
            const count = item.id === "documents" ? counts.documents : counts.messages;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchView(item.id)}
                className={cn(
                  "inline-flex min-h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold uppercase tracking-wide transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
                data-testid={`tab-inbox-${item.id}`}
              >
                <item.icon size={14} aria-hidden="true" />
                {item.label}
                {count > 0 && (
                  <span
                    className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white"
                    data-testid={`badge-inbox-${item.id}`}
                    title={`${count} item${count === 1 ? "" : "s"} need${count === 1 ? "s" : ""} action`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div role="tabpanel" data-testid={`inbox-view-${view}`}>
          {view === "documents" ? <EmailDocuments /> : <Communications />}
        </div>
      </div>
    </AppLayout>
  );
}

/** Old addresses keep working: forward to the matching Inbox view, query string intact. */
export function InboxRedirect({ view }: { view: InboxView }) {
  const [, navigate] = useLocation();
  useEffect(() => {
    navigate(`${inboxHref(view, window.location.search)}${window.location.hash}`, { replace: true });
  }, [navigate, view]);
  return null;
}
