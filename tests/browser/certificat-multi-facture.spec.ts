import { test, expect, type APIRequestContext } from "@playwright/test";
import { Client } from "pg";

/**
 * E2E coverage for multi-facture certificats (grouped certificat de paiement).
 *
 * Grouped creation now lives in the claim workspace; the Factures tab no
 * longer offers selection checkboxes or a grouped dialog.
 *
 * Verifies:
 *   1. The Factures tab has no selection checkbox or grouped-create button.
 *   2. The grouped workspace endpoint creates ONE certificat; both cards show
 *      the SAME certified badge ref; DB holds exactly one certificat with two
 *      certificat_sources invoice rows.
 *   3. API: a mixed-TVA selection is refused with 409 TVA_MIXED.
 *
 * Seeds via direct pg; cleans up in finally. Requires NODE_ENV=development,
 * ENABLE_DEV_LOGIN_FOR_E2E=true, DATABASE_URL.
 */

const SEED_PREFIX = "e2e-cert-multi-";

interface Seeded {
  projectId: number;
  contractorId: number;
  devisId: number;
  invoiceIds: number[]; // [inv20a, inv20b, inv10mixed]
}

async function seed(db: Client, uniq: string): Promise<Seeded> {
  const projRes = await db.query<{ id: number }>(
    `INSERT INTO projects (name, code, client_name, status)
     VALUES ($1, $2, 'E2E Test Client', 'active') RETURNING id`,
    [`${SEED_PREFIX}project-${uniq}`, `${SEED_PREFIX}${uniq}`],
  );
  const projectId = projRes.rows[0].id;

  const ctorRes = await db.query<{ id: number }>(
    `INSERT INTO contractors (name, iban) VALUES ($1, 'FR7630006000011234567890189') RETURNING id`,
    [`${SEED_PREFIX}contractor-${uniq}`],
  );
  const contractorId = ctorRes.rows[0].id;

  await db.query(
    `INSERT INTO marches
       (project_id, contractor_id, total_ht, total_ttc, retenue_garantie_percent, status)
     VALUES ($1, $2, '20000.00', '24000.00', '5.00', 'active')`,
    [projectId, contractorId],
  );

  const devisRes = await db.query<{ id: number }>(
    `INSERT INTO devis
       (project_id, contractor_id, devis_code, description_fr,
        amount_ht, amount_ttc, status, sign_off_stage)
     VALUES ($1, $2, $3, 'E2E multi test devis',
             '15000.00', '18000.00', 'confirmed', 'client_signed_off')
     RETURNING id`,
    [projectId, contractorId, `${SEED_PREFIX}D-${uniq}`],
  );
  const devisId = devisRes.rows[0].id;

  const invoiceIds: number[] = [];
  const rows: Array<[string, string, string, string]> = [
    // [number suffix, ht, tva, ttc] — two at 20%, one at 10% (mixed offender)
    ["A", "2000.00", "400.00", "2400.00"],
    ["B", "3000.00", "600.00", "3600.00"],
    ["C", "1000.00", "100.00", "1100.00"],
  ];
  for (const [sfx, ht, tva, ttc] of rows) {
    const invRes = await db.query<{ id: number }>(
      `INSERT INTO invoices
         (devis_id, contractor_id, project_id,
          invoice_number, amount_ht, tva_amount, amount_ttc, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'approved')
       RETURNING id`,
      [devisId, contractorId, projectId, `${SEED_PREFIX}INV-${sfx}-${uniq}`, ht, tva, ttc],
    );
    invoiceIds.push(invRes.rows[0].id);
  }

  return { projectId, contractorId, devisId, invoiceIds };
}

