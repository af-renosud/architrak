import { test, expect, type APIRequestContext } from "@playwright/test";
import { Client } from "pg";

/**
 * Task #539 — "Awaiting certificat send" dashboard alert + per-devis
 * certificat section.
 *
 * Verifies:
 *   1. A direct ready → sent PATCH is rejected.
 *   2. Dashboard shows the amber awaiting-email card for a legacy false-sent
 *      certificat and identifies it as not emailed.
 *   3. Clicking the card opens the dialog listing the certificat with
 *      project name, ref, contractor and a per-row Open link (no send here).
 *   4. Recovery send lives in the certificate detail dialog; the devis panel links to it.
 *
 * The actual send action reuses the long-standing send endpoint (already
 * covered elsewhere) and requires the PDF seal pipeline, so it is not
 * exercised here.
 *
 * Requires NODE_ENV=development AND ENABLE_DEV_LOGIN_FOR_E2E=true plus
 * DATABASE_URL for seeding.
 */

async function postOk<T = unknown>(
  api: APIRequestContext,
  url: string,
  body: unknown,
): Promise<T> {
  const res = await api.post(url, { data: body });
  expect(
    res.ok(),
    `${url} failed: ${res.status()} ${(await res.text()).slice(0, 300)}`,
  ).toBe(true);
  return (await res.json()) as T;
}

interface Seed {
  projectId: number;
  contractorId: number;
  devisId: number;
  certId: number;
  lotId: number;
}

async function cleanup(db: Client, s: Seed | null) {
  if (!s) return;
  const stmts: Array<[string, unknown[]]> = [
    ["DELETE FROM certificats WHERE id = $1", [s.certId]],
    ["DELETE FROM devis_translations WHERE devis_id = $1", [s.devisId]],
    ["DELETE FROM devis WHERE id = $1", [s.devisId]],
    ["DELETE FROM lots WHERE id = $1", [s.lotId]],
    ["DELETE FROM projects WHERE id = $1", [s.projectId]],
    ["DELETE FROM contractors WHERE id = $1", [s.contractorId]],
  ];
  for (const [sql, params] of stmts) {
    try {
      await db.query(sql, params);
    } catch (err) {
      console.warn("[unsent-cert cleanup] swallowed:", (err as Error).message);
    }
  }
}

