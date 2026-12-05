import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The claim workspace is the single route for checking a claim, creating its
 * certificate and sending it. These checks fail if a page or component outside
 * the workspace starts calling a creation, approval or send endpoint again.
 */

const root = path.resolve(import.meta.dirname, "../../../../..");
const clientSrc = path.join(root, "client", "src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "__tests__" ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

const files = sourceFiles(clientSrc).map((file) => ({
  rel: path.relative(clientSrc, file).split(path.sep).join("/"),
  text: readFileSync(file, "utf8"),
}));

function filesMatching(pattern: RegExp) {
  return files.filter((f) => pattern.test(f.text)).map((f) => f.rel).sort();
}

const inClaims = (rel: string) => rel.startsWith("components/claims/");

describe("no certificate path bypasses the claim workspace", () => {
  it("never calls the retired single-invoice create endpoint", () => {
    expect(filesMatching(/create-certificat\b/)).toEqual([]);
  });

  it("creates invoice-backed certificates only from the claim workspace", () => {
    const users = filesMatching(/certificats\/from-invoices/);
    expect(users.length).toBeGreaterThan(0);
    expect(users.filter((rel) => !inClaims(rel))).toEqual([]);
  });

  it("creates deposit certificates only from the claim workspace", () => {
    const users = filesMatching(/acompte\/generate-certificat/);
    expect(users.length).toBeGreaterThan(0);
    expect(users.filter((rel) => !inClaims(rel))).toEqual([]);
  });

  it("confirms and approves invoices only through the claim workspace", () => {
    expect(filesMatching(/\/api\/invoices\/\$\{[^}]+\}\/(confirm|approve)\b/)).toEqual([]);
  });

  it("decides how a situation is billed only in the claim workspace", () => {
    const users = filesMatching(/\/api\/situations\/\$\{[^}]+\}\/(confirm|record-as-invoice|link-invoice)\b/);
    expect(users.filter((rel) => !inClaims(rel))).toEqual([]);
  });

  it("sends certificates only through the shared send hook", () => {
    expect(filesMatching(/certificats\/\$\{[^}]+\}\/send\b/)).toEqual(["hooks/use-invoice-aware-certificat-send.tsx"]);
  });

  it("uses the send hook only in the claim workspace and the certificate detail dialog", () => {
    const users = filesMatching(/use-invoice-aware-certificat-send/)
      .filter((rel) => rel !== "hooks/use-invoice-aware-certificat-send.tsx");
    expect(users.filter((rel) => !inClaims(rel))).toEqual(["components/certificats/CertificatDetailDialog.tsx"]);
  });

  it("no longer registers the single-invoice create route on the server", () => {
    const routes = readFileSync(path.join(root, "server", "routes", "certificats.ts"), "utf8");
    expect(routes).not.toMatch(/["'`]\/api\/invoices\/:id\/create-certificat["'`]/);
  });

  it("keeps the certificate dialog's fallback Send only while the certificate is undelivered", () => {
    const dialog = files.find((f) => f.rel === "components/certificats/CertificatDetailDialog.tsx");
    expect(dialog?.text).toMatch(/canSendCertificat\(deliveryCert\) && \(\s*<div[^>]*\s*data-testid=\{`notice-cert-detail-awaiting-email-/);
    // Both dialog hosts follow the live list, so the dialog updates after a send.
    for (const rel of ["pages/certificats.tsx", "pages/project-detail.tsx"]) {
      const host = files.find((f) => f.rel === rel);
      expect(host?.text).toMatch(/cert=\{\w+\?\.find\(\(c\) => c\.id === viewingCert\.id\) \?\? viewingCert\}/);
    }
  });
});
