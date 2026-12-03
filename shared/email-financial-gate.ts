/**
 * Content-only email admission for the document inbox (backstop).
 *
 * v5 — owner rules: only four kinds of document are relevant (Devis,
 * Facture, Situation, Honoraires) and each must name exactly one live
 * project's client or project name inside the PDF. Everything else is
 * dropped silently. Type priority: Situation > Honoraires > Facture > Devis
 * (an invoice quoting "Devis n°" is a Facture; a situation headed
 * "Facture" is a Situation). Sender identity deliberately is not an input.
 */
export const EMAIL_FINANCIAL_GATE_VERSION = 5;
export interface FinancialProject {
  id: number;
  name: string;
  clientName: string;
  code?: string | null;
  archivedAt?: Date | string | null;
  status?: string;
}
/** The four inbox kinds admitted by the current gate. */
export type InboxKind = "devis" | "facture" | "situation" | "honoraires";
export const INBOX_KIND_LABELS: Record<InboxKind, string> = {
  devis: "Devis",
  facture: "Facture",
  situation: "Situation",
  honoraires: "Honoraires",
};
export function isInboxKind(value: unknown): value is InboxKind {
  return value === "devis" || value === "facture" || value === "situation" || value === "honoraires";
}
/** Legacy kinds remain readable on historical rows written by gate v1–v4. */
export type FinancialKind = InboxKind | "quotation" | "invoice" | "credit_note" | "avenant" | "commande" | "final_account" | "payment_confirmation";
export interface FinancialDecision {
  version: number;
  /** v5 only produces eligible / financial_excluded / archived_project_candidate / financial_unreadable. */
  status: "eligible" | "financial_excluded" | "financial_identity_review" | "archived_project_candidate" | "financial_unreadable";
  reason: string;
  projectId: number | null;
  kind: FinancialKind | null;
  heading: string | null;
  identitySource: "pdf" | "email" | null;
  financialMarkers: string[];
  financialAmountLines: string[];
}
export function normalizeFinancialText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
}
const hasPhrase = (text: string, phrase: string) => {
  const p = normalizeFinancialText(phrase);
  return p.length > 0 && ` ${normalizeFinancialText(text)} `.includes(` ${p} `);
};
// Client names have no structured first/last-name fields. Try each split into
// two intact groups so surname-first forms also support compound names. Require
// the complete contiguous name, never a surname alone or scattered tokens.
function clientNameForms(name: string): string[] {
  const words = normalizeFinancialText(name).split(" ").filter(Boolean);
  return words.map((_, split) => [...words.slice(split), ...words.slice(0, split)].join(" "));
}
const hasClientName = (text: string, name: string) =>
  clientNameForms(name).some(form => hasPhrase(text, form));
const sameClientName = (a: string, b: string) =>
  clientNameForms(a).includes(normalizeFinancialText(b));

// Heading tests run on one normalised layout segment (a line, or a column
// of a layout-preserving line). They are anchored at the segment start so a
// sentence that merely mentions a document ("suivant devis n° 12") is not a
// heading — except for the whole-word Devis rule, which is deliberately loose.
const SITUATION_HEADING = /^(?:situation(?: de travaux| de paiement| mensuelle| n| no| numero)?|etat de situation|facture de situation)(?: |$)/;
const FEE_INVOICE_HEADING = /^(?:facture d honoraires|note d honoraires|honoraires de maitrise d (?:oeuvre|uvre)|honoraires d architecte)(?: |$)/;
const PAYMENT_HEADING = /^(?:avis de virement|confirmation de paiement|confirmation de virement|recu de paiement|releve de virement|accuse de reception de paiement|ordre de virement|virement|paiement effectue|paiement recu|transfer confirmation|payment confirmation)(?: |$)/;
const INVOICE_HEADING = /^(?:facture|invoice)(?: |$)/;
const EXCLUDED_INVOICE_HEADING = /^(?:facture d avoir|facture avoir)(?: |$)/;
// Our own outbound documents echoed back, signature requests and orders are
// never inbox material, wherever they appear as a heading.
const ALWAYS_EXCLUDED_HEADING = /^(?:certificat de paiement|certificat pour paiement|payment certificate|certificate of payment|demande de signature|electronic signature request|signature request)(?: |$)/;
// Titles that disqualify the document only when they come before its first
// admitted heading (a quotation may legitimately price a "Plan ..." line).
const NONFINANCIAL_HEADING = /^(?:plans?|fiche technique|fiche produit|details? techniques?|catalogue|notice technique|notice de pose|documentation technique|bon de commande|commande|avenant|avoir|decompte general definitif|dgd|proces verbal|pv de reception)(?: |$)/;