test.describe("Unsent certificats — dashboard alert + devis panel (task #539)", () => {
  test("dashboard card, dialog row, and devis certificat section appear", async ({ browser }) => {
    const databaseUrl = process.env.DATABASE_URL;
    expect(databaseUrl, "DATABASE_URL must be set for this test").toBeTruthy();

    const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
    const email = `e2e-unsent-cert-${uniq}@local.test`;
    const db = new Client({ connectionString: databaseUrl! });
    await db.connect();

    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    let s: Seed | null = null;

    try {
      const api = context.request;
      const login = await api.post("/api/auth/dev-login", { data: { email } });
      expect(login.ok(), `dev-login failed (${login.status()})`).toBe(true);

      const project = await postOk<{ id: number }>(api, "/api/projects", {
        name: `UnsentCert ${uniq}`,
        code: `UC-${uniq}`,
        clientName: "Unsent Cert Client",
      });
      const contractor = await postOk<{ id: number }>(api, "/api/contractors", {
        name: `UnsentCert Co ${uniq}`,
      });
      const lot = await postOk<{ id: number }>(api, `/api/projects/${project.id}/lots`, {
        lotNumber: "01",
        descriptionFr: "Plomberie",
        descriptionUk: "Plumbing",
      });
      const devis = await postOk<{ id: number }>(api, `/api/projects/${project.id}/devis`, {
        contractorId: contractor.id,
        devisCode: `UC-DEV-${uniq}`,
        descriptionFr: "Travaux de plomberie",
        descriptionUk: "Plumbing works",
        amountHt: "1000.00",
        amountTtc: "1200.00",
        invoicingMode: "mode_b",
        lotId: lot.id,
      });
      // Signed-off devis so the panel's stage gate passes.
      await db.query(
        `UPDATE devis SET sign_off_stage = 'client_signed_off' WHERE id = $1`,
        [devis.id],
      );
      const cert = await postOk<{ id: number; certificateRef: string }>(
        api,
        `/api/projects/${project.id}/certificats`,
        {
          contractorId: contractor.id,
          contextDevisId: devis.id,
          manualExceptionReason: "E2E seed: no contractor invoice for this period.",
          totalWorksHt: "1000.00",
          pvMvAdjustment: "0.00",
          previousPayments: "0.00",
          retenueGarantie: "0.00",
          status: "ready",
        },
      );
      s = { projectId: project.id, contractorId: contractor.id, devisId: devis.id, certId: cert.id, lotId: lot.id };

      const rejected = await api.patch(`/api/certificats/${cert.id}`, {
        data: { status: "sent" },
      });
      expect(rejected.status()).toBe(409);
      expect((await rejected.json()).code).toBe("CERTIFICAT_SENT_BY_EMAIL_ONLY");

      // Simulate the historical state that existed before direct transitions
      // were blocked: status says sent, but no certificat_sent evidence exists.
      await db.query(`UPDATE certificats SET status = 'sent' WHERE id = $1`, [cert.id]);

      const page = await context.newPage();

      // ── 1+2. Dashboard card and dialog ──────────────────────────────────
      await page.goto("/");
      await expect(page.getByTestId("card-unsent-certificats")).toBeVisible();
      await page.getByTestId("card-unsent-certificats").click();
      await expect(page.getByTestId("dialog-unsent-certificats")).toBeVisible();
      const row = page.getByTestId(`row-unsent-certificat-${cert.id}`);
      await expect(row).toBeVisible();
      await expect(row).toContainText(`UnsentCert ${uniq}`);
      await expect(row).toContainText(`UnsentCert Co ${uniq}`);
      await expect(page.getByTestId(`label-false-sent-certificat-${cert.id}`)).toHaveText(
        "Marked sent · not emailed",
      );
      await expect(page.getByTestId(`link-open-unsent-certificat-${cert.id}`)).toHaveAttribute(
        "href",
        `/certificats?projectId=${project.id}&certificatId=${cert.id}`,
      );
      await expect(page.getByTestId(`button-send-unsent-certificat-${cert.id}`)).toHaveCount(0);
      await page.keyboard.press("Escape");

      // ── 3. Project certificat tab + detail recovery ─────────────────────
      await page.goto(`/projets/${project.id}`);
      await page.getByTestId("tab-payments").click();
      await page.getByTestId("tab-certificats").click();
      const certCard = page.getByTestId(`card-certificat-tab-${cert.id}`);
      await expect(certCard.getByTestId(`badge-cert-not-emailed-tab-${cert.id}`)).toBeVisible();
      await expect(certCard.getByTestId(`button-send-cert-tab-${cert.id}`)).toHaveCount(0);
      await certCard.getByTestId(`button-view-cert-tab-${cert.id}`).click();
      await expect(page.getByTestId(`notice-cert-detail-awaiting-email-${cert.id}`)).toContainText(
        "marked Sent",
      );
      await expect(page.getByTestId(`button-send-cert-detail-${cert.id}`)).toBeVisible();
      await page.keyboard.press("Escape");

      // ── 4. Devis certificat section ─────────────────────────────────────
      await page.getByTestId("tab-quotations").click();
      await page.getByTestId("tab-devis").click();
      await page.getByTestId(`row-devis-toggle-${devis.id}`)
        // Click the devis code: the row centre holds the client-budget control.
        .getByText(`UC-DEV-${uniq}`, { exact: true })
        .first()
        .click();
      await expect(page.getByTestId(`panel-certificat-${devis.id}`)).toBeVisible();
      await expect(page.getByTestId(`row-devis-certificat-${cert.id}`)).toBeVisible();
      await expect(page.getByTestId(`badge-devis-cert-not-emailed-${cert.id}`)).toBeVisible();
      await expect(page.getByTestId(`link-devis-cert-open-${cert.id}`)).toBeVisible();
      await expect(page.getByTestId(`button-devis-send-cert-${cert.id}`)).toHaveCount(0);
    } finally {
      await cleanup(db, s);
      await db.end();
      await context.close();
    }
  });
});
