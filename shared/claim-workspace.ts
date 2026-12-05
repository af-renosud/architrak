/**
 * Claim workspace wire types: one screen per request for money, stepping
 * Check → Certificate → Issue & send. Money is never computed here; the
 * workspace shows the figures the existing services already own.
 */
import { z } from "zod";
import type { PaymentClaim, PaymentClaimGroup } from "./payment-claims";

export const CLAIM_KEY_PATTERN = /^(invoice|situation|deposit):([1-9]\d*)$/;

export type ClaimKeyParts = { source: "invoice" | "situation" | "deposit"; id: number };

export function parseClaimKey(key: string): ClaimKeyParts | null {
  const m = CLAIM_KEY_PATTERN.exec(key);
  if (!m) return null;
  const id = Number(m[2]);
  if (!Number.isSafeInteger(id)) return null;
  return { source: m[1] as ClaimKeyParts["source"], id };
}

/** Situation step after its lines are confirmed (docs/payment-workflow-audit.md). */
export const situationInvoiceChoiceSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("situation_is_invoice") }).strict(),
  z.object({ mode: z.literal("link"), invoiceId: z.number().int().positive() }).strict(),
  z.object({ mode: z.literal("later") }).strict(),
]);
export type SituationInvoiceChoice = z.infer<typeof situationInvoiceChoiceSchema>;

export const claimCheckedBodySchema = z.object({
  /** Version the architect reviewed; refused with 409 when the claim changed since. */
  version: z.string().length(64),
  /** Required to go ahead while contractor questions on this claim are unresolved. */
  proceedReason: z.string().trim().min(10).max(2000).optional(),
  /** Invoice draft corrections, exactly as the invoice confirm accepts them. */
  invoice: z.object({
    amountHt: z.number().finite().nonnegative().optional(),
    amountTtc: z.number().finite().nonnegative().optional(),
    invoiceNumber: z.string().trim().min(1).optional(),
    dateIssued: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    manualReviewConfirmed: z.literal(true).optional(),
  }).strict().optional(),
  /** Situation lines still "unchecked" that the architect accepts as approved (pre-ticked matches). */
  acceptLineIds: z.array(z.number().int().positive()).max(1000).optional(),
  invoiceChoice: situationInvoiceChoiceSchema.optional(),
}).strict();
export type ClaimCheckedBody = z.infer<typeof claimCheckedBodySchema>;

export const claimQuestionBodySchema = z.object({
  query: z.string().trim().min(1).max(10000),
  /** Situation claims only: the situation line the question is about. */
  situationLineId: z.number().int().positive().optional(),
}).strict();

export interface ClaimWorkspaceInvoice {
  id: number;
  invoiceNumber: string;
  status: string;
  amountHt: string;
  tvaAmount: string;
  amountTtc: string;
  dateIssued: string | null;
  manualIntakeReviewRequired: boolean;
  aiConfidence: number | null;
  validationWarnings: Array<{ field: string; severity: string; message: string }>;
  aiExtractedData: unknown;
  hasPdf: boolean;
}

export interface ClaimWorkspaceSituation {
  id: number;
  situationNumber: number;
  status: string;
  invoiceId: number | null;
  cumulativeHt: string;
  previousHt: string;
  netHt: string;
  netToPayTtc: string;
  hasSource: boolean;
  sourceFileName: string | null;
}

export interface ClaimWorkspaceResponse {
  key: string;
  /**
   * Key the "To certify" list uses for the same record. Differs once a
   * deposit invoice is linked (deposit:<devis>) or a situation gets its
   * invoice (invoice:<id>); the page follows it.
   */
  canonicalKey: string;
  /**
   * No-invoice deposit whose amount has not yet been explicitly checked
   * against the version on screen. Certification waits for that check.
   */
  depositCheckPending: boolean;
  /** Null once the claim is certified (it leaves "To certify"). */
  claim: PaymentClaim | null;
  group: PaymentClaimGroup | null;
  project: { id: number; name: string; archived: boolean };
  devis: { id: number; label: string; contractorId: number; contractorName: string; contractorEmail: string | null };
  invoice: ClaimWorkspaceInvoice | null;
  situation: ClaimWorkspaceSituation | null;
  /** Invoices on the devis a confirmed situation could be linked to. */
  linkableInvoices: Array<{ id: number; invoiceNumber: string; amountHt: string; status: string }>;
  deposit: { state: string | null; amountHt: string | null } | null;
  pdf: { url: string; downloadUrl: string; name: string } | null;
  /** Architect fee this claim will add when approved (devis override, else project rate). */
  fee: { ratePercent: string; baseHt: string; amountHt: string } | null;
  openQuestions: number;
  /** Live certificate already holding this claim, if any. */
  /**
   * `delivered` is true once a certificat_sent email with recipient and date
   * exists; the status alone never proves the client received it.
   */
  certificat: { id: number; reference: string | null; status: string; track: string; delivered: boolean } | null;
  /**
   * Same rule the certificate send applies to contractor-works certificates
   * (empty for supplier certificates and before a certificate exists): every live Devis of this contractor on the project needs a lot and an
   * English works description. Listed so they can be fixed in place.
   */
  sendBlockers: Array<{ devisId: number; devisCode: string; missingLot: boolean; missingEnglish: boolean }>;
  /**
   * Deposit claims read from an invoice: whether that invoice is the Devis's
   * linked deposit invoice. The deposit certificate certifies the linked one.
   */
  depositLink: { status: "linked" | "can_link" | "other_linked"; linkedInvoiceId: number | null } | null;
  /** Why contractor questions cannot be sent for this claim, if they cannot. */
  questionsBlocked: string | null;
  version: string;
}

export interface ClaimCheckedResponse {
  steps: string[];
  invoiceId: number | null;
  workspace: ClaimWorkspaceResponse;
}
