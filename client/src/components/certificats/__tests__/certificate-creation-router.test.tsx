// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import type { Devis, Invoice } from "@shared/schema";
import {
  CertificateCreationRouter,
  resolveCertificateCreationOptions,
} from "../CertificateCreationRouter";

const baseDevis = {
  id: 42,
  projectId: 9,
  contractorId: 7,
  devisCode: "D-42",
  devisNumber: null,
  status: "confirmed",
  signOffStage: "client_signed_off",
  acompteInvoiceId: null,
  acompteState: "none",
  acomptePercent: null,
  acompteAmountHt: null,
} as unknown as Devis;

function invoice(id: number, status: string, extra: Partial<Invoice> = {}): Invoice {
  return {
    id,
    projectId: 9,
    devisId: 42,
    contractorId: 7,
    status,
    datePaid: null,
    amountHt: "1000.00",
    ...extra,
  } as unknown as Invoice;
}

const contractor = { archidocPartnerType: "contractor" };

function resolve(over: {
  devis?: Partial<Devis>;
  invoices?: Invoice[];
  linked?: number[];
  certs?: Array<{ acompteDevisId?: number | null; status: string }>;
  supplier?: boolean;
} = {}) {
  return resolveCertificateCreationOptions({
    devis: { ...baseDevis, ...over.devis } as Devis,
    contractor: over.supplier ? { archidocPartnerType: "supplier" } : contractor,
    invoices: over.invoices ?? [],
    linkedInvoiceIds: new Set(over.linked ?? []),
    certificats: over.certs ?? [],
  });
}

describe("resolveCertificateCreationOptions", () => {
  it("offers the pending deposit when it has no live deposit certificate", () => {
    const options = resolve({
      devis: { acompteState: "pending", acomptePercent: "30", amountHt: "10000.00" },
    });
    // Percentage and resolved HT amount together, never just the percentage.
    expect(options.deposit?.label).toMatch(/^Deposit 30% · 3[\s\u00a0\u202f]000,00 € HT$/);
    const stored = resolve({
      devis: { acompteState: "pending", acomptePercent: "30", acompteAmountHt: "2500.00" },
    });
    expect(stored.deposit?.label).toMatch(/^Deposit 30% · 2[\s\u00a0\u202f]500,00 € HT$/);
    expect(options.goStraightToInvoices).toBe(false);
  });

  it("offers the linked, approved deposit invoice as the deposit certificate", () => {
    const depositInvoice = invoice(8, "approved", { invoiceNumber: "FD00000151", amountHt: "37008.27" });
    const options = resolve({
      devis: { acompteState: "invoiced", acompteInvoiceId: 8 },
      invoices: [depositInvoice],
    });
    expect(options.deposit?.invoiceNumber).toBe("FD00000151");
    expect(options.deposit?.label).toMatch(/^Deposit invoice FD00000151 · 37[\s\u00a0\u202f]008,27 € HT$/);
    expect(options.eligibleInvoices).toEqual([]);
    expect(options.goStraightToInvoices).toBe(false);
    // Already certified, or still waiting for review: no deposit option.
    expect(resolve({
      devis: { acompteState: "invoiced", acompteInvoiceId: 8 },
      invoices: [depositInvoice],
      linked: [8],
    }).deposit).toBeNull();
    const pending = resolve({
      devis: { acompteState: "invoiced", acompteInvoiceId: 8 },
      invoices: [invoice(8, "pending")],
    });
    expect(pending.deposit).toBeNull();
    expect(pending.awaitingReview.map((inv) => inv.id)).toEqual([8]);
  });

  it("hides the deposit once a live deposit certificate exists", () => {
    const options = resolve({
      devis: { acompteState: "pending" },
      certs: [{ acompteDevisId: 42, status: "draft" }],
    });
    expect(options.deposit).toBeNull();
    const superseded = resolve({
      devis: { acompteState: "pending" },
      certs: [{ acompteDevisId: 42, status: "superseded" }],
    });
    expect(superseded.deposit).not.toBeNull();
  });

  it("lists only approved, unpaid, uncertified invoices on this quotation and goes straight to them", () => {
    const options = resolve({
      invoices: [
        invoice(1, "approved"),
        invoice(2, "approved", { datePaid: "2026-01-01" } as Partial<Invoice>),
        invoice(3, "approved"),
        invoice(4, "approved", { devisId: 99 } as Partial<Invoice>),
        invoice(5, "pending"),
      ],
      linked: [3],
    });
    expect(options.eligibleInvoices.map((i) => i.id)).toEqual([1]);
    expect(options.awaitingReview.map((i) => i.id)).toEqual([5]);
    expect(options.goStraightToInvoices).toBe(true);
    expect(options.manualAllowed).toBe(false);
  });

  it("shows the router rather than jumping to invoices when a deposit is also pending", () => {
    const options = resolve({
      devis: { acompteState: "pending" },
      invoices: [invoice(1, "approved")],
    });
    expect(options.goStraightToInvoices).toBe(false);
    expect(options.eligibleInvoices).toHaveLength(1);
  });

  it("excludes the deposit invoice from the progress invoices", () => {
    const options = resolve({
      devis: { acompteInvoiceId: 1 },
      invoices: [invoice(1, "approved")],
    });
    expect(options.eligibleInvoices).toHaveLength(0);
    expect(options.manualAllowed).toBe(true);
  });

  it("flags a deposit the PDF asks for that was never set up, and stops the jump to invoices", () => {
    const options = resolve({
      devis: {
        amountHt: "14527.40",
        acompteRequired: false,
        aiExtractedData: {
          acompteRequired: true,
          acomptePercent: 30,
          acompteTrigger: "ACOMPTE DE 30% A LA SIGNATURE DU DEVIS\nREGLEMENTS SUR PRESENTATIONS DE FACTURES",
        },
      },
      invoices: [invoice(1, "approved")],
    });
    expect(options.deposit).toBeNull();
    expect(options.depositNotSetUp?.label).toMatch(/^Deposit 30% · 4[\s\u00a0\u202f]358,22 € HT$/);
    expect(options.depositNotSetUp?.wording).toBe("ACOMPTE DE 30% A LA SIGNATURE DU DEVIS");
    expect(options.goStraightToInvoices).toBe(false);
    renderRouter(options);
    expect(screen.getByTestId("router-deposit-not-set-up")).toHaveTextContent(/not set up on this quotation/);
  });

  it("does not flag the PDF deposit once the quotation's own deposit is set up", () => {
    const options = resolve({
      devis: {
        acompteRequired: true,
        acompteState: "pending",
        acomptePercent: "30",
        aiExtractedData: { acompteRequired: true, acomptePercent: 30 },
      },
    });
    expect(options.depositNotSetUp).toBeNull();
  });

  it("never allows manual entry for a supplier", () => {
    const options = resolve({ supplier: true });
    expect(options.manualAllowed).toBe(false);
    expect(options.isSupplier).toBe(true);
  });
});

