import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Saves the screens a reviewer needs. Playwright empties `test-results` before
// each run, so set SCREENSHOT_DIR to keep them. They show the test account's
// email address.
const directory = process.env.SCREENSHOT_DIR ?? "test-results/screenshots";

const configured = Boolean(
  process.env.E2E_BASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
);
const email = process.env.SLATE_TEST_USER_A_EMAIL ?? "";
const password = process.env.SLATE_TEST_USER_A_PASSWORD ?? "";

test.skip(!configured, "Not run: the Supabase settings are missing");
test.skip(
  !email || !password,
  "Not run: SLATE_TEST_USER_A_EMAIL and SLATE_TEST_USER_A_PASSWORD are not set",
);

const ISSUES = [
  { title: "Collect ideas for the next release", status: "Backlog", priority: "None" },
  { title: "Search misses titles with accents", status: "Backlog", priority: "High", label: "Bug" },
  { title: "Write the project README", status: "Todo", priority: "Low", label: "Docs" },
  { title: "Add a dark theme to the settings page", status: "Todo", priority: "Medium", label: "Feature" },
  { title: "Fix login redirect", status: "In Progress", priority: "Urgent", label: "Bug" },
  { title: "Set up the repository", status: "Done", priority: "None" },
];

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
];

async function choose(page: Page, property: string, value: string) {
  const dialog = page.getByRole("dialog", { name: "Create issue" });
  await dialog.getByRole("button", { name: new RegExp(`^${property}`) }).click();
  await page.getByRole("menuitemradio", { name: value }).click();
}

async function createIssue(page: Page, issue: (typeof ISSUES)[number]) {
  await page.getByRole("button", { name: "New issue" }).click();
  const dialog = page.getByRole("dialog", { name: "Create issue" });
  await dialog.getByLabel("Title").fill(issue.title);
  await dialog
    .getByLabel("Description")
    .fill("After signing in, users should return to the page they asked for.");
  await choose(page, "Status", issue.status);
  await choose(page, "Priority", issue.priority);
  if (issue.label) {
    await dialog.getByRole("button", { name: "Add labels" }).click();
    await page.getByPlaceholder("Find or create a label").fill(issue.label);
    // Either the existing label or the choice to create it.
    await page.getByRole("option").first().click();
    await expect(
      page.getByRole("option", { name: issue.label, exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await dialog.getByRole("button", { name: "Create issue" }).click();
  await expect(dialog).toBeHidden();
}

test("saves screenshots of the main screens", async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/issues");

  // Projects cannot be deleted, so each run adds one and archives it.
  const suffix = Math.floor(Math.random() * 36 ** 3).toString(36);
  const key = `WE${suffix.padStart(3, "0")}`.toUpperCase();
  const name = `Website ${key}`;
  await expect(async () => {
    await page.getByRole("button", { name: "Create project" }).first().click();
    await expect(page.getByLabel("Key", { exact: true })).toBeVisible({
      timeout: 500,
    });
  }).toPass();
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByLabel("Key", { exact: true }).fill(key);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create project" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  for (const issue of ISSUES) await createIssue(page, issue);

  const storageState = await context.storageState();
  for (const viewport of SIZES) {
    for (const colorScheme of ["light", "dark"] as const) {
      const sized = await browser.newContext({
        storageState,
        viewport,
        colorScheme,
        reducedMotion: "reduce",
      });
      const shot = await sized.newPage();
      const save = (screen: string) =>
        shot.screenshot({
          path: join(directory, `${screen}-${viewport.width}-${colorScheme}.png`),
          animations: "disabled",
        });

      await shot.goto(`/issues?project=${key}`);
      await expect(
        shot.getByRole("button", { name: /Fix login redirect$/ }),
      ).toBeVisible();
      await save("list");

      const palette = shot.getByRole("dialog", { name: "Command palette" });
      await expect(async () => {
        await shot.keyboard.press("Control+k");
        await expect(palette).toBeVisible({ timeout: 500 });
      }).toPass();
      await save("palette");

      await shot.goto(`/issues?project=${key}&view=board`);
      await expect(shot.getByRole("region", { name: /Done/ })).toBeAttached();
      await save("board");

      await shot.goto(`/issues?project=${key}&issue=${key}-5`);
      await expect(
        shot.getByRole("dialog", { name: `${key}-5` }),
      ).toBeVisible();
      await save("detail");
      await sized.close();
    }
  }

  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await page.getByRole("button", { name: "Archive project" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await context.close();
});
