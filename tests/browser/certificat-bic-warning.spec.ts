import { test, expect, type APIRequestContext } from "@playwright/test";
import { Client } from "pg";

/**
 * E2E coverage for the BIC-missing amber warning on the /certificats page
 * (task #489 — verifying task #487 wiring).
 *
 * Verifies:
 *   1. When a draft certificat belongs to a contractor without a SWIFT/BIC,
 *      the per-card warning `warning-bic-missing-card-<id>` is visible.
 *   2. When the same contractor's quotation is certified by hand (the
 *      manual exception), the inline form warning `warning-bic-missing-form` is visible.
 *
 * The contractor is created without a BIC (the field defaults to null), so
 * no direct DB manipulation is required for the main assertions.
 *
 * Requires NODE_ENV=development AND ENABLE_DEV_LOGIN_FOR_E2E=true plus
 * DATABASE_URL for seeding cleanup.
 */

interface SeededCert {
  id: number;
  certificateRef: string;
}

interface Seed {
  projectId: number;
  contractorId: number;
  cert: SeededCert;
  devisId?: number;
}

async function devLogin(api: APIRequestContext, email: string) {
  const res = await api.post("/api/auth/dev-login", { data: { email } });
  expect(
    res.ok(),
    `dev-login failed (${res.status()}). Is ENABLE_DEV_LOGIN_FOR_E2E=true?`,
  ).toBe(true);
}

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

async function seed(api: APIRequestContext, uniq: string): Promise<Omit<Seed, "cert">> {
  const project = await postOk<{ id: number }>(api, "/api/projects", {
    name: `BicWarn ${uniq}`,
    code: `BW-${uniq}`,
    clientName: "BIC Warn Client",
  });
  // Deliberately no `bic` field — contractor is created with bic = null
  const contractor = await postOk<{ id: number }>(api, "/api/contractors", {
    name: `NoBic Co ${uniq}`,
  });
  return { projectId: project.id, contractorId: contractor.id };
}

// The draft card only needs a row; insert it directly (the manual create
// endpoint now requires TVA evidence and a quotation context).
async function seedDraftCert(db: Client, s: Omit<Seed, "cert">): Promise<SeededCert> {
  const result = await db.query<SeededCert>(
    `INSERT INTO certificats
       (project_id, contractor_id, certificate_ref, total_works_ht,
        net_to_pay_ht, tva_amount, net_to_pay_ttc, status)
     VALUES ($1, $2, 'C1', '5000.00', '5000.00', '1000.00', '6000.00', 'draft')
     RETURNING id, certificate_ref AS "certificateRef"`,
    [s.projectId, s.contractorId],
  );
  return result.rows[0];
}



async function cleanup(db: Client, s: Seed | null) {
  if (!s) return;
  const stmts: Array<[string, unknown[]]> = [
    ["DELETE FROM certificats WHERE id = $1", [s.cert.id]],
    ["DELETE FROM devis WHERE project_id = $1", [s.projectId]],
    ["DELETE FROM projects WHERE id = $1", [s.projectId]],
    ["DELETE FROM contractors WHERE id = $1", [s.contractorId]],
  ];
  for (const [sql, params] of stmts) {
    try {
      await db.query(sql, params);
    } catch (err) {
      console.warn("[cert-bic-warning cleanup] swallowed:", (err as Error).message);
    }
  }
}

test.describe("Certificats — BIC-missing amber warning (task #489)", () => {
  test(
    "card warning shows for draft cert; form warning shows when contractor selected",
    async ({ browser }) => {
      const databaseUrl = process.env.DATABASE_URL;
      expect(databaseUrl, "DATABASE_URL must be set for this test").toBeTruthy();

      const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
      const email = `e2e-cert-bic-${uniq}@local.test`;
      const db = new Client({ connectionString: databaseUrl! });
      await db.connect();

      const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
      let s: Seed | null = null;

      try {
        await devLogin(context.request, email);
        const base = await seed(context.request, uniq);
        s = { ...base, cert: await seedDraftCert(db, base) };
        // Task #874 — creation starts from a signed quotation.
        const devis = await db.query<{ id: number }>(
          `INSERT INTO devis
             (project_id, contractor_id, devis_code, description_fr,
              amount_ht, amount_ttc, status, sign_off_stage)
           VALUES ($1, $2, $3, 'BIC warning devis', '5000.00', '6000.00', 'confirmed', 'client_signed_off')
           RETURNING id`,
          [s.projectId, s.contractorId, `BWD-${uniq}`],
        );
        s.devisId = devis.rows[0].id;

        const page = await context.newPage();
        await page.goto("/certificats");

        // ── Select the seeded project to narrow the card list ──────────────
        await page.getByTestId("select-project-filter").click();
        await page.getByRole("option", { name: new RegExp(`BW-${uniq}`) }).click();

        // ── 1. Card-level warning is visible on the draft cert ──────────────
        await expect(
          page.getByTestId(`card-certificat-${s.cert.id}`),
        ).toBeVisible();

        await expect(
          page.getByTestId(`warning-bic-missing-card-${s.cert.id}`),
        ).toBeVisible();

        // ── 2. Open the creation flow on the no-BIC contractor's quotation ──
        await page.getByTestId("button-new-certificat").click();
        await page.getByTestId(`button-certificat-context-global-${s.devisId}`).click();
        await page.getByTestId("button-router-manual-exception").click();
        await page
          .getByTestId("input-manual-exception-reason")
          .fill("E2E: no contractor invoice for this period.");
        await page.getByTestId("button-router-manual-continue").click();

        // The form-level warning should appear immediately
        await expect(
          page.getByTestId("warning-bic-missing-form"),
        ).toBeVisible();
      } finally {
        try {
          await cleanup(db, s);
        } finally {
          await db.end();
          await context.close();
        }
      }
    },
  );
});
