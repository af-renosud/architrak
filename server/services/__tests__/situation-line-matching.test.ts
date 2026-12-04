import { describe, expect, it } from "vitest";
import type { DevisLineItem } from "@shared/schema";
import { matchSituationLines } from "../situation-line-matching";

const line = (id: number, lineNumber: number, description: string, totalHt: string) =>
  ({ id, lineNumber, description, totalHt } as DevisLineItem);

describe("matchSituationLines", () => {
  it("matches a line whose wording the PDF reader corrected (inérieur → intérieur)", () => {
    const devis = [
      line(1, 13, "Evacuation des gravats", "7850.00"),
      line(2, 14, "Dépose bloc-porte inérieur vitré", "285.00"),
      line(3, 15, "Dépose unitaire de portes intérieures avec huisserie", "525.00"),
    ];
    const parsed = [
      { description: "Evacuation des gravats", percentComplete: 100, total: 7850 },
      { description: "Dépose bloc-porte intérieur vitré", percentComplete: 100, total: 285 },
      { description: "Dépose unitaire de portes intérieures avec huisserie", percentComplete: 100, total: 525 },
    ];
    expect(Object.fromEntries(matchSituationLines(devis, parsed))).toEqual({ 1: 0, 2: 1, 3: 2 });
  });

  it("does not guess between two equally close wordings", () => {
    const devis = [line(1, 1, "Peinture murs chambre 1", "100.00")];
    const parsed = [
      { description: "Peinture murs chambre 2", percentComplete: 50, total: 50 },
      { description: "Peinture murs chambre 3", percentComplete: 50, total: 50 },
    ];
    expect(matchSituationLines(devis, parsed).size).toBe(0);
  });

  it("fills a single gap between matched neighbours when the amount agrees", () => {
    const devis = [
      line(1, 1, "Démolition cloisons", "1000.00"),
      line(2, 2, "Reprise enduit", "400.00"),
      line(3, 3, "Evacuation des gravats", "300.00"),
    ];
    const parsed = [
      { description: "Démolition cloisons", percentComplete: 100, total: 1000 },
      { description: "Enduit plâtre reprise ponctuelle", percentComplete: 50, total: 200 },
      { description: "Evacuation des gravats", percentComplete: 100, total: 300 },
    ];
    expect(matchSituationLines(devis, parsed).get(2)).toBe(1);
  });

  it("leaves the gap unmatched when the PDF amount contradicts the devis line", () => {
    const devis = [
      line(1, 1, "Démolition cloisons", "1000.00"),
      line(2, 2, "Reprise enduit", "400.00"),
      line(3, 3, "Evacuation des gravats", "300.00"),
    ];
    const parsed = [
      { description: "Démolition cloisons", percentComplete: 100, total: 1000 },
      { description: "Something else entirely", percentComplete: 50, total: 900 },
      { description: "Evacuation des gravats", percentComplete: 100, total: 300 },
    ];
    expect(matchSituationLines(devis, parsed).has(2)).toBe(false);
  });
});
