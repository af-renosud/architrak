import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: number; status: string; query: string };
const state: { check: Row; messages: Array<{ checkId: number; body: string }>; invoiceContractor: number } = {
  check: { id: 1, status: "open", query: "old" }, messages: [], invoiceContractor: 10,
};

vi.mock("../../db", () => ({ db: {} }));
vi.mock("../payment-claims.service", () => ({ listPaymentClaims: vi.fn() }));
vi.mock("../invoice-confirmation.service", () => ({ confirmInvoiceDraft: vi.fn() }));
vi.mock("../invoice-approval.service", () => ({ approveInvoice: vi.fn() }));
vi.mock("../situation-review.service", () => ({ confirmSituation: vi.fn(), SituationReviewError: class extends Error {} }));
vi.mock("../situation-invoice.service", () => ({
  linkInvoiceToSituation: vi.fn(), recordSituationAsInvoice: vi.fn(), SituationInvoiceError: class extends Error {},
}));
vi.mock("../check-bundle-send", () => ({ SENDABLE_CHECK_STATUSES: ["open", "awaiting_contractor", "awaiting_architect"] }));
vi.mock("../../storage", () => ({
  storage: {
    getSituation: vi.fn(async (id: number) => ({ id, devisId: 2, invoiceId: null, situationNumber: 3, status: "draft" })),
    getInvoice: vi.fn(async (id: number) => ({ id, devisId: 2, contractorId: state.invoiceContractor, invoiceNumber: "F1", status: "draft" })),
    getDevis: vi.fn(async (id: number) => ({ id, contractorId: 10, projectId: 1 })),
    getSituationsByDevis: vi.fn(async () => []),
    getSituationLines: vi.fn(async () => [{ id: 7, devisLineItemId: 70 }]),
    upsertSituationLineCheck: vi.fn(async () => ({ ...state.check })),
    updateDevisCheck: vi.fn(async (_id: number, data: Partial<Row>) => { Object.assign(state.check, data); return { ...state.check }; }),
    getUser: vi.fn(async () => ({ id: 4, email: "a@renosud.com", firstName: "A", lastName: "B" })),
    createDevisCheckMessage: vi.fn(async (m: { checkId: number; body: string }) => { state.messages.push(m); return m; }),
    createDevisCheck: vi.fn(async (d: Record<string, unknown>) => ({ id: 2, ...d })),
  },
}));

const { createClaimQuestion, claimQuestionBundle } = await import("../claim-workspace.service");

beforeEach(() => {
  state.check = { id: 1, status: "open", query: "old" };
  state.messages = [];
  state.invoiceContractor = 10;
});

describe("asking again on a situation line", () => {
  it("rewrites an unsent draft with the new wording", async () => {
    await createClaimQuestion("situation:5", { query: "new", situationLineId: 7 }, 4);
    expect(state.check).toMatchObject({ status: "open", query: "new" });
    expect(state.messages).toEqual([]);
  });
  it("keeps sent history and adds the new text as a message", async () => {
    state.check.status = "awaiting_architect";
    await createClaimQuestion("situation:5", { query: "follow-up", situationLineId: 7 }, 4);
    expect(state.check).toMatchObject({ status: "awaiting_contractor", query: "old" });
    expect(state.messages).toEqual([expect.objectContaining({ checkId: 1, body: "follow-up" })]);
  });
  it("reopens a resolved question without losing the new text", async () => {
    state.check.status = "resolved";
    await createClaimQuestion("situation:5", { query: "again", situationLineId: 7 }, 4);
    expect(state.check).toMatchObject({ status: "awaiting_contractor", query: "old" });
    expect(state.messages.map((m) => m.body)).toEqual(["again"]);
  });
});

describe("contractor mismatch", () => {
  it("refuses to create or send questions when the invoice belongs to another contractor", async () => {
    state.invoiceContractor = 99;
    await expect(createClaimQuestion("invoice:8", { query: "x" }, 4)).rejects.toMatchObject({ status: 409 });
    await expect(claimQuestionBundle("invoice:8")).rejects.toMatchObject({ status: 409 });
  });
});
