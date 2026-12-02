/**
 * Project page tabs, grouped by stage of the job. Each primary tab hosts one
 * or more of the original screens ("sub-views"); the sub-view ids are the
 * historical `?tab=` values, so every old address and email deep link keeps
 * resolving through this one mapping.
 */
export const PROJECT_PRIMARY_TABS = ["overview", "inbox", "quotations", "payments", "fees"] as const;
export type ProjectPrimaryTab = typeof PROJECT_PRIMARY_TABS[number];

export const PROJECT_SUB_VIEWS = {
  overview: ["resume"],
  inbox: ["intake", "review", "documents", "communications"],
  quotations: ["devis", "lots", "marche", "planning-envelope"],
  payments: ["factures", "certificats"],
  fees: ["honoraires"],
} as const satisfies Record<ProjectPrimaryTab, readonly string[]>;

export type ProjectSubView = typeof PROJECT_SUB_VIEWS[ProjectPrimaryTab][number];

const SUB_VIEW_TO_PRIMARY = new Map<string, ProjectPrimaryTab>(
  PROJECT_PRIMARY_TABS.flatMap((primary) => PROJECT_SUB_VIEWS[primary].map((sub) => [sub, primary] as const)),
);

export function isProjectPrimaryTab(value: string | null | undefined): value is ProjectPrimaryTab {
  return !!value && (PROJECT_PRIMARY_TABS as readonly string[]).includes(value);
}

export function isProjectSubView(value: string | null | undefined): value is ProjectSubView {
  return !!value && SUB_VIEW_TO_PRIMARY.has(value);
}

export function primaryTabOf(sub: ProjectSubView): ProjectPrimaryTab {
  return SUB_VIEW_TO_PRIMARY.get(sub) ?? "overview";
}

export function defaultSubView(primary: ProjectPrimaryTab): ProjectSubView {
  return PROJECT_SUB_VIEWS[primary][0];
}

/** Sub-views shown for a primary tab, honouring today's visibility rules. */
export function visibleSubViews(
  primary: ProjectPrimaryTab,
  visibility: { hasMarche: boolean; hasDocuments: boolean },
): ProjectSubView[] {
  return PROJECT_SUB_VIEWS[primary].filter((sub) => {
    if (sub === "marche") return visibility.hasMarche;
    if (sub === "documents") return visibility.hasDocuments;
    return true;
  });
}

/**
 * Resolve the screen to show from the address. Accepted forms:
 * - new: `?tab=<primary>&view=<sub>` (or `?tab=<primary>` → its main view);
 * - old: `?tab=<sub>` (e.g. tab=devis, tab=factures, tab=intake);
 * - `?devis=<id>` / `?invoice=<id>` without a tab → Devis / Factures.
 * Unknown values fall back to the Overview.
 */
export function resolveProjectSubView(params: URLSearchParams): ProjectSubView {
  const tab = params.get("tab");
  const view = params.get("view");
  if (isProjectPrimaryTab(tab)) {
    if (isProjectSubView(view) && primaryTabOf(view) === tab) return view;
    return defaultSubView(tab);
  }
  if (isProjectSubView(tab)) return tab;
  if (positiveId(params.get("devis"))) return "devis";
  if (positiveId(params.get("invoice"))) return "factures";
  return "resume";
}

/** Canonical address search for a sub-view, keeping unrelated parameters. */
export function projectTabSearch(sub: ProjectSubView, current: URLSearchParams): string {
  const next = new URLSearchParams(current);
  const primary = primaryTabOf(sub);
  next.delete("tab");
  next.delete("view");
  if (primary !== "overview" || Array.from(next.keys()).length > 0) {
    // Overview needs an explicit tab when other parameters remain (e.g. a
    // `devis=` deep link would otherwise reopen the Devis view).
    next.set("tab", primary);
    if (PROJECT_SUB_VIEWS[primary].length > 1) next.set("view", sub);
  }
  const text = next.toString();
  return text ? `?${text}` : "";
}

function positiveId(raw: string | null): boolean {
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 0;
}
