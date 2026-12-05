import { describe, expect, it } from "vitest";
import type { ClaimWorkspaceResponse } from "@shared/claim-workspace";
import { claimCheckedBodySchema, parseClaimKey } from "@shared/claim-workspace";
import type { SituationReviewLine } from "@/components/devis/SituationsSection";
import { checkIssues, claimLink, initialPreTicked, isMatchingLine, workspaceStep } from "../claim-check-model";

function line(over: Partial<SituationReviewLine> = {}): SituationReviewLine {
  return {
    id: 1, devisLineItemId: 11, lineNumber: 1, description: "Maçonnerie", totalHt: "1000.00",
    previousPercent: 20, claimedPercent: 50, approvedPercent: 50, cumulativeAmount: "500.00",
    previousAmount: "200.00", netAmount: "300.00", documentPercent: null,
    documentAmount: null, checkStatus: "unchecked", checkNotes: null, flags: [],
    ...over,
  };
}

function ws(over: Partial<ClaimWorkspaceResponse> = {}): ClaimWorkspaceResponse {
  return {
    key: "invoice:1",
    claim: null, group: null,
    project: { id: 1, name: "P", archived: false },
    devis: { id: 2, label: "D", contractorId: 3, contractorName: "C", contractorEmail: null },
    invoice: null, situation: null, linkableInvoices: [], deposit: null, pdf: null, fee: null,
    openQuestions: 0, certificat: null, sendBlockers: [], depositLink: null, questionsBlocked: null, version: "x".repeat(64),
    ...over,
  };
}

describe("situation line pre-ticking", () => {
  it("pre-ticks unchecked lines whose claimed % matches and have no flags", () => {
    expect(isMatchingLine(line())).toBe(true);
  });
  it("never pre-ticks flagged, already decided, differing or PDF-mismatched lines", () => {
    expect(isMatchingLine(line({ flags: ["jump"] }))).toBe(false);
    expect(isMatchingLine(line({ checkStatus: "amber" }))).toBe(false);
    expect(isMatchingLine(line({ approvedPercent: 40 }))).toBe(false);
    expect(isMatchingLine(line({ claimedPercent: null }))).toBe(false);
    expect(isMatchingLine(line({ documentAmount: 600 }))).toBe(false);
    expect(isMatchingLine(line({ documentAmount: 500 }))).toBe(true);
  });
  it("builds the initial set from matching lines only", () => {
    expect(Array.from(initialPreTicked([line(), line({ id: 2, approvedPercent: 10 })]))).toEqual([1]);
  });
});

describe("workspace step", () => {
  it("opens on check, certificate, then send", () => {
    expect(workspaceStep(ws())).toBe("check");
    const checkedClaim = { status: "checked" } as ClaimWorkspaceResponse["claim"];
    expect(workspaceStep(ws({ claim: checkedClaim }))).toBe("certificate");
    expect(workspaceStep(ws({ claim: checkedClaim, certificat: { id: 5, reference: "C1", status: "draft" } }))).toBe("send");
  });
});

describe("check issues", () => {
  const base = { lines: [], preTicked: new Set<number>(), invoiceFieldsValid: true, manualReviewConfirmed: false, invoiceChoiceMade: false };
  const situation = { id: 9, situationNumber: 2, status: "draft", invoiceId: null, cumulativeHt: "0", previousHt: "0", netHt: "0", netToPayTtc: "0", hasSource: true, sourceFileName: null };

  it("blocks on unresolved lines that are not pre-ticked", () => {
    const issues = checkIssues({ ...base, ws: ws({ situation }), lines: [line(), line({ id: 2 })], preTicked: new Set([1]) });
    expect(issues.filter((i) => i.blocking).map((i) => i.id)).toEqual(["line-2", "invoice-choice"]);
  });
  it("open questions inform but do not block (a reason is asked instead)", () => {
    const issues = checkIssues({ ...base, ws: ws({ openQuestions: 2 }) });
    expect(issues).toEqual([expect.objectContaining({ id: "questions", blocking: false })]);
  });
  it("request conflict follows the corrected figures on screen, not the saved projection", () => {
    const invoice = { id: 1, invoiceNumber: "F1", status: "draft", amountHt: "100", tvaAmount: "20", amountTtc: "120", dateIssued: null,
      manualIntakeReviewRequired: false, aiConfidence: null, validationWarnings: [], aiExtractedData: null, hasPdf: true };
    const claim = { status: "to_check", missing: [{ code: "INVOICE_REQUEST_CONFLICT", message: "x" }] } as unknown as ClaimWorkspaceResponse["claim"];
    const conflicted = ws({ invoice, claim });
    expect(checkIssues({ ...base, ws: conflicted }).some((i) => i.id === "request-conflict")).toBe(true);
    expect(checkIssues({ ...base, ws: conflicted, localRequestConflict: null }).some((i) => i.id === "request-conflict")).toBe(false);
    expect(checkIssues({ ...base, ws: ws({ invoice }), localRequestConflict: "Too much" })).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "request-conflict", message: "Too much", blocking: true })]));
  });
  it("archived projects block", () => {
    expect(checkIssues({ ...base, ws: ws({ project: { id: 1, name: "P", archived: true } }) })[0]).toMatchObject({ id: "archived", blocking: true });
  });
});

describe("claim links and wire schema", () => {
  it("routes deposit/progress to the workspace and keeps final/supplier on old screens", () => {
    expect(claimLink({ key: "invoice:1", type: "progress", href: "/old" })).toBe("/claims/invoice:1");
    expect(claimLink({ key: "deposit:2", type: "deposit", href: "/old" })).toBe("/claims/deposit:2");
    expect(claimLink({ key: "invoice:3", type: "final", href: "/old" })).toBe("/old");
  });
  it("parses claim keys strictly", () => {
    expect(parseClaimKey("situation:4")).toEqual({ source: "situation", id: 4 });
    expect(parseClaimKey("invoice:0")).toBeNull();
    expect(parseClaimKey("certificat:1")).toBeNull();
  });
  it("rejects unknown fields and short reasons on Claim checked", () => {
    expect(claimCheckedBodySchema.safeParse({ version: "x".repeat(64), amountHt: 1 }).success).toBe(false);
    expect(claimCheckedBodySchema.safeParse({ version: "x".repeat(64), proceedReason: "short" }).success).toBe(false);
    expect(claimCheckedBodySchema.safeParse({ version: "x".repeat(64), invoiceChoice: { mode: "link", invoiceId: 3 } }).success).toBe(true);
  });
});