function renderRouter(options: ReturnType<typeof resolve>) {
  const handlers = {
    onCertifyInvoices: vi.fn(),
    onGenerateDeposit: vi.fn(async () => undefined),
    onReviewInvoices: vi.fn(),
    onManualException: vi.fn(),
    onOpenChange: vi.fn(),
  };
  render(
    <CertificateCreationRouter
      open
      devis={baseDevis}
      contractorName="Entreprise Test"
      options={options}
      {...handlers}
    />,
  );
  return handlers;
}

describe("CertificateCreationRouter", () => {
  it("offers deposit and invoices, with no manual action while invoices are approved", () => {
    const handlers = renderRouter(
      resolve({ devis: { acompteState: "pending" }, invoices: [invoice(1, "approved")] }),
    );
    expect(screen.getByTestId("router-option-deposit")).toBeInTheDocument();
    expect(screen.getByTestId("router-option-invoices")).toHaveTextContent(
      "1 approved invoice to certify",
    );
    expect(screen.queryByTestId("button-router-manual-exception")).not.toBeInTheDocument();
    expect(screen.queryByTestId("router-no-invoice")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-router-certify-invoices"));
    expect(handlers.onCertifyInvoices).toHaveBeenCalledTimes(1);
  });

  it("links invoices awaiting review and explains there is no approved invoice yet", () => {
    const handlers = renderRouter(resolve({ invoices: [invoice(5, "draft")] }));
    expect(screen.getByTestId("router-option-awaiting-review")).toHaveTextContent(
      "1 invoice is waiting for review.",
    );
    expect(screen.getByTestId("router-no-invoice")).toHaveTextContent("No approved invoice yet");
    fireEvent.click(screen.getByTestId("button-router-review-invoices"));
    expect(handlers.onReviewInvoices).toHaveBeenCalledTimes(1);
  });

  it("requires a written reason before opening manual entry", () => {
    const handlers = renderRouter(resolve());
    fireEvent.click(screen.getByTestId("button-router-manual-exception"));
    const continueButton = screen.getByTestId("button-router-manual-continue");
    expect(continueButton).toBeDisabled();
    fireEvent.change(screen.getByTestId("input-manual-exception-reason"), {
      target: { value: "short" },
    });
    expect(continueButton).toBeDisabled();
    fireEvent.change(screen.getByTestId("input-manual-exception-reason"), {
      target: { value: "  Invoice delayed; works agreed on site.  " },
    });
    expect(continueButton).toBeEnabled();
    fireEvent.click(continueButton);
    expect(handlers.onManualException).toHaveBeenCalledWith(
      "Invoice delayed; works agreed on site.",
    );
  });

  it("shows the supplier message without any manual action", () => {
    renderRouter(resolve({ supplier: true }));
    expect(screen.getByTestId("router-no-invoice")).toHaveTextContent("No approved supplier invoice");
    expect(screen.queryByTestId("button-router-manual-exception")).not.toBeInTheDocument();
  });
});
