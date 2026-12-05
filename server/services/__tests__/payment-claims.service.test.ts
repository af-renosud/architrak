import { describe, expect, it } from "vitest";
import {
  projectPaymentClaims,
  type ClaimDevis,
  type ClaimInvoice,
  type ClaimSituation,
  type PaymentClaimsInput,
} from "../payment-claims.service";
import type { PaymentClaim } from "@shared/payment-claims";

function devis(id: number, over: Partial<ClaimDevis> = {}): ClaimDevis {
  return {
    id, projectId: 1, contractorId: 10, devisCode: `D${id}`, devisNumber: null, amountHt: "10000.00",
    status: "approved", signOffStage: "client_signed_off", acompteRequired: false, acomptePercent: null,
    acompteAmountHt: null, acompteState: "none", acompteInvoiceId: null, aiExtractedData: null,
    ...over,
  };
}

function invoice(id: number, devisId: number, over: Partial<ClaimInvoice> = {}): ClaimInvoice {
  return {
    id, devisId, contractorId: 10, projectId: 1, invoiceNumber: `F${id}`, amountHt: "1000.00",
    tvaAmount: "200.00", amountTtc: "1200.00", dateIssued: "2026-11-01", datePaid: null,
    status: "approved", aiExtractedData: null, manualIntakeReviewRequired: false,
    ...over,
  };
}

function situation(id: number, devisId: number, over: Partial<ClaimSituation> = {}): ClaimSituation {
  return {
    id, devisId, invoiceId: null, situationNumber: id, dateIssued: "2026-11-02", cumulativeHt: "3000.00",
    previousHt: "1000.00", netHt: "2000.00", netToPayTtc: "2400.00", status: "confirmed",
    ...over,
  };
}

function input(over: Partial<PaymentClaimsInput>): PaymentClaimsInput {
  return {
    projects: [{ id: 1, name: "Villa", code: "V1" }],
    contractors: [
      { id: 10, name: "Maçon SARL", archidocPartnerType: "contractor" },
      { id: 20, name: "Fournisseur", archidocPartnerType: "supplier" },
    ],
    devis: [], invoices: [], situations: [], liveSources: [], liveDepositDevisIds: [], supplierAllowedProjectIds: [1],
    ...over,
  };
}

function all(over: Partial<PaymentClaimsInput>): PaymentClaim[] {
  return projectPaymentClaims(input(over)).groups.flatMap((g) => g.claims);
}

function codes(c: PaymentClaim): string[] {
  return c.missing.map((m) => m.code);
}

