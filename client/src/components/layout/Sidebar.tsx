import { useEffect, useRef, useState, type RefObject } from "react";
import { useLocation, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import type { OutstandingFeeSummary } from "@shared/fee-description";
import {
  LayoutDashboard,
  FolderOpen,
  Building2,
  TrendingUp,
  FileCheck,
  Coins,
  Settings,
  HelpCircle,
  Search,
  Inbox,
  Database,
  LogOut,
  X,
  Calculator,
  PanelLeftClose,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/use-auth";
import { NotificationBell } from "./NotificationBell";
import { CalculatorDialog } from "@/components/tools/CalculatorDialog";
import { useInboxCounts } from "@/hooks/use-inbox-counts";
import logoPath from "../../../../attached_assets/Generated_Image_February_28__2026_-_3_59PM.jpg-removebg-previe_1772291017667.png";

type NavItem = { path: string; label: string; icon: typeof LayoutDashboard; testId: string; match?: string[] };

// Grouped by what the architect is doing: daily work, money, reference.
// Test ids are explicit so renaming a label never breaks selectors.
const navGroups: { label: string; items: NavItem[] }[] = [
  {
    label: "Work",
    items: [
      { path: "/", label: "Today", icon: LayoutDashboard, testId: "dashboard" },
      { path: "/projets", label: "Projects", icon: FolderOpen, testId: "projects" },
      { path: "/inbox", label: "Inbox", icon: Inbox, testId: "inbox", match: ["/inbox", "/documents", "/communications"] },
    ],
  },
  {
    label: "Money",
    items: [
      { path: "/certificats", label: "Certificats", icon: FileCheck, testId: "certificats" },
      { path: "/honoraires", label: "Honoraires", icon: Coins, testId: "honoraires" },
      { path: "/suivi-financier", label: "Financial Tracking", icon: TrendingUp, testId: "financial-tracking" },
    ],
  },
  {
    label: "Reference",
    items: [
      { path: "/entreprises", label: "Contractors", icon: Building2, testId: "contractors" },
      { path: "/benchmarks", label: "Cost Benchmarks", icon: Database, testId: "cost-benchmarks" },
    ],
  },
];

// Settings closes the Reference section but stays pinned below the tool
// area (the calculator sits "above Settings" by the user's request).
const settingsItem: NavItem = { path: "/settings", label: "Settings", icon: Settings, testId: "settings", match: ["/settings", "/admin/ops"] };

interface SidebarProps {
  desktopCollapsed?: boolean;
  onDesktopCollapse?: () => void;
  collapseMenuRef?: RefObject<HTMLButtonElement>;
  mobileMode?: boolean;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function Sidebar({ desktopCollapsed = false, onDesktopCollapse, collapseMenuRef, mobileMode = false, mobileOpen = false, onMobileClose }: SidebarProps) {
  const [location] = useLocation();
  const sidebarRef = useRef<HTMLElement>(null);
  const calculatorTriggerRef = useRef<HTMLButtonElement>(null);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const calculatorOpenRef = useRef(calculatorOpen);
  calculatorOpenRef.current = calculatorOpen;
  const { user, logout } = useAuth();
  const { data: outstanding } = useQuery<OutstandingFeeSummary>({
    queryKey: ["/api/fees/outstanding"],
    refetchInterval: 60_000,
  });
  const outstandingCount = outstanding?.totalCount ?? 0;
  const inboxCounts = useInboxCounts();
  const hidden = mobileMode ? !mobileOpen : desktopCollapsed;

  const isActive = (item: NavItem) => {
    if (item.path === "/") return location === "/";
    return (item.match ?? [item.path]).some((prefix) => location.startsWith(prefix));
  };

  const renderItem = (item: NavItem) => {
    const active = isActive(item);
    return (
      <Link key={item.path} href={item.path} aria-current={active ? "page" : undefined}>
        <div
          className={cn(
            "flex items-center gap-3 px-6 py-2 cursor-pointer transition-colors relative",
            active
              ? "bg-white/70 border-r-[3px] border-r-red-500"
              : "hover-elevate"
          )}
          data-testid={`link-nav-${item.testId}`}
        >
          <item.icon
            size={16}
            strokeWidth={active ? 2 : 1.5}
            className={cn(
              active ? "text-[#0C0A09]" : "text-[#7E7F83]"
            )}
          />
          <span
            className={cn(
              "text-[12px] uppercase tracking-wide",
              active
                ? "font-bold text-[#0C0A09]"
                : "font-medium text-[#34312D]"
            )}
          >
            {item.label}
          </span>
          {item.path === "/honoraires" && outstandingCount > 0 && (
            <span
              className="ml-auto inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full bg-amber-500 text-white text-[10px] font-bold"
              data-testid="badge-sidebar-outstanding-fees"
              title={`${outstandingCount} outstanding architect fee${outstandingCount === 1 ? "" : "s"}`}
            >
              {outstandingCount}
            </span>
          )}
          {item.path === "/inbox" && inboxCounts.total > 0 && (
            <span
              className="ml-auto inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full bg-amber-500 text-white text-[10px] font-bold"
              data-testid="badge-sidebar-inbox"
              title={`${inboxCounts.documents} document${inboxCounts.documents === 1 ? "" : "s"} and ${inboxCounts.messages} message${inboxCounts.messages === 1 ? "" : "s"} need action`}
            >
              {inboxCounts.total}
            </span>
          )}
        </div>
      </Link>
    );
  };

  useEffect(() => {
    const sidebar = sidebarRef.current;
    if (!sidebar) return;
    sidebar.inert = hidden;
    return () => {
      sidebar.inert = false;
    };
  }, [hidden]);

  useEffect(() => {
    if (!mobileMode || !mobileOpen) return;
    const sidebar = sidebarRef.current;
    if (!sidebar) return;

    const focusableElements = () =>
      Array.from(sidebar.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter((element) => !element.hidden && !element.hasAttribute("disabled") && element.getAttribute("aria-hidden") !== "true");

    const frame = window.requestAnimationFrame(() => {
      if (calculatorOpenRef.current) return;
      const closeButton = sidebar.querySelector<HTMLElement>("[data-testid='button-mobile-nav-close']");
      (closeButton ?? focusableElements()[0])?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (calculatorOpenRef.current || event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onMobileClose?.();
        return;
      }
      if (event.key !== "Tab") return;

      const elements = focusableElements();
      if (elements.length === 0) {
        event.preventDefault();
        sidebar.focus();
        return;
      }
      const first = elements[0];
      const last = elements[elements.length - 1];
      const active = document.activeElement;
      if (!sidebar.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileMode, mobileOpen, onMobileClose]);

  return (
    <aside
      ref={sidebarRef}
      id="app-sidebar"
      className={cn(
        "fixed left-0 top-0 z-50 flex h-dvh w-64 flex-col overflow-y-auto overscroll-contain [&>*]:shrink-0 transition-transform duration-200 ease-out motion-reduce:transition-none",
        desktopCollapsed ? "lg:-translate-x-full" : "lg:translate-x-0",
        mobileOpen ? "translate-x-0" : "-translate-x-full",
      )}
      style={{ backgroundColor: "#DFE1E2" }}
      data-testid="sidebar"
      role={mobileMode ? "dialog" : undefined}
      aria-modal={mobileMode && mobileOpen ? true : undefined}
      aria-label="Main navigation"
      aria-hidden={hidden ? true : undefined}
      tabIndex={mobileMode ? -1 : undefined}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a")) onMobileClose?.();
      }}
    >
      <button
        ref={collapseMenuRef}
        type="button"
        hidden={mobileMode}
        aria-label="Collapse menu"
        title="Collapse menu"
        aria-controls="app-sidebar"
        aria-expanded={true}
        onClick={onDesktopCollapse}
        className="mx-4 mt-3 hidden min-h-9 items-center gap-2 rounded-lg px-2 text-xs text-[#34312D] hover:bg-black/5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:inline-flex"
      >
        <PanelLeftClose size={16} aria-hidden="true" />
        Collapse menu
      </button>
      <button
        type="button"
        aria-label="Close navigation"
        className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#34312D] hover:bg-black/5 lg:hidden"
        onClick={onMobileClose}
        data-testid="button-mobile-nav-close"
      >
        <X size={18} />
      </button>
      <div className="px-6 pt-6 pb-4">
        <Link href="/" data-testid="link-logo-home">
          <div className="cursor-pointer">
            <img
              src={logoPath}
              alt="ArchiTrak"
              className="h-28 w-auto object-contain"
              data-testid="img-logo"
            />
            <p className="text-[8px] font-black uppercase tracking-widest mt-1" style={{ color: "#7E7F83" }}>
              Financial Management
            </p>
          </div>
        </Link>
      </div>

      <nav className="flex-1 py-2" data-testid="nav-main">
        {navGroups.map((group) => (
          <div key={group.label} role="group" aria-labelledby={`nav-group-${group.label.toLowerCase()}`} className="pb-3" data-testid={`nav-group-${group.label.toLowerCase()}`}>
            <p
              id={`nav-group-${group.label.toLowerCase()}`}
              className="px-6 pb-1 pt-1 text-[9px] font-black uppercase tracking-widest text-[#7E7F83]"
            >
              {group.label}
            </p>
            {group.items.map(renderItem)}
          </div>
        ))}
      </nav>

      <div className="px-4 pb-4 pt-3" role="group" aria-label="Outils" data-testid="nav-utilities">
        <div className="grid grid-cols-4 gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                ref={calculatorTriggerRef}
                type="button"
                aria-label="Ouvrir la calculatrice"
                aria-haspopup="dialog"
                aria-expanded={calculatorOpen}
                onClick={() => setCalculatorOpen(true)}
                className="flex h-12 w-full items-center justify-center rounded-xl border border-[#b9eadc] bg-[#e5fbf3] text-[#278d79] shadow-sm transition-colors hover:bg-[#d5f5e9] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#278d79] focus-visible:ring-offset-2"
                data-testid="button-tool-calculator"
              >
                <Calculator size={20} strokeWidth={1.5} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">Calculatrice</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <CalculatorDialog open={calculatorOpen} onOpenChange={setCalculatorOpen} triggerRef={calculatorTriggerRef} />

      <div className="pb-2" data-testid="nav-settings">
        {renderItem(settingsItem)}
      </div>

      <div className="px-4 pb-4">
        <div className="grid grid-cols-3 gap-2" data-testid="nav-tools">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                className={cn(
                  "flex items-center justify-center p-2 rounded-xl transition-colors",
                  "bg-rose-50 dark:bg-rose-950/30",
                )}
                data-testid="button-tool-search"
              >
                <Search size={14} strokeWidth={1.5} className="text-[#34312D]" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span className="text-xs">Search</span>
            </TooltipContent>
          </Tooltip>

          <NotificationBell />

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                className={cn(
                  "flex items-center justify-center p-2 rounded-xl transition-colors",
                  "bg-emerald-50 dark:bg-emerald-950/30",
                )}
                data-testid="button-tool-help"
              >
                <HelpCircle size={14} strokeWidth={1.5} className="text-[#34312D]" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span className="text-xs">Help</span>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      {user && (
        <div className="px-4 pb-4 border-t border-black/5 pt-3" data-testid="sidebar-user">
          <div className="flex items-center gap-2.5">
            {user.profileImageUrl ? (
              <img
                src={user.profileImageUrl}
                alt=""
                className="w-7 h-7 rounded-full object-cover flex-shrink-0"
                data-testid="img-user-avatar"
              />
            ) : (
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-white flex-shrink-0"
                style={{ backgroundColor: "#0B2545" }}
              >
                {(user.firstName?.[0] || user.email[0]).toUpperCase()}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-semibold text-[#34312D] truncate" data-testid="text-user-name">
                {user.firstName && user.lastName
                  ? `${user.firstName} ${user.lastName}`
                  : user.email}
              </p>
              <p className="text-[9px] text-[#7E7F83] truncate" data-testid="text-user-email">
                {user.email}
              </p>
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={logout}
                  className="p-1.5 rounded-lg hover:bg-black/5 transition-colors flex-shrink-0"
                  data-testid="button-logout"
                >
                  <LogOut size={13} strokeWidth={1.5} className="text-[#7E7F83]" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">
                <span className="text-xs">Sign out</span>
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
      )}
    </aside>
  );
}
