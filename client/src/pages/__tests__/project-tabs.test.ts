import { describe, expect, it } from "vitest";
import { primaryTabOf, projectTabSearch, resolveProjectSubView, visibleSubViews } from "../project-tabs";

const resolve = (search: string) => resolveProjectSubView(new URLSearchParams(search));

describe("project tab mapping", () => {
  it("keeps every historical ?tab= value working", () => {
    const old: Record<string, string> = {
      resume: "overview",
      intake: "inbox",
      review: "inbox",
      documents: "inbox",
      communications: "inbox",
      devis: "quotations",
      lots: "quotations",
      marche: "quotations",
      "planning-envelope": "quotations",
      factures: "payments",
      certificats: "payments",
      honoraires: "fees",
    };
    for (const [tab, primary] of Object.entries(old)) {
      const sub = resolve(`?tab=${tab}`);
      expect(sub).toBe(tab);
      expect(primaryTabOf(sub)).toBe(primary);
    }
  });

  it("opens Devis / Factures for item deep links without a tab", () => {
    expect(resolve("?devis=12")).toBe("devis");
    expect(resolve("?invoice=7")).toBe("factures");
    expect(resolve("?tab=factures&invoice=7")).toBe("factures");
    expect(resolve("?tab=intake&intake=3&includeVoid=true")).toBe("intake");
  });

  it("reads the new tab+view form and falls back safely", () => {
    expect(resolve("?tab=payments&view=certificats")).toBe("certificats");
    expect(resolve("?tab=payments")).toBe("factures");
    expect(resolve("?tab=quotations&view=certificats")).toBe("devis");
    expect(resolve("?tab=nonsense")).toBe("resume");
    expect(resolve("")).toBe("resume");
  });

  it("writes a canonical address that keeps item parameters and round-trips", () => {
    const current = new URLSearchParams("?devis=12&check=4");
    const toCerts = projectTabSearch("certificats", current);
    expect(toCerts).toBe("?devis=12&check=4&tab=payments&view=certificats");
    expect(resolve(toCerts)).toBe("certificats");
    // Overview must stay explicit while a devis= parameter remains.
    expect(resolve(projectTabSearch("resume", current))).toBe("resume");
    expect(projectTabSearch("resume", new URLSearchParams())).toBe("");
    expect(projectTabSearch("honoraires", new URLSearchParams("?filter=outstanding"))).toBe("?filter=outstanding&tab=fees");
  });

  it("keeps the conditional views' visibility rules", () => {
    expect(visibleSubViews("quotations", { hasMarche: false, hasDocuments: false })).toEqual(["devis", "lots", "planning-envelope"]);
    expect(visibleSubViews("quotations", { hasMarche: true, hasDocuments: false })).toContain("marche");
    expect(visibleSubViews("inbox", { hasMarche: false, hasDocuments: false })).toEqual(["intake", "review", "communications"]);
    expect(visibleSubViews("inbox", { hasMarche: false, hasDocuments: true })).toContain("documents");
  });
});
