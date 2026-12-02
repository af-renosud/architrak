import { test, expect, type APIRequestContext } from "@playwright/test";

/**
 * The simplified sidebar and the single Inbox:
 *   - grouped sidebar (Work / Money / Reference) with one Inbox entry;
 *   - every old address (/documents, /communications, with query strings)
 *     forwards to the matching Inbox view;
 *   - the Inbox remembers the last view used;
 *   - Settings lists the operator pages, which keep their own addresses.
 *
 * Requires ENABLE_DEV_LOGIN_FOR_E2E=true.
 */

async function devLogin(api: APIRequestContext, email: string) {
  const res = await api.post("/api/auth/dev-login", { data: { email } });
  expect(res.ok(), `dev-login failed (${res.status()})`).toBe(true);
}

test("old addresses land on the right Inbox view and the sidebar is grouped", async ({ page }) => {
  await devLogin(page.request, "inbox-nav-e2e@renosud.com");

  await page.goto("/");
  for (const group of ["work", "money", "reference"]) {
    await expect(page.getByTestId(`nav-group-${group}`)).toBeVisible();
  }
  await expect(page.getByTestId("link-nav-dashboard")).toContainText("Today");
  await expect(page.getByTestId("link-nav-documents")).toHaveCount(0);
  await expect(page.getByTestId("link-nav-communications")).toHaveCount(0);

  await page.goto("/documents?filter=needs_attention");
  await expect(page).toHaveURL(/\/inbox\?view=documents&filter=needs_attention$/);
  await expect(page.getByTestId("inbox-view-documents")).toBeVisible();
  await expect(page.getByTestId("select-status-filter")).toContainText("Needs Attention");
  await expect(page.locator("a:has([data-testid=link-nav-inbox])")).toHaveAttribute("aria-current", "page");

  await page.goto("/communications");
  await expect(page).toHaveURL(/\/inbox\?view=messages$/);
  await expect(page.getByTestId("inbox-view-messages")).toBeVisible();

  // Last view used is remembered when opening the Inbox from the sidebar.
  await page.goto("/");
  await page.getByTestId("link-nav-inbox").click();
  await expect(page.getByTestId("inbox-view-messages")).toBeVisible();

  await page.getByTestId("tab-inbox-documents").click();
  await expect(page).toHaveURL(/\/inbox\?view=documents$/);
  await expect(page.getByTestId("inbox-view-documents")).toBeVisible();
  await page.goto("/inbox");
  await expect(page.getByTestId("inbox-view-documents")).toBeVisible();

  // Operator pages are reachable from Settings and keep their addresses.
  await page.goto("/settings");
  await expect(page.getByTestId("section-settings-operations")).toBeVisible();
  await page.getByTestId("link-settings-ops-webhook-dlq").click();
  await expect(page).toHaveURL(/\/admin\/ops\/webhook-dlq$/);
  await expect(page.getByTestId("nav-ops-admin")).toBeVisible();
  await expect(page.locator("a:has([data-testid=link-nav-settings])")).toHaveAttribute("aria-current", "page");
});