describe("projectPaymentClaims", () => {
  it("lists a no-invoice deposit once, checked when its amount is known", () => {
    const claims = all({ devis: [devis(1, { acompteRequired: true, acompteState: "pending", acomptePercent: "30" })] });
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ key: "deposit:1", type: "deposit", status: "checked", amountHt: "3000.00" });
  });

  it("flags a pending deposit with no amount", () => {
    const [c] = all({ devis: [devis(1, { acompteRequired: true, acompteState: "pending" })] });
    expect(codes(c)).toEqual(["DEPOSIT_AMOUNT_MISSING"]);
  });

  it("omits a deposit already on a live deposit certificate", () => {
    expect(all({
      devis: [devis(1, { acompteRequired: true, acompteState: "pending", acomptePercent: "30" })],
      liveDepositDevisIds: [1],
    })).toHaveLength(0);
  });

  it("represents a linked deposit invoice once, as the deposit claim", () => {
    const claims = all({
      devis: [devis(1, { acompteRequired: true, acompteState: "invoiced", acompteInvoiceId: 5 })],
      invoices: [invoice(5, 1, { status: "pending" })],
    });
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ key: "deposit:1", status: "to_check" });
    expect(codes(claims[0])).toEqual(["DEPOSIT_INVOICE_TO_APPROVE"]);
  });

  it("omits a linked deposit invoice once certified", () => {
    expect(all({
      devis: [devis(1, { acompteRequired: true, acompteState: "invoiced", acompteInvoiceId: 5 })],
      invoices: [invoice(5, 1)],
      liveSources: [{ invoiceId: 5, situationId: null }],
    })).toHaveLength(0);
  });

  it("types an unlinked deposit-style invoice (FD00000151) as a deposit claim", () => {
    const [c] = all({
      devis: [devis(1)],
      invoices: [invoice(5, 1, { invoiceNumber: "FD00000151", aiExtractedData: { documentType: "acompte" } })],
    });
    expect(c).toMatchObject({ key: "invoice:5", type: "deposit" });
  });

  it("flags a deposit asked in the Devis but never set up", () => {
    const [c] = all({
      devis: [devis(1, { aiExtractedData: { acompteRequired: true, acomptePercent: 20 } })],
    });
    expect(c).toMatchObject({ key: "deposit:1", status: "to_check", amountHt: "2000.00" });
    expect(codes(c)).toEqual(["DEPOSIT_NOT_SET_UP"]);
  });

  it("lists a plain invoice: to check until approved, then checked", () => {
    const [pending] = all({ devis: [devis(1)], invoices: [invoice(5, 1, { status: "pending", manualIntakeReviewRequired: true })] });
    expect(codes(pending)).toEqual(["INVOICE_TO_APPROVE", "INVOICE_MANUAL_REVIEW"]);
    const [approved] = all({ devis: [devis(1)], invoices: [invoice(5, 1)] });
    expect(approved).toMatchObject({ status: "checked", type: "progress", amountHt: "1000.00", missing: [] });
  });

  it("never lists certified, paid, void, rejected invoices or invoices on void Devis", () => {
    expect(all({
      devis: [devis(1), devis(2, { status: "void" })],
      invoices: [
        invoice(5, 1),
        invoice(6, 1, { datePaid: "2026-11-10" }),
        invoice(7, 1, { status: "void" }),
        invoice(8, 1, { status: "rejected" }),
        invoice(9, 2),
      ],
      liveSources: [{ invoiceId: 5, situationId: null }],
    })).toHaveLength(0);
  });

  it("shows a situation that IS the invoice once, with the period figure", () => {
    const claims = all({
      devis: [devis(1)],
      invoices: [invoice(5, 1, { amountHt: "2000.00", amountTtc: "2400.00" })],
      situations: [situation(3, 1, { invoiceId: 5 })],
    });
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ key: "invoice:5", status: "checked", amountHt: "2000.00" });
    expect(claims[0].documentLabel).toContain("Situation n°3");
  });

  it("shows a situation with a separate invoice once, via the invoice", () => {
    const claims = all({
      devis: [devis(1)],
      invoices: [invoice(5, 1, { amountHt: "2100.00", status: "pending" })],
      situations: [situation(3, 1, { invoiceId: 5 })],
    });
    expect(claims.map((c) => c.key)).toEqual(["invoice:5"]);
    expect(claims[0].amountHt).toBe("2000.00");
  });

  it("asks for a choice on a confirmed situation with no invoice, and confirmation on a draft", () => {
    const claims = all({
      devis: [devis(1)],
      situations: [situation(3, 1), situation(4, 1, { status: "draft" }), situation(6, 1, { netHt: "0.00" })],
    });
    expect(claims.map((c) => [c.key, codes(c)[0]])).toEqual([
      ["situation:3", "SITUATION_INVOICE_CHOICE"],
      ["situation:4", "SITUATION_TO_CONFIRM"],
    ]);
  });

  it("groups several checked invoices of one contractor into one certificate by default", () => {
    const res = projectPaymentClaims(input({
      devis: [devis(1), devis(2)],
      invoices: [invoice(5, 1), invoice(6, 2), invoice(7, 1, { status: "pending" })],
    }));
    expect(res.groups).toHaveLength(1);
    expect(res.groups[0].certifiableTogether.sort()).toEqual(["invoice:5", "invoice:6"]);
    expect(res.totals).toEqual({ toCheck: 1, checked: 2 });
  });

  it("refuses to group invoices with different TVA rates", () => {
    const res = projectPaymentClaims(input({
      devis: [devis(1)],
      invoices: [invoice(5, 1), invoice(6, 1, { tvaAmount: "100.00", amountTtc: "1100.00" })],
    }));
    expect(res.groups[0].certifiableTogether).toEqual([]);
    expect(res.groups[0].notes.join(" ")).toMatch(/TVA/);
  });

  it("marks a final-period invoice as progress (solde is chosen on the certificate)", () => {
    const [c] = all({
      devis: [devis(1)],
      invoices: [invoice(5, 1, { amountHt: "2000.00" })],
      situations: [situation(3, 1, { invoiceId: 5, cumulativeHt: "10000.00", previousHt: "8000.00" })],
    });
    expect(c.type).toBe("progress");
  });

  it("types supplier invoices and refuses situation-linked supplier invoices", () => {
    const claims = all({
      devis: [devis(1, { contractorId: 20 })],
      invoices: [invoice(5, 1, { contractorId: 20 }), invoice(6, 1, { contractorId: 20 })],
      situations: [situation(3, 1, { invoiceId: 6 })],
    });
    const byKey = Object.fromEntries(claims.map((c) => [c.key, c]));
    expect(byKey["invoice:5"]).toMatchObject({ type: "supplier", status: "checked" });
    expect(codes(byKey["invoice:6"])).toContain("SUPPLIER_SITUATION_NOT_ALLOWED");
  });

  it("judges TVA grouping on the invoice's own HT/TTC, not the situation period figure", () => {
    const res = projectPaymentClaims(input({
      devis: [devis(1)],
      // Both invoices are 20 % TVA; the situation period HT (2000) differs from invoice HT (2100).
      invoices: [invoice(5, 1), invoice(6, 1, { amountHt: "2100.00", tvaAmount: "420.00", amountTtc: "2520.00" })],
      situations: [situation(3, 1, { invoiceId: 6 })],
    }));
    expect(res.groups[0].certifiableTogether.sort()).toEqual(["invoice:5", "invoice:6"]);
    expect(res.groups[0].notes).toEqual([]);
  });

  it("blocks supplier invoices outside the rollout or with inconsistent amounts, and notes the ArchiDoc check", () => {
    const blocked = all({
      supplierAllowedProjectIds: [],
      devis: [devis(1, { contractorId: 20 })],
      invoices: [invoice(5, 1, { contractorId: 20 })],
    });
    expect(codes(blocked[0])).toEqual(["SUPPLIER_ROLLOUT_BLOCKED"]);
    const res = projectPaymentClaims(input({
      devis: [devis(1, { contractorId: 20 })],
      invoices: [invoice(5, 1, { contractorId: 20 }), invoice(6, 1, { contractorId: 20, amountTtc: "1300.00" })],
    }));
    const byKey = Object.fromEntries(res.groups[0].claims.map((c) => [c.key, c]));
    expect(codes(byKey["invoice:6"])).toEqual(["SUPPLIER_AMOUNTS_INVALID"]);
    expect(res.groups[0].certifiableTogether).toEqual(["invoice:5"]);
    expect(res.groups[0].notes.join(" ")).toMatch(/ArchiDoc/);
  });

  it("files an invoice under its own contractor when the Devis was reassigned", () => {
    const res = projectPaymentClaims(input({
      contractors: [
        { id: 10, name: "Maçon SARL", archidocPartnerType: "contractor" },
        { id: 30, name: "Nouveau Maçon", archidocPartnerType: "contractor" },
      ],
      devis: [devis(1, { contractorId: 30 })],
      invoices: [invoice(5, 1), invoice(6, 1, { contractorId: 30 })],
    }));
    const byContractor = Object.fromEntries(res.groups.map((g) => [g.contractorName, g.claims.map((c) => c.key)]));
    expect(byContractor).toEqual({ "Maçon SARL": ["invoice:5"], "Nouveau Maçon": ["invoice:6"] });
  });

  it("ignores records of projects outside scope (archived)", () => {
    expect(all({
      projects: [],
      devis: [devis(1, { acompteRequired: true, acompteState: "pending", acomptePercent: "30" })],
      invoices: [invoice(5, 1)],
      situations: [situation(3, 1)],
    })).toHaveLength(0);
  });

  it("lists every open record exactly once across a mixed project", () => {
    const claims = all({
      devis: [
        devis(1, { acompteRequired: true, acompteState: "invoiced", acompteInvoiceId: 50 }),
        devis(2, { acompteRequired: true, acompteState: "pending", acompteAmountHt: "500.00" }),
      ],
      invoices: [invoice(50, 1), invoice(51, 1), invoice(52, 2)],
      situations: [situation(3, 1, { invoiceId: 51 }), situation(4, 2)],
    });
    const keys = claims.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.sort()).toEqual(["deposit:1", "deposit:2", "invoice:51", "invoice:52", "situation:4"]);
  });
});
