// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Avenant, Devis, Invoice } from "@shared/schema";
import type { DevisMoneyCoverage } from "@shared/devis-money-coverage";
import { DevisMoneySection } from "../DevisMoneySection";

vi.mock("@/components/documents/DocumentNotes", () => ({
  DocumentNotesButton: () => null,
  useDocumentNoteCounts: () => ({ data: undefined }),
}));
vi.mock("../SituationsSection", () => ({ SituationsSection: () => <div data-testid="situations-stub" /> }));

const devis = { id: 34, projectId: 12, invoicingMode: "mode_a", acompteInvoiceId: 40 } as unknown as Devis;
const invoice = (id: number, n: string, date: string): Invoice => ({
  id, devisId: 34, projectId: 12, contractorId: 7, invoiceNumber: n, amountHt: "1000.00", amountTtc: "1200.00",
  status: "approved", dateIssued: date, pdfPath: "x.pdf",
} as unknown as Invoice);
const avenant = { id: 5, type: "pv", descriptionFr: "Extra socket", amountHt: "300.00", status: "approved", dateSigned: null } as unknown as Avenant;
const coverage: DevisMoneyCoverage = {
  invoices: [{ invoiceId: 40, certificatId: 61, certificateRef: "C-012", issued: true }],
  situations: [],
  depositCertificats: [],
  depositDeductions: [{ invoiceId: 41, certificatId: 62, certificateRef: "C-013", issued: true, appliedTtc: "360.00" }],
};

function renderSection(mode: "mode_a" | "mode_b" = "mode_a") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["/api/devis", "34", "certificat-coverage"], coverage);
  client.setQueryData(["/api/devis", 34, "situations"], []);
  client.setQueryData(["/api/projects", "12", "certificats"], []);
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(coverage), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  return render(<QueryClientProvider client={client}>
    <DevisMoneySection devis={{ ...devis, invoicingMode: mode } as Devis} projectId="12"
      invoices={[invoice(41, "F-2", "2026-11-02"), invoice(40, "F-1", "2026-10-01")]} avenants={[avenant]}
      isArchived={false} onOpenInvoiceUpload={vi.fn()} onOpenAvenantDialog={vi.fn()} />
  </QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("quotation money section", () => {
  it("lists invoices oldest first with deposit, certificate and deduction status", async () => {
    renderSection();
    const rows = screen.getAllByTestId(/^row-invoice-/);
    expect(rows.map(r => r.dataset.testid)).toEqual(["row-invoice-40", "row-invoice-41"]);
    expect(rows[0]).toHaveTextContent("Deposit");
    expect(screen.getByTestId("chip-invoice-certificat-40-61")).toHaveTextContent("Certified in C-012");
    expect(screen.getByTestId("chip-invoice-uncertified-41")).toBeInTheDocument();
    expect(screen.getByTestId("chip-invoice-deposit-deducted-41")).toHaveTextContent("C-013");
    expect(screen.getByTestId("link-invoice-invoicing-41")).toHaveAttribute("href", "/projets/12?tab=factures&invoice=41");
    expect(screen.getByTestId("row-avenant-5")).toBeInTheDocument();
    expect(screen.queryByTestId("situations-stub")).toBeNull();
  });

  it("shows situations for progress-billed quotations", async () => {
    renderSection("mode_b");
    await waitFor(() => expect(screen.getByTestId("situations-stub")).toBeInTheDocument());
  });
});
