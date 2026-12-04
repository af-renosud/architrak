/**
 * Map the lines read from a contractor's situation PDF onto the devis lines.
 *
 * Contractors (and the AI reading their PDF) rarely reproduce the devis
 * wording byte-for-byte: typos get corrected ("inérieur" → "intérieur"),
 * words get abbreviated. A missed match silently counts that line at 0 %, so
 * matching runs in passes, from strictest to most contextual:
 *   1. exact normalised wording;
 *   2. one wording containing the other (both ≥ 8 chars);
 *   3. near-identical wording (edit similarity ≥ 0.85, clearly the best);
 *   4. order: a single unmatched devis line and a single unmatched PDF line
 *      sitting between the same matched neighbours, when the PDF amount
 *      agrees with the devis total × claimed % (or the PDF gives no amount);
 *   5. position, only when nothing matched by text and the counts are equal.
 */
import { roundCurrency } from "@shared/financial-utils";
import type { DevisLineItem } from "@shared/schema";

export interface ParsedSituationLine {
  description?: string | null;
  percentComplete?: number | null;
  total?: number | null;
}

export function normalizeSituationWording(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function editSimilarity(a: string, b: string): number {
  if (!a.length || !b.length) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

const FUZZY_MIN = 0.85;
const FUZZY_MARGIN = 0.05;

/** PDF amount agrees with devis total × claimed %, within 1 € (or cannot be checked). */
function amountAgrees(dl: DevisLineItem, pl: ParsedSituationLine): boolean {
  if (pl.total == null || pl.percentComplete == null) return true;
  const expected = roundCurrency((parseFloat(dl.totalHt) * pl.percentComplete) / 100);
  return Math.abs(expected - pl.total) <= 1;
}

/** Returns devis line id → index into parsedLines, for every matched devis line. */
export function matchSituationLines(
  devisLines: DevisLineItem[],
  parsedLines: ParsedSituationLine[],
): Map<number, number> {
  const sorted = [...devisLines].sort((a, b) => a.lineNumber - b.lineNumber);
  const parsedNorm = parsedLines.map((pl) => normalizeSituationWording(pl.description ?? ""));
  const devisNorm = new Map(sorted.map((dl) => [dl.id, normalizeSituationWording(dl.description)]));
  const match = new Map<number, number>();
  const taken = new Set<number>();
  const free = () => parsedNorm.map((n, idx) => ({ n, idx })).filter((p) => !taken.has(p.idx) && p.n);
  const take = (dlId: number, idx: number) => { match.set(dlId, idx); taken.add(idx); };

  // Pass 1 + 2: exact, then containment.
  for (const dl of sorted) {
    const norm = devisNorm.get(dl.id)!;
    const exact = free().find((p) => p.n === norm);
    const found = exact ?? free().find((p) =>
      p.n.length >= 8 && norm.length >= 8 && (p.n.includes(norm) || norm.includes(p.n)));
    if (found) take(dl.id, found.idx);
  }

  // Pass 3: near-identical wording, only when one candidate clearly wins.
  for (const dl of sorted) {
    if (match.has(dl.id)) continue;
    const norm = devisNorm.get(dl.id)!;
    if (norm.length < 8) continue;
    const scored = free().map((p) => ({ idx: p.idx, score: editSimilarity(norm, p.n) }))
      .sort((a, b) => b.score - a.score);
    const [best, second] = scored;
    if (best && best.score >= FUZZY_MIN && (!second || best.score - second.score >= FUZZY_MARGIN)) {
      take(dl.id, best.idx);
    }
  }

  // Pass 4: one-for-one gaps between matched neighbours, in document order.
  if (match.size > 0) {
    let i = 0;
    while (i < sorted.length) {
      if (match.has(sorted[i].id)) { i++; continue; }
      let j = i;
      while (j < sorted.length && !match.has(sorted[j].id)) j++;
      const before = i > 0 ? match.get(sorted[i - 1].id)! : -1;
      const after = j < sorted.length ? match.get(sorted[j].id)! : parsedLines.length;
      const gapParsed = free().filter((p) => p.idx > before && p.idx < after);
      if (j - i === 1 && gapParsed.length === 1 && before < after && amountAgrees(sorted[i], parsedLines[gapParsed[0].idx])) {
        take(sorted[i].id, gapParsed[0].idx);
      }
      i = j;
    }
  }

  // Pass 5: positional fallback when the wording never lines up at all.
  if (match.size === 0 && parsedLines.length === sorted.length) {
    sorted.forEach((dl, i) => match.set(dl.id, i));
  }
  return match;
}