async function cleanup(db: Client, s: Seeded | null): Promise<void> {
  if (!s) return;
  await db
    .query(
      `DELETE FROM certificat_sources
       WHERE certificat_id IN (SELECT id FROM certificats WHERE project_id = $1)`,
      [s.projectId],
    )
    .catch((e: Error) => console.warn("[cert-multi cleanup] certificat_sources:", e.message));
  await db
    .query(`DELETE FROM certificats WHERE project_id = $1`, [s.projectId])
    .catch((e: Error) => console.warn("[cert-multi cleanup] certificats:", e.message));
  await db
    .query(`DELETE FROM projects WHERE id = $1`, [s.projectId])
    .catch((e: Error) => console.warn("[cert-multi cleanup] projects:", e.message));
  await db
    .query(`DELETE FROM contractors WHERE id = $1`, [s.contractorId])
    .catch((e: Error) => console.warn("[cert-multi cleanup] contractors:", e.message));
}

async function devLogin(api: APIRequestContext, email: string) {
  const res = await api.post("/api/auth/dev-login", { data: { email } });
  expect(res.ok(), `dev-login failed (${res.status()}). Is ENABLE_DEV_LOGIN_FOR_E2E=true?`).toBe(true);
}

test.describe("Multi-facture certificats — grouped creation", () => {
  test("select 2 factures → grouped dialog → one cert with 2 source rows; mixed TVA refused via API", async ({ browser }) => {
    const databaseUrl = process.env.DATABASE_URL;
    expect(databaseUrl, "DATABASE_URL must be set for this test").toBeTruthy();

    const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
    const email = `${SEED_PREFIX}${uniq}@local.test`;
    const db = new Client({ connectionString: databaseUrl! });
    await db.connect();

    const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    let s: Seeded | null = null;

    try {
      await devLogin(context.request, email);
      s = await seed(db, uniq);
      const [invA, invB, invC] = s.invoiceIds;

      // ── 4 (API first, read-only): mixed-TVA selection refused ─────────────
      const mixedRes = await context.request.post(
        `/api/projects/${s.projectId}/certificats/from-invoices`,
        { data: { invoiceIds: [invA, invC] } },
      );
      expect(mixedRes.status()).toBe(409);
      const mixedBody = await mixedRes.json();
      expect(mixedBody.code).toBe("TVA_MIXED");

      const page = await context.newPage();
      await page.goto(`/projets/${s.projectId}?tab=factures`);

      // ── 1. No selection or grouped creation on the Factures tab ───────────
      await expect(page.getByTestId(`link-facture-open-claim-${invA}`)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId(`checkbox-select-facture-${invA}`)).toHaveCount(0);
      await expect(page.getByTestId("button-create-certificat-multi")).toHaveCount(0);

      // ── 2. Grouped creation through the workspace endpoint ────────────────
      const created = await context.request.post(
        `/api/projects/${s.projectId}/certificats/from-invoices`,
        { data: { invoiceIds: [invA, invB] } },
      );
      expect(created.status()).toBe(201);
      await page.goto(`/projets/${s.projectId}?tab=factures`);

      const badgeA = page.getByTestId(`badge-certified-facture-${invA}`);
      const badgeB = page.getByTestId(`badge-certified-facture-${invB}`);
      await expect(badgeA).toBeVisible({ timeout: 10_000 });
      await expect(badgeB).toBeVisible({ timeout: 10_000 });
      const refA = (await badgeA.innerText()).replace(/^.*—\s*/, "").trim();
      const refB = (await badgeB.innerText()).replace(/^.*—\s*/, "").trim();
      expect(refA).toBe(refB);

      // DB: exactly one certificat, with exactly the two invoice source rows.
      const certRows = await db.query<{ id: number }>(
        `SELECT id FROM certificats WHERE project_id = $1 AND status != 'superseded'`,
        [s.projectId],
      );
      expect(certRows.rows.length).toBe(1);
      const srcRows = await db.query<{ invoice_id: number }>(
        `SELECT invoice_id FROM certificat_sources WHERE certificat_id = $1 ORDER BY invoice_id`,
        [certRows.rows[0].id],
      );
      expect(srcRows.rows.map((r) => r.invoice_id)).toEqual([invA, invB].sort((a, b) => a - b));
    } finally {
      try {
        await cleanup(db, s);
      } finally {
        await db.end();
        await context.close();
      }
    }
  });
});
