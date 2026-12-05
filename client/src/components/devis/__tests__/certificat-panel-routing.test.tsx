// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CertificatPanel } from "../CertificatPanel";

const devis = {
  id: 42,
  projectId: 9,
  contractorId: 7,
  devisCode: "D-42",
  signOffStage: "client_signed_off",
  acompteInvoiceId: null,
  acompteState: "none",
};

function renderPanel({
  devisData = devis,
  invoices = [] as unknown[],
  links = [] as unknown[],
  certificats = [] as unknown[],
} = {}) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { queryFn: async () => null, retry: false, staleTime: Infinity },
    },
  });
  client.setQueryData(["/api/devis", 42], devisData);
  client.setQueryData(["/api/projects", "9", "invoices"], invoices);
  client.setQueryData(["/api/projects", "9", "certificat-invoice-links"], links);
  client.setQueryData(["/api/projects", "9", "certificats"], certificats);
  render(
    <QueryClientProvider client={client}>
      <CertificatPanel devisId={42} projectId={9} />
    </QueryClientProvider>,
  );
}

describe("CertificatPanel — status and claim links only", () => {
  it("links invoices waiting for a certificate to their claim, with no create button", () => {
    renderPanel({
      invoices: [
        { id: 88, devisId: 42, contractorId: 7, status: "approved", datePaid: null, invoiceNumber: "F-88" },
        { id: 89, devisId: 42, contractorId: 7, status: "draft", datePaid: null, invoiceNumber: "F-89" },
      ],
    });
    expect(screen.getByTestId("link-devis-claim-invoice-88")).toHaveAttribute("href", "/claims/invoice:88");
    expect(screen.getByTestId("link-devis-claim-invoice-89")).toHaveAttribute("href", "/claims/invoice:89");
    expect(screen.queryByTestId("button-create-certificat-42")).not.toBeInTheDocument();
  });

  it("links a pending deposit to its deposit claim", () => {
    renderPanel({ devisData: { ...devis, acompteState: "pending" } });
    expect(screen.getByTestId("link-devis-claim-deposit-42")).toHaveAttribute("href", "/claims/deposit:42");
  });

  it("opens a certificate's claim workspace instead of sending it here", () => {
    renderPanel({
      links: [{ invoiceId: 88, certificatId: 5 }],
      certificats: [{
        id: 5, contractorId: 7, status: "draft", certificateRef: "C-5", netToPayTtc: "100.00",
        isSolde: false, acompteDevisId: null, sentAt: null, sentToEmail: null,
      }],
    });
    expect(screen.getByTestId("badge-devis-cert-status-5")).toHaveTextContent("Draft");
    expect(screen.getByTestId("link-devis-cert-open-5")).toHaveAttribute("href", "/claims/invoice:88");
    expect(screen.queryByTestId("button-devis-send-cert-5")).not.toBeInTheDocument();
  });

  it("shows an empty state when nothing is waiting", () => {
    renderPanel();
    expect(screen.getByTestId("empty-certificat-42")).toBeInTheDocument();
  });
});
