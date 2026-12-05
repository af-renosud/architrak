import { describe, expect, it } from "vitest";
import type { ClaimWorkspaceResponse } from "@shared/claim-workspace";
import { claimCheckedBodySchema, parseClaimKey } from "@shared/claim-workspace";
import type { SituationReviewLine } from "@/components/devis/SituationsSection";
import { certificatWorkspaceKey, checkIssues, claimLink, initialPreTicked, isMatchingLine, workspaceStep } from "../claim-check-model";
import { availableOtherActions } from "../ClaimOtherActions";
import { soldeBlockers, soldeRequestFields } from "../ClaimCertificateStep";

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
    key: "invoice:1", canonicalKey: "invoice:1", depositCheckPending: false,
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
    expect(workspaceStep(ws({ claim: checkedClaim, certificat: { id: 5, reference: "C1", status: "draft", track: "contractor_works" } }))).toBe("send");
  });
  it("keeps a no-invoice deposit on the check step until its amount check is recorded", () => {
    const checkedClaim = { status: "checked" } as ClaimWorkspaceResponse["claim"];
    expect(workspaceStep(ws({ key: "deposit:2", claim: checkedClaim, depositCheckPending: true }))).toBe("check");
    expect(workspaceStep(ws({ key: "deposit:2", claim: checkedClaim, depositCheckPending: false }))).toBe("certificate");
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
  it("routes every claim type, final and supplier included, to the workspace", () => {
    expect(claimLink({ key: "invoice:1" })).toBe("/claims/invoice:1");
    expect(claimLink({ key: "deposit:2" })).toBe("/claims/deposit:2");
    expect(claimLink({ key: "invoice:3" })).toBe("/claims/invoice:3");
  });
  it("maps certificate history rows to their claim workspace", () => {
    const links = [{ certificatId: 9, invoiceId: 41 }, { certificatId: 9, invoiceId: 40 }, { certificatId: 8, invoiceId: 50 }];
    expect(certificatWorkspaceKey({ id: 9, acompteDevisId: null }, links)).toBe("invoice:40");
    expect(certificatWorkspaceKey({ id: 7, acompteDevisId: 12 }, links)).toBe("deposit:12");
    expect(certificatWorkspaceKey({ id: 6, acompteDevisId: null }, links)).toBeNull();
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

describe("final certificate (solde) choices", () => {
  const base = { isSolde: true, releaseRetenue: false, releaseReason: "", pvOverrideDraft: "", pvOverrideReason: "" };
  it("sends nothing for an ordinary certificate", () => {
    expect(soldeRequestFields({ ...base, isSolde: false, releaseRetenue: true, releaseReason: "x" })).toEqual({});
    expect(soldeBlockers({ ...base, isSolde: false }, "PV_RECEPTION_REQUIRED")).toEqual([]);
  });
  it("sends the release with its reason and the PV override only when written", () => {
    expect(soldeRequestFields({ ...base, releaseRetenue: true, releaseReason: " end of GPA " }))
      .toEqual({ isSolde: true, releaseRetenue: true, releaseReason: "end of GPA" });
    expect(soldeRequestFields({ ...base, pvOverrideReason: "legacy project" })).toEqual({ isSolde: true, pvOverrideReason: "legacy project" });
    // A reason still being typed is never sent.
    expect(soldeRequestFields({ ...base, pvOverrideDraft: "L" })).toEqual({ isSolde: true });
    expect(soldeRequestFields({ ...base, releaseRetenue: true, releaseReason: "  " })).toEqual({ isSolde: true });
  });
  it("shows the release reason and PV gate as blockers with in-place fixes", () => {
    const ids = soldeBlockers({ ...base, releaseRetenue: true }, "PV_RECEPTION_REQUIRED").map((b) => b.id);
    expect(ids).toEqual(["release-reason", "pv"]);
    expect(soldeBlockers(base, undefined)).toEqual([]);
  });
});

describe("other actions", () => {
  const inv = { id: 4, invoiceNumber: "F1", status: "approved", amountHt: "1.00", tvaAmount: "0.20", amountTtc: "1.20", dateIssued: null,
    manualIntakeReviewRequired: false, aiConfidence: null, validationWarnings: [], aiExtractedData: null, hasPdf: false } as unknown as ClaimWorkspaceResponse["invoice"];
  it("offers manual, dispute and link-existing before a certificate exists", () => {
    expect(availableOtherActions(ws({ invoice: inv }))).toEqual(["manual", "dispute", "link_existing"]);
  });
  it("offers reissue and late invoices once issued, never on drafts or superseded", () => {
    expect(availableOtherActions(ws({ certificat: { id: 1, reference: "C1", status: "sent", track: "contractor_works" } }))).toEqual(["reissue", "late_invoice"]);
    expect(availableOtherActions(ws({ certificat: { id: 1, reference: "C1", status: "draft", track: "contractor_works" } }))).toEqual(["late_invoice"]);
    expect(availableOtherActions(ws({ certificat: { id: 1, reference: "C1", status: "superseded", track: "contractor_works" } }))).toEqual([]);
  });
  it("offers nothing on an archived project", () => {
    expect(availableOtherActions(ws({ project: { id: 1, name: "P", archived: true }, invoice: inv }))).toEqual([]);
  });
});
