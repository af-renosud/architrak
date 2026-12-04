import { describe, it, expect } from "vitest";
import { assessAudit } from "../../script/audit-policy";

describe("pre-publish dependency audit policy", () => {
  it("passes a clean report", () => {
    expect(assessAudit({ metadata: { vulnerabilities: { high: 0, critical: 0 } }, vulnerabilities: {} })).toEqual({ blocking: [] });
  });
  it("blocks every high or critical finding, ignoring moderate ones", () => {
    const report = {
      metadata: { vulnerabilities: { high: 1, critical: 1 } },
      vulnerabilities: { picomatch: { severity: "high" }, vite: { severity: "critical" }, other: { severity: "moderate" } },
    };
    expect(assessAudit(report).blocking).toEqual(["picomatch", "vite"]);
  });
  it("fails closed for malformed or inconsistent reports", () => {
    expect(() => assessAudit({})).toThrow();
    expect(() => assessAudit({ metadata: { vulnerabilities: { high: 2 } }, vulnerabilities: { a: { severity: "high" } } })).toThrow();
  });
});
