import { describe, it, expect, vi } from "vitest";

vi.mock("../../storage", () => ({
  storage: { getTemplateAssetByType: vi.fn().mockResolvedValue(null) },
}));

import { buildDepositRecoveryView } from "../certificat-generator";
import { renderDepositRecoveryNotice } from "../certificat-layout";

describe("deposit recovery notice on progress certificats", () => {
  it("is absent when no deposit is being recovered", () => {
    expect(buildDepositRecoveryView({ paidHt: 3000, periodHt: 0, cumulativeHt: 0 })).toBeNull();
    expect(renderDepositRecoveryNotice(null)).toBe("");
  });

  it("explains progressive recovery with reconciled figures", () => {
    const view = buildDepositRecoveryView({ paidHt: 3000, periodHt: 800, cumulativeHt: 1800 });
    expect(view?.figures).toEqual({ paidHt: 3000, recoveredBeforeHt: 1000, thisCertificatHt: 800, remainingHt: 1200 });
    const html = renderDepositRecoveryNotice(view);
    expect(html).toContain("About your opening deposit (Acompte).");
    expect(html).toContain("recovered progressively");
    expect(html).toContain("only the part recovered on this certificat");
    expect(html).toContain("deposit paid 3\u202F000,00 \u20AC");
    expect(html).toContain("still to be recovered 1\u202F200,00 \u20AC");
  });

  it("shows zero remaining once fully recovered", () => {
    expect(buildDepositRecoveryView({ paidHt: 3000, periodHt: 1200, cumulativeHt: 3000 })?.figures?.remainingHt).toBe(0);
  });

  it("keeps the explanation but drops figures that do not reconcile", () => {
    // Recovered more than the deposit now recorded as paid (e.g. a deposit later voided).
    const view = buildDepositRecoveryView({ paidHt: 1000, periodHt: 500, cumulativeHt: 1800 });
    expect(view).toEqual({ figures: null });
    const html = renderDepositRecoveryNotice(view);
    expect(html).toContain("About your opening deposit (Acompte).");
    expect(html).not.toContain("Your deposit to date");
    expect(buildDepositRecoveryView({ paidHt: 0, periodHt: 500, cumulativeHt: 500 })).toEqual({ figures: null });
  });
});
