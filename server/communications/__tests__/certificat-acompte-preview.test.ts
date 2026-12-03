import { describe, it, expect, vi, beforeAll } from "vitest";

/**
 * Approved three-page certificat layout — payment instruction first, then
 * Appendix A (contractor record) and Appendix B (whole project).
 *
 * `buildCertificatPreviewHtml` renders the same builder as real issuance from
 * stub data, so the test is hermetic (logo loading is mocked out).
 */
vi.mock("../../storage", () => ({
  storage: {
    getTemplateAssetByType: vi.fn().mockResolvedValue(null),
  },
}));

import { buildCertificatPreviewHtml } from "../certificat-generator";

function between(html: string, start: string, end: string): string {
  const s = html.indexOf(start);
  const e = html.indexOf(end, s + 1);
  expect(s).toBeGreaterThanOrEqual(0);
  expect(e).toBeGreaterThan(s);
  return html.slice(s, e);
}

describe("certificat preview — acompte (approved layout)", () => {
  let html: string;
  beforeAll(async () => {
    html = await buildCertificatPreviewHtml({ isAcompte: true });
  });

  it("orders page 1 as hero → amount in words → calculation → banking → notices → authority, then appendices", () => {
    const order = [
      'class="payment-hero"',
      'class="payment-amount-words"',
      'class="calc"',
      'class="banking-card"',
      'class="explain-section"',
      'class="doc-footer"',
      'class="page page-appendix-a"',
      'class="page page-appendix-b"',
    ].map((m) => html.indexOf(m));
    order.forEach((p) => expect(p).toBeGreaterThanOrEqual(0));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("keeps IBAN and BIC in red", () => {
    expect(html.match(/\.banking-key-iban\s+\.banking-key-value\s*\{([^}]*)\}/)![1]).toContain("#B23A48");
    expect(html.match(/\.banking-key-bic\s+\.banking-key-value\s*\{([^}]*)\}/)![1]).toContain("#B23A48");
    const bank = between(html, 'class="banking-card"', 'class="explain-section"');
    expect(bank).toContain("FR76");
    expect(bank).toContain("BNPAFRPP");
  });

  it("names the deposit and proves its percentage", () => {
    expect(html).toContain("Certificat de Paiement \u2014 Acompte");
    expect(html).toContain("Payment instruction \u00B7 Opening deposit");
    expect(html).toContain("30&nbsp;% \u00D7 24\u202f500,00 \u20AC HT = 7\u202f350,00 \u20AC HT.");
    expect(html).toContain("Retenue de Garantie \u00B7 not withheld on an Acompte");
    expect(html).toContain("recovered progressively from the following Certificats de Paiement for DEV-2026-014 until fully repaid");
    expect(html).not.toContain("deducted from the next Certificat de Paiement");
  });

  it("omits the progress-certificat retention and prorata notices", () => {
    expect(html).not.toContain("Retenue de Garantie (retention)");
    expect(html).not.toContain("Compte Prorata (shared site costs)");
  });

  it("keeps the unsigned Devis out of the signed contract total", () => {
    const a1 = between(html, "Signed Devis \u2014 contracted works only", "Certificates issued");
    expect(a1).not.toContain("DEV-2026-019");
    expect(a1).toContain("Total signed contract");
    expect(a1).toContain("24\u202f500,00");
    const pending = between(html, 'class="pending-box"', 'class="page page-appendix-b"');
    expect(pending).toContain("DEV-2026-019");
    expect(pending).toContain("Not signed");
  });

  it("dates the current certificate with its own issue date", () => {
    const a2 = between(html, "Certificates issued", "Invoice records");
    const d = new Date();
    const expected = new Date(d.getFullYear(), d.getMonth(), 15).toLocaleDateString("fr-FR");
    expect(a2).toContain(`CP-2026-007 \u00B7 ${expected}`);
  });

  it("shows historical works and never doubles the euro sign", () => {
    expect(html).toContain("Historical works \u2014 completed outside ArchiTrak");
    expect(html).toContain("Combined project cost");
    expect(html).not.toMatch(/€\s*€/);
  });

  it("labels each page in the footer", () => {
    expect(html).toMatch(/@page appendixA \{[^]*?Contractor context · Not a payment request/);
    expect(html).toMatch(/@page appendixB \{[^]*?Project context · Not a payment request/);
  });
});

describe("certificat preview — progress certificat", () => {
  it("shows the retention rate source, this-certificat holdback and cumulative", async () => {
    const html = await buildCertificatPreviewHtml();
    expect(html).toContain("Retenue de Garantie (retention)");
    expect(html).toContain("Compte Prorata (shared site costs)");
    expect(html).not.toContain("Certificat de Paiement \u2014 Acompte");
    expect(html).toContain("Works certified to date HT (incl. PV/MV)");
    const box = between(html, 'class="retention-box"', "</td>");
    expect(box).toContain("Rate recorded on the marché: 5&nbsp;%");
    expect(box).toContain("Held on this certificat</span><strong>625,00");
    expect(box).toContain("Retained to date (cumulative)</span><strong>1\u202f125,00");
    expect(html).not.toMatch(/€\s*€/);
  });
});

describe("certificat preview — scope badge", () => {
  it("marks the signed sample Devis as signed on page 1", async () => {
    const html = await buildCertificatPreviewHtml({ isAcompte: true });
    const scope = between(html, 'class="scope"', 'class="calc"');
    expect(scope).toContain("Signed Devis");
    expect(scope).not.toContain("Not signed");
  });
});
