// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { invalidateCertificatPaymentData, projectScopedKey, queryClient } from "@/lib/queryClient";
import type { ClaimWorkspaceResponse } from "@shared/claim-workspace";
import { ClaimCertificateStep } from "../ClaimCertificateStep";
import { ClaimSendStep } from "../ClaimSendStep";

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/marche/PvReceptionDialog", () => ({ PvReceptionDialog: () => null }));
vi.mock("@/components/certificats/CertificatDetailDialog", () => ({ CertificatPaymentsSection: () => <div data-testid="payments-section" /> }));
vi.mock("@/hooks/use-invoice-aware-certificat-send", () => ({
  useInvoiceAwareCertificatSend: () => ({ mutate: vi.fn(), isPending: false, confirmationDialog: null }),
}));

const marche = { id: 5, pvReceptionStatus: "draft" as string | null, receptionDate: null as string | null };
let certStatus = "sent";
const previewBodies: Array<Record<string, unknown>> = [];

const okPreview = (isSolde: boolean) => ({
  issueDate: "2026-12-05", nextRef: "C7",
  derivation: { certificateTrack: "contractor_works", periodClaimHt: 10000, totalWorksHt: "20000.00", previousPayments: "9500.00", priorCertificateRef: "C6", invoices: [] },
  deductions: { retenueGarantie: "1000.00", periodProrataDeduction: "0.00", periodAcompteRecoupment: "0.00", tvaRatePercent: "20.00",
    tvaAutoliquidation: false, netToPayHt: "9500.00", tvaAmount: "1900.00", netToPayTtc: "11400.00", isSolde, retenueReleased: false, retenueReleaseAmount: "0.00" },
});

function response(data: unknown, status = 200) {
  return { ok: status < 400, status, statusText: "", json: async () => data, text: async () => JSON.stringify(data) } as Response;
}

beforeEach(() => {
  queryClient.clear();
  previewBodies.length = 0;
  marche.pvReceptionStatus = "draft";
  marche.receptionDate = null;
  certStatus = "sent";
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/from-invoices/preview")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      previewBodies.push(body);
      const pvOk = marche.pvReceptionStatus === "approved" && marche.receptionDate != null;
      if (body.isSolde === true && !body.pvOverrideReason && !pvOk) {
        return response({ code: "PV_RECEPTION_REQUIRED", message: "PV not approved", marcheId: 5, pvStatus: marche.pvReceptionStatus }, 422);
      }
      return response(okPreview(body.isSolde === true));
    }
    if (url === "/api/projects/1/marches") return response([{ ...marche }]);
    if (url === "/api/certificats/9") return response({ id: 9, status: certStatus, certificateRef: "C1" });
    return response([]);
  }));
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function ws(over: Partial<ClaimWorkspaceResponse> = {}): ClaimWorkspaceResponse {
  return {
    key: "invoice:1", canonicalKey: "invoice:1", depositCheckPending: false,
    claim: { key: "invoice:1", type: "progress", status: "checked", missing: [] } as unknown as ClaimWorkspaceResponse["claim"],
    group: null,
    project: { id: 1, name: "P", archived: false },
    devis: { id: 2, label: "D", contractorId: 3, contractorName: "Maçon SA", contractorEmail: null },
    invoice: null, situation: null, linkableInvoices: [], deposit: null, pdf: null, fee: null,
    openQuestions: 0, certificat: null, sendBlockers: [], depositLink: null, questionsBlocked: null, version: "x".repeat(64),
    ...over,
  };
}

const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>);

describe("final certificate PV gate in the workspace", () => {
  it("keeps the override field while typing and only sends a confirmed reason", async () => {
    wrap(<ClaimCertificateStep ws={ws()} onCreated={vi.fn()} />);
    await screen.findByTestId("section-certificate-preview");
    fireEvent.click(screen.getByTestId("checkbox-claim-solde"));
    const field = await screen.findByTestId("input-solde-pv-override");
    const reason = "Legacy project, reception before the PV workflow";
    for (let i = 1; i <= reason.length; i += 7) {
      fireEvent.change(screen.getByTestId("input-solde-pv-override"), { target: { value: reason.slice(0, i) } });
      expect(screen.getByTestId("input-solde-pv-override")).toBe(field);
    }
    fireEvent.change(field, { target: { value: reason } });
    expect(previewBodies.some((b) => typeof b.pvOverrideReason === "string")).toBe(false);
    fireEvent.click(screen.getByTestId("button-solde-pv-override-apply"));
    await screen.findByTestId("text-claim-preview-solde");
    expect(previewBodies.at(-1)?.pvOverrideReason).toBe(reason);
    expect(screen.getByTestId("text-solde-pv-override-applied")).toHaveTextContent(reason);
    expect(screen.getByTestId("input-solde-pv-override")).toBeInTheDocument();
  });

  it("reruns the preview after the PV is approved in place", async () => {
    wrap(<ClaimCertificateStep ws={ws()} onCreated={vi.fn()} />);
    await screen.findByTestId("section-certificate-preview");
    fireEvent.click(screen.getByTestId("checkbox-claim-solde"));
    await screen.findByTestId("section-solde-pv-gate");
    marche.pvReceptionStatus = "approved";
    marche.receptionDate = "2026-11-30";
    await queryClient.invalidateQueries({ queryKey: projectScopedKey(1, "marches") });
    await screen.findByTestId("text-claim-preview-solde");
    await waitFor(() => expect(screen.queryByTestId("section-solde-pv-gate")).not.toBeInTheDocument());
    expect(previewBodies.at(-1)?.pvOverrideReason).toBeUndefined();
  });
});

describe("issued certificate in the workspace", () => {
  it("shows Paid once the certificate is paid, even before the workspace refreshes", async () => {
    certStatus = "paid";
    wrap(<ClaimSendStep ws={ws({ certificat: { id: 9, reference: "C1", status: "sent", track: "contractor_works", delivered: true } })} onSent={vi.fn()} />);
    expect(screen.getByTestId("section-claim-sent")).toHaveTextContent("issued");
    await waitFor(() => expect(screen.getByTestId("section-claim-sent")).toHaveTextContent("is paid."));
    expect(screen.getByTestId("payments-section")).toBeInTheDocument();
  });

  it("keeps Send for legacy Ready and marked-sent-but-not-emailed certificates", () => {
    const first = wrap(<ClaimSendStep ws={ws({ certificat: { id: 9, reference: "C1", status: "ready", track: "contractor_works", delivered: false } })} onSent={vi.fn()} />);
    expect(screen.getByTestId("text-claim-send-state")).toHaveTextContent("draft");
    expect(screen.getByTestId("button-claim-issue-send")).toBeInTheDocument();
    first.unmount();
    wrap(<ClaimSendStep ws={ws({ certificat: { id: 9, reference: "C1", status: "sent", track: "contractor_works", delivered: false } })} onSent={vi.fn()} />);
    expect(screen.getByTestId("text-claim-send-state")).toHaveTextContent("marked sent, not emailed");
    expect(screen.getByTestId("button-claim-issue-send")).toHaveTextContent("Send to the client");
    expect(screen.queryByTestId("section-claim-sent")).not.toBeInTheDocument();
  });

  it("payment writes mark the claim workspace stale", async () => {
    queryClient.setQueryData(["/api/claims", "invoice:1"], ws());
    invalidateCertificatPaymentData();
    expect(queryClient.getQueryState(["/api/claims", "invoice:1"])?.isInvalidated).toBe(true);
  });
});