function identity(text: string, projects: FinancialProject[]) {
  const exactProjects = projects.filter(p => hasPhrase(text, p.name));
  const named = projects.filter(p => hasPhrase(text, p.name) || hasClientName(text, p.clientName));
  // Explicit unknown/conflicting client or project labels cannot be replaced by email context.
  const labels = text.split(/\r?\n/).map(l => l.match(/^\s*(?:client|ma[iî]tre d['’]ouvrage|projet|chantier|op[eé]ration)\s*:\s*(.+)$/i)?.[1])
    .filter((s): s is string => !!s?.trim());
  const invalidLabel = labels.some(label => !projects.some(p => hasPhrase(label, p.name) || hasClientName(label, p.clientName)));
  const codes = text.split(/\r?\n/).map(l => l.match(/^\s*(?:r[eé]f(?:[eé]rence)?\.?\s*(?:projet|chantier)|code\s*(?:projet|chantier|op[eé]ration))\s*:\s*(.+)$/i)?.[1])
    .filter((s): s is string => !!s);
  const codeMatches = codes.length ? projects.filter(p => p.code && codes.every(c => normalizeFinancialText(c) === normalizeFinancialText(p.code!))) : [];
  if (codes.length && (codeMatches.length !== 1 || !named.some(p => p.id === codeMatches[0].id)
    || exactProjects.some(p => p.id !== codeMatches[0].id && normalizeFinancialText(p.name) !== normalizeFinancialText(p.clientName)))) {
    return { matches: named, conflict: true };
  }
  // A code can disambiguate identical client names, not contradictory named clients.
  if (codeMatches.length === 1 && named.every(p => sameClientName(p.clientName, codeMatches[0].clientName))) {
    return { matches: codeMatches, conflict: invalidLabel };
  }
  // The exact project name disambiguates a shared client, but never another
  // explicitly named project or a conflicting client identity.
  if (exactProjects.length === 1 && named.every(p =>
    sameClientName(p.clientName, exactProjects[0].clientName))) {
    return { matches: exactProjects, conflict: invalidLabel };
  }
  return { matches: named, conflict: invalidLabel };
}

/** Classify the document into one of the four inbox kinds, or null. */
export function classifyInboxKind(text: string): { kind: InboxKind | null; heading: string | null; reason: string } {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  // Layout-preserving text often places the title to the right of company details.
  const segments = lines.flatMap(line => line.split(/\t+| {3,}/).map(part => part.trim()).filter(Boolean))
    .filter(segment => !/@|https?:\/\/|www\./i.test(segment));
  const normalized = segments.map(segment => normalizeFinancialText(segment).replace(/^(?:document|objet) /, ""));
  const find = (re: RegExp) => normalized.findIndex(s => re.test(s));

  const always = find(ALWAYS_EXCLUDED_HEADING);
  if (always >= 0) {
    return { kind: null, heading: segments[always].slice(0, 240), reason: "Payment certificate or signature request (our own outbound document); ignored." };
  }
  const situation = find(SITUATION_HEADING);
  const fee = find(FEE_INVOICE_HEADING);
  const payment = find(PAYMENT_HEADING);
  const invoice = normalized.findIndex(s => INVOICE_HEADING.test(s) && !EXCLUDED_INVOICE_HEADING.test(s) && !FEE_INVOICE_HEADING.test(s));
  const devis = normalized.findIndex(s => /(?:^| )devis(?: |$)/.test(s));
  const mentionsFees = hasPhrase(text, "honoraires");
  const feePayment = payment >= 0 && mentionsFees ? payment : -1;
  const feeInvoice = fee >= 0 ? fee : invoice >= 0 && mentionsFees && situation < 0 ? invoice : -1;

  const admitted = [situation, feeInvoice, feePayment, invoice, devis].filter(i => i >= 0);
  const firstAdmitted = admitted.length ? Math.min(...admitted) : -1;
  const nonfinancial = find(NONFINANCIAL_HEADING);
  // A generic payment notice (no fee wording) is itself a disqualifying title.
  const firstDisqualifying = [nonfinancial, feePayment < 0 ? payment : -1].filter(i => i >= 0);
  const disqualify = firstDisqualifying.length ? Math.min(...firstDisqualifying) : -1;
  if (disqualify >= 0 && (firstAdmitted < 0 || disqualify < firstAdmitted)) {
    return { kind: null, heading: segments[disqualify].slice(0, 240), reason: "Not a Devis, Facture, Situation or Honoraires document (order form, plan, product sheet, avenant, credit note or generic payment notice); ignored." };
  }
  if (situation >= 0) return { kind: "situation", heading: segments[situation].slice(0, 240), reason: "Situation" };
  if (feeInvoice >= 0) return { kind: "honoraires", heading: segments[feeInvoice].slice(0, 240), reason: "Architect fee invoice" };
  if (feePayment >= 0) return { kind: "honoraires", heading: segments[feePayment].slice(0, 240), reason: "Architect fee payment confirmation" };
  if (invoice >= 0) return { kind: "facture", heading: segments[invoice].slice(0, 240), reason: "Facture" };
  if (devis >= 0) return { kind: "devis", heading: segments[devis].slice(0, 240), reason: "Devis" };
  return { kind: null, heading: null, reason: "No Devis, Facture, Situation or Honoraires heading in the PDF; ignored." };
}

export function evaluateFinancialPdf(text: string, _emailText: string, projects: FinancialProject[]): FinancialDecision {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const markerPatterns: Array<[string, RegExp]> = [
    ["HT", /\b(?:h\s*\.?\s*t\.?|hors taxes)\b/i],
    ["TTC", /\b(?:t\s*\.?\s*t\s*\.?\s*c\.?|toutes taxes comprises)\b/i],
    ["TVA", /\b(?:t\s*\.?\s*v\s*\.?\s*a\.?|taxe sur la valeur ajoutee)\b/i],
  ];
  const normalizedAccent = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const markers = markerPatterns.filter(([, re]) => re.test(normalizedAccent)).map(([label]) => label);
  const amountLines = lines.filter(l => /\d/.test(l) && markerPatterns.some(([, re]) => re.test(l.normalize("NFD").replace(/[\u0300-\u036f]/g, "")))).slice(0, 12);
  const result: FinancialDecision = {
    version: EMAIL_FINANCIAL_GATE_VERSION, status: "financial_excluded", reason: "",
    projectId: null, kind: null, heading: null, identitySource: null,
    financialMarkers: markers, financialAmountLines: amountLines,
  };
  if (text.replace(/\s/g, "").length < 15) return { ...result, status: "financial_unreadable", reason: "PDF text could not be read reliably." };
  const classified = classifyInboxKind(text);
  result.heading = classified.heading;
  if (!classified.kind) return { ...result, reason: classified.reason };
  result.kind = classified.kind;
  // Email context is retained for audit, never used to admit an attachment.
  const chosen = identity(text, projects);
  result.identitySource = chosen.matches.length || chosen.conflict ? "pdf" : null;
  if (chosen.matches.length === 0) {
    return { ...result, reason: "No live client or project name inside the PDF; ignored." };
  }
  if (chosen.conflict || chosen.matches.length !== 1) {
    return { ...result, reason: "The PDF names several or conflicting clients/projects; ignored. Upload it inside the right devis instead." };
  }
  const project = chosen.matches[0];
  if (project.archivedAt || (project.status != null && project.status !== "active")) {
    return { ...result, status: "archived_project_candidate", reason: "The named project is no longer active; ignored." };
  }
  return { ...result, status: "eligible", projectId: project.id,
    reason: `${INBOX_KIND_LABELS[classified.kind]} naming "${hasPhrase(text, project.name) ? project.name : project.clientName}" → project "${project.name}".` };
}

/** Map a decision kind (current or legacy) onto the four inbox kinds. */
export function inboxKindOf(kind: unknown): InboxKind | null {
  if (isInboxKind(kind)) return kind;
  if (kind === "quotation") return "devis";
  if (kind === "invoice" || kind === "acompte") return "facture";
  if (kind === "architect_fee_invoice") return "honoraires";
  return null;
}

export function discardIrrelevantFinancialDecision(decision: FinancialDecision): boolean {
  return decision.status !== "eligible";
}

export const FINANCIAL_PARKED_STATUSES = new Set([
  "financial_excluded", "financial_identity_review", "financial_unreadable",
  "unmatched_sender", "low_relevance", "archived_project_candidate",
]);
export interface FinancialEmailEvidence {
  extractionStatus: string;
  extractedData?: unknown;
  devisId?: number | null;
  invoiceId?: number | null;
}
export function emailHasFinancialAdmission(doc: FinancialEmailEvidence): boolean {
  const data = doc.extractedData as { financialTriage?: { decision?: Partial<FinancialDecision> } } | null;
  const decision = data?.financialTriage?.decision;
  return !!doc.devisId || !!doc.invoiceId ||
    (decision?.status === "eligible" && decision.identitySource === "pdf" && !!decision.projectId && !!decision.kind);
}
export function emailNeedsAttention(doc: FinancialEmailEvidence): boolean {
  return emailHasFinancialAdmission(doc) && ["pending", "needs_review", "failed"].includes(doc.extractionStatus);
}
export function emailVisibleByDefault(doc: FinancialEmailEvidence): boolean {
  return emailHasFinancialAdmission(doc) && doc.extractionStatus !== "skipped"
    && !FINANCIAL_PARKED_STATUSES.has(doc.extractionStatus);
}
