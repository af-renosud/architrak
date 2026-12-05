// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { FacturesTab } from "../FacturesTab";
import { projectScopedKey, queryClient } from "@/lib/queryClient";
import { TooltipProvider } from "@/components/ui/tooltip";
import { invoiceRequestConflict } from "@shared/invoice-request-guard";
import type { Invoice } from "@shared/schema";

vi.mock("@/components/documents/DocumentNotes", () => ({ DocumentNotesButton: () => null, useDocumentNoteCounts: () => ({ data: undefined }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/advisories/AdvisoriesList", () => ({ AdvisoriesList: () => null, AdvisoryBadge: () => null }));

const evidence = {
  documentType: "invoice", amountHt: 18237.45, amountTtc: 20061.2,
  tvaRate: 10, netAPayer: 6018.36,
  rawText: "FACTURE D'ACOMPTE DE 30% DU TOTAL TTC\nTVA 10%",
};

function invoice(id: number, status = "draft", safe = false): Invoice {
  return {
    id, devisId: 35, projectId: 12, contractorId: 7, invoiceNumber: `INV-${id}`,
    amountHt: safe ? "5471.24" : "18237.45", amountTtc: safe ? "6018.36" : "20061.20",
    status, aiExtractedData: evidence, notes: "", validationWarnings: [],
  } as Invoice;
}

function seed(invoices: Invoice[]) {
  queryClient.setQueryData(projectScopedKey(12, "invoices"), invoices);
}

function renderTab(expanded: number | null = 41, isArchived = false) {
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <FacturesTab projectId="12" contractors={[]} isArchived={isArchived} onGoToIntake={vi.fn()} initialExpandedInvoiceId={expanded} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

function expectOnlyHistoryReads() {
  const calls = vi.mocked(fetch).mock.calls;
  expect(calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  for (const [url, options] of calls) {
    expect(url).toBe("/api/invoices/41/request-resolution-history");
    expect(options).toEqual(expect.objectContaining({ method: "GET", credentials: "include" }));
  }
}

beforeEach(() => {
  queryClient.clear();
  queryClient.setQueryData(projectScopedKey(12, "devis"), []);
  queryClient.setQueryData(projectScopedKey(12, "certificat-invoice-links"), []);
  queryClient.setQueryData(projectScopedKey(12, "certificat-payments"), []);
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url, options) => {
    if (url === "/api/invoices/41/request-resolution-history" && options?.method === "GET") {
      return { ok: true, json: async () => [] } as Response;
    }
    throw new Error("Unexpected request");
  }));
});
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); });

describe("invoice request safety", () => {
  it("links approved unlinked invoices to their claim workspace alongside existing-certificate linking", () => {
    seed([invoice(41, "approved", true), invoice(42, "pending", true), invoice(43, "approved", true)]);
    queryClient.setQueryData(projectScopedKey(12, "certificat-invoice-links"), [{ invoiceId: 43, certificatId: 72, certificateRef: "CP-072", certStatus: "issued" }]);
    renderTab(null);
    expect(screen.getByTestId("link-facture-open-claim-41")).toHaveAttribute("href", "/claims/invoice:41");
    expect(screen.queryByTestId("button-create-certificat-facture-41")).toBeNull();
    expect(screen.getByTestId("button-link-existing-certificate-41")).toBeEnabled();
    expect(screen.queryByTestId("button-link-existing-certificate-42")).toBeNull();
    expect(screen.queryByTestId("button-link-existing-certificate-43")).toBeNull();
    expect(screen.getByTestId("badge-certified-facture-43")).toHaveTextContent("Certifié");
  });

  it("blocks existing-certificate linking for archived projects using the existing guard", () => {
    seed([invoice(41, "approved", true)]);
    renderTab(null, true);
    const action = screen.getByTestId("button-link-existing-certificate-41");
    expect(action).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(action);
    expect(screen.queryByTestId("dialog-link-existing-certificate")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("blocks existing-certificate linking when linked-certificate status is unavailable", () => {
    seed([invoice(41, "approved", true)]);
    queryClient.setQueryData(projectScopedKey(12, "certificat-invoice-links"), null);
    renderTab(null);
    const action = screen.getByTestId("button-link-existing-certificate-41");
    expect(action).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(action);
    expect(screen.queryByTestId("dialog-link-existing-certificate")).toBeNull();
  });

  it("sends draft checking to the claim workspace and keeps the conflict and discard here", async () => {
    const draft = { ...invoice(41), manualIntakeReviewRequired: true };
    seed([draft]);
    renderTab();
    expect(await screen.findByTestId("link-check-claim-draft-41")).toHaveAttribute("href", "/claims/invoice:41");
    expect(screen.queryByTestId("button-confirm-draft-41")).toBeNull();
    expect(screen.getByTestId("conflict-draft-invoice-41")).toHaveTextContent(invoiceRequestConflict(draft)!);
    expect(screen.getByTestId("button-discard-draft-41")).toBeEnabled();
    expectOnlyHistoryReads();
  });

  it("shows the complete conflict on collapsed pending rows, links approval to the claim and keeps reopen", async () => {
    const pending = invoice(41, "pending");
    seed([invoice(40, "pending"), pending]);
    renderTab(null);
    expect(screen.getByTestId("conflict-invoice-41")).toHaveTextContent(invoiceRequestConflict(pending)!);
    expect(screen.queryByTestId("request-resolution-history-41")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("row-facture-toggle-41"));
    expect(await screen.findByTestId("link-check-claim-pending-41")).toHaveAttribute("href", "/claims/invoice:41");
    expect(screen.queryByTestId("button-approve-invoice-41")).toBeNull();
    expect(screen.getByTestId("button-reopen-review-invoice-41")).toBeEnabled();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expectOnlyHistoryReads();
    expect(screen.queryByTestId("request-resolution-history-40")).toBeNull();
    fireEvent.click(screen.getByTestId("row-facture-toggle-41"));
    expect(screen.queryByTestId("request-resolution-history-41")).toBeNull();
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/invoices", 41, "request-resolution-history"] });
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expectOnlyHistoryReads();
  });

  it("has no grouped selection or direct certificate creation on the invoice list", () => {
    seed([invoice(40, "approved", true), invoice(41, "approved")]);
    renderTab(null);
    expect(screen.queryByTestId("checkbox-select-facture-40")).toBeNull();
    expect(screen.queryByTestId("button-create-certificat-multi")).toBeNull();
    expect(screen.getByTestId("link-facture-open-claim-41")).toHaveAttribute("href", "/claims/invoice:41");
    expect(screen.getByTestId("conflict-invoice-41")).toHaveTextContent("Full quotation totals are reference information");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not introduce a block for ordinary invoices or already-paid deductions", async () => {
    seed([{ ...invoice(41, "pending"), aiExtractedData: { ...evidence, acomptePaidAmountTtc: 6018.36 } }]);
    renderTab();
    expect(await screen.findByTestId("link-check-claim-pending-41")).toBeInTheDocument();
    expect(screen.queryByTestId("conflict-invoice-41")).toBeNull();
    expect(invoiceRequestConflict({ ...invoice(42), aiExtractedData: { documentType: "invoice", amountHt: 100, amountTtc: 120 } })).toBeNull();
  });
});
