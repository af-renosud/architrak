import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { Client } from "pg";

/**
 * Project page grouped into five stage tabs (Overview, Inbox, Quotations,
 * Invoicing, Fees). Old `?tab=` addresses — including those already sent in
 * emails (tab=devis, tab=factures, tab=intake) and item deep links — must
 * land on the new tab and the matching sub-view.
 *
 * Requires ENABLE_DEV_LOGIN_FOR_E2E=true and DATABASE_URL.
 */

async function devLogin(api: APIRequestContext, email: string) {
  const res = await api.post("/api/auth/dev-login", { data: { email } });
  expect(res.ok(), `dev-login failed (${res.status()})`).toBe(true);
}

async function expectSelected(page: Page, primary: string, sub?: string) {
  await expect(page.getByTestId(`tab-${primary}`)).toHaveAttribute("aria-selected", "true");
  if (sub) await expect(page.getByTestId(`tab-${sub}`)).toHaveAttribute("aria-selected", "true");
}

test("old project tab addresses open the right stage tab and view", async ({ browser }) => {
  test.setTimeout(240_000);
  const databaseUrl = process.env.DATABASE_URL;
  expect(databaseUrl, "DATABASE_URL must be set for this test").toBeTruthy();
  const db = new Client({ connectionString: databaseUrl });
  await db.connect();
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  const uniq = Date.now().toString(36);
  let projectId: number | null = null;
  let contractorId: number | null = null;
  let devisId: number | null = null;

  try {
    projectId = (await db.query<{ id: number }>(
      `INSERT INTO projects (name, code, client_name, status)
       VALUES ($1, $2, 'Stage tabs client', 'active') RETURNING id`,
      [`e2e-stage-tabs-${uniq}`, `STG-${uniq}`],
    )).rows[0].id;
    contractorId = (await db.query<{ id: number }>(
      `INSERT INTO contractors (name) VALUES ($1) RETURNING id`,
      [`e2e-stage-tabs-contractor-${uniq}`],
    )).rows[0].id;
    devisId = (await db.query<{ id: number }>(
      `INSERT INTO devis (project_id, contractor_id, devis_code, description_fr, amount_ht, amount_ttc, status)
       VALUES ($1, $2, $3, 'Stage tabs devis', '1000.00', '1200.00', 'pending') RETURNING id`,
      [projectId, contractorId, `STG.1.${uniq}`],
    )).rows[0].id;

    await devLogin(context.request, `stage-tabs-${uniq}@local.test`);
    const page = await context.newPage();
    const base = `/projets/${projectId}`;

    // Default: Overview with the needs-attention strip above the summary.
    await page.goto(base);
    await expectSelected(page, "overview");
    await expect(page.getByTestId("strip-needs-attention")).toBeVisible();
    for (const old of ["tab-lots", "tab-review", "tab-certificats"]) {
      await expect(page.getByTestId(old)).toHaveCount(0);
    }

    // Email links: tab=devis with a specific devis opens that quotation.
    await page.goto(`${base}?tab=devis&devis=${devisId}`);
    await expectSelected(page, "quotations", "devis");
    await expect(page.getByText("Check the source. Then decide.")).toBeVisible();

    // Item deep links without a tab still pick the right view.
    await page.goto(`${base}?devis=${devisId}`);
    await expectSelected(page, "quotations", "devis");
    await page.goto(`${base}?invoice=999999999`);
    await expectSelected(page, "payments", "factures");

    const oldToNew: [string, string, string | undefined][] = [
      ["factures", "payments", "factures"],
      ["certificats", "payments", "certificats"],
      ["intake", "inbox", "intake"],
      ["review", "inbox", "review"],
      ["communications", "inbox", "communications"],
      ["lots", "quotations", "lots"],
      ["planning-envelope", "quotations", "planning-envelope"],
      ["honoraires", "fees", undefined],
      ["resume", "overview", undefined],
    ];
    for (const [old, primary, sub] of oldToNew) {
      await page.goto(`${base}?tab=${old}`);
      await expectSelected(page, primary, sub);
    }

    // Switching writes the address; back returns to the previous view and
    // a primary tab reopens the last sub-view used in it.
    await page.goto(`${base}?tab=certificats`);
    await page.getByTestId("tab-quotations").click();
    await expect(page).toHaveURL(new RegExp(`${base}\\?tab=quotations&view=devis$`));
    await page.getByTestId("tab-lots").click();
    await expect(page).toHaveURL(/tab=quotations&view=lots$/);
    await page.goBack();
    await expectSelected(page, "quotations", "devis");
    await page.reload();
    await expectSelected(page, "quotations", "devis");
    await page.getByTestId("tab-lots").click();
    await page.getByTestId("tab-fees").click();
    await page.getByTestId("tab-quotations").click();
    await expectSelected(page, "quotations", "lots");
  } finally {
    await context.close();
    if (devisId) await db.query("DELETE FROM devis WHERE id = $1", [devisId]).catch(() => {});
    if (projectId) await db.query("DELETE FROM projects WHERE id = $1", [projectId]).catch(() => {});
    if (contractorId) await db.query("DELETE FROM contractors WHERE id = $1", [contractorId]).catch(() => {});
    await db.end();
  }
});
