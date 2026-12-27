import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

const configured = Boolean(
  process.env.E2E_BASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
);
const email = process.env.SLATE_TEST_USER_A_EMAIL ?? "";
const password = process.env.SLATE_TEST_USER_A_PASSWORD ?? "";

const NO_SUPABASE = "Not run: the Supabase settings are missing";
const NO_USER =
  "Not run: SLATE_TEST_USER_A_EMAIL and SLATE_TEST_USER_A_PASSWORD are not set";

async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/issues");
}

/** Simulates a session expiring while the user has an unsaved form open. */
async function expireSession(page: Page) {
  const cookies = (await page.context().cookies()).filter((cookie) =>
    /^sb-.+-auth-token(?:\.\d+)?$/.test(cookie.name),
  );
  expect(cookies.length).toBeGreaterThan(0);
  cookies.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const value = cookies.map((cookie) => cookie.value).join("");
  expect(value.startsWith("base64-")).toBe(true);
  const session = JSON.parse(
    Buffer.from(value.slice(7), "base64url").toString("utf8"),
  );
  session.expires_at = Math.floor(Date.now() / 1000) - 60;
  session.refresh_token = "expired-browser-test-refresh-token";
  const encoded = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
  const base = cookies[0].name.replace(/\.\d+$/, "");
  for (const cookie of cookies) {
    await page.context().clearCookies({ name: cookie.name });
  }
  const chunks = encoded.match(/.{1,3180}/g)!;
  await page.context().addCookies(chunks.map((value, index) => ({
    ...cookies[0],
    name: chunks.length === 1 ? base : `${base}.${index}`,
    value,
  })));
}

/** Loads the workspace and waits until it reacts to keys. */
async function openWorkspace(page: Page, query = "") {
  await page.goto(`/issues${query}`);
  const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(async () => {
    await page.keyboard.press("?");
    await expect(help).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();
}

/** Projects cannot be deleted, so each run needs keys that are still free. */
function newKey() {
  const suffix = Math.floor(Math.random() * 36 ** 4).toString(36);
  return `E${suffix.padStart(4, "0")}`.toUpperCase();
}

async function createProject(page: Page, key: string) {
  await page.getByRole("button", { name: "Create project" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Create project" });
  await dialog.getByLabel("Name").fill(`Browser test ${key}`);
  await dialog.getByLabel("Key", { exact: true }).fill(key);
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(heading(page)).toHaveText(`Browser test ${key}`);
}

async function archiveProject(page: Page, key: string) {
  await page
    .getByRole("button", { name: `Actions for Browser test ${key}` })
    .click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Archive project" }).click();
  await expect(dialog).toBeHidden();
}

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const issueButton = (page: Page, title: string) =>
  page.getByRole("button", { name: new RegExp(`^E\\w{4}-\\d+ ${title}$`) });
const search = (page: Page) => page.getByRole("searchbox");

/** Creates an issue in the open project and returns its identifier. */
async function createIssue(page: Page, title: string): Promise<string> {
  await page.getByRole("button", { name: "New issue" }).click();
  const dialog = page.getByRole("dialog", { name: "Create issue" });
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByRole("button", { name: "Create issue" }).click();
  await expect(dialog).toBeHidden();
  return identifierOf(page, title);
}

async function identifierOf(page: Page, title: string): Promise<string> {
  const text = await issueButton(page, title).innerText();
  return text.trim().split(/\s/)[0];
}

async function openIssue(page: Page, title: string) {
  await issueButton(page, title).click();
  const sheet = page.getByRole("dialog", { name: /^E\w{4}-\d+$/ });
  await expect(sheet).toBeVisible();
  return sheet;
}

function pageOverflow(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
}

test.describe("without Supabase settings", () => {
  test.skip(configured, "Not run: the Supabase settings are present");

  test("explains that Slate is not configured and shows no form", async ({
    page,
  }) => {
    await page.goto("/issues");
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByText("Slate is not configured")).toBeVisible();
    await expect(page.getByLabel("Password")).toHaveCount(0);
  });
});

test.describe("signed out", () => {
  test.skip(!configured, NO_SUPABASE);

  test("sends workspace visitors to sign-in", async ({ page }) => {
    await page.goto("/issues?project=KEY");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("explains a failed sign-in and keeps the email", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill("nobody@example.com");
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: /\w/ }),
    ).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveValue("nobody@example.com");
  });

  test("offers a new email after an invalid confirmation link", async ({
    page,
  }) => {
    await page.goto("/auth/confirm?token_hash=invalid&type=email");
    await expect(page).toHaveURL(/error=link_invalid/);
    await page.getByRole("main").getByRole("link", { name: /new/i }).click();
    await expect(page).toHaveURL(/\/check-email/);
  });
});

test.describe("signed in", () => {
  test.skip(!configured, NO_SUPABASE);
  test.skip(!email || !password, NO_USER);

  const key = newKey();
  let session: Awaited<ReturnType<BrowserContext["storageState"]>>;
  let page: Page;

  const newPage = async (browser: Browser, options = {}) => {
    const context = await browser.newContext({
      storageState: session,
      ...options,
    });
    return context.newPage();
  };

  // One sign-in for all tests, because Supabase limits how many are allowed.
  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const setup = await context.newPage();
    await signIn(setup);
    session = await context.storageState();
    await openWorkspace(setup);
    await createProject(setup, key);
    await context.close();
  });

  test.afterAll(async ({ browser }) => {
    if (!session) return;
    const cleanup = await newPage(browser);
    await openWorkspace(cleanup);
    await archiveProject(cleanup, key);
    await cleanup.context().close();
  });

  test.beforeEach(async ({ browser }) => {
    page = await newPage(browser);
  });

  test.afterEach(async () => {
    await page.context().close();
  });

  test("signs in and out", async () => {
    await page.context().clearCookies();
    await signIn(page);
    await openWorkspace(page);
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await page.waitForURL("**/sign-in");
    await page.goto("/issues");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("keeps a new issue draft when the session cannot refresh", async () => {
    await openWorkspace(page, `?project=${key}`);
    await page.getByRole("button", { name: "New issue" }).click();
    const dialog = page.getByRole("dialog", { name: "Create issue" });
    await dialog.getByLabel("Title").fill("Unsaved session-expiry draft");
    await dialog.getByLabel("Description").fill("Keep this description too");
    await expireSession(page);
    await dialog.getByRole("button", { name: "Create issue" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Your session has ended");
    await expect(page).toHaveURL(/\/issues/);
    await expect(dialog.getByLabel("Title")).toHaveValue("Unsaved session-expiry draft");
    await expect(dialog.getByLabel("Description")).toHaveValue("Keep this description too");
  });

  test("keeps an edited issue draft when the session cannot refresh", async () => {
    await openWorkspace(page, `?project=${key}`);
    await createIssue(page, "Session-expiry original");
    const sheet = await openIssue(page, "Session-expiry original");
    await sheet.getByLabel("Title").fill("Unsaved session-expiry edit");
    await sheet.getByLabel("Description").fill("Keep the edited description");
    await expireSession(page);
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet.getByRole("alert")).toContainText("Your session has ended");
    await expect(page).toHaveURL(/\/issues/);
    await expect(sheet.getByLabel("Title")).toHaveValue("Unsaved session-expiry edit");
    await expect(sheet.getByLabel("Description")).toHaveValue("Keep the edited description");
  });

  test("validates, renames and archives a project", async () => {
    const other = newKey();
    await openWorkspace(page);
    await page.getByRole("button", { name: "Create project" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Create project" });
    const name = dialog.getByLabel("Name");
    const keyField = dialog.getByLabel("Key", { exact: true });
    const submit = dialog.getByRole("button", { name: "Create project" });

    await submit.click();
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await name.fill(`Browser test ${other}`);
    await keyField.fill("1");
    await submit.click();
    await expect(keyField).toHaveAttribute("aria-invalid", "true");
    await keyField.fill(key);
    await submit.click();
    await expect(dialog.getByText(/already/)).toBeVisible();
    await keyField.fill(other);
    await submit.click();
    await expect(heading(page)).toHaveText(`Browser test ${other}`);
    await createIssue(page, "Kept for reading");

    const actions = `Actions for Browser test ${other}`;
    await page.getByRole("button", { name: actions }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    const rename = page.getByRole("dialog", { name: "Rename project" });
    await rename.getByRole("textbox", { name: "Name" }).fill(`Browser test ${other} renamed`);
    await rename.getByRole("button", { name: "Save" }).click();
    await expect(heading(page)).toHaveText(`Browser test ${other} renamed`);

    await archiveProject(page, `${other} renamed`);
    await openWorkspace(page, `?project=${other}`);
    await expect(page.getByRole("button", { name: "New issue" })).toHaveCount(0);
    const sheet = await openIssue(page, "Kept for reading");
    await expect(sheet.getByText(/archived.*read-only/)).toBeVisible();
    await expect(sheet.getByRole("textbox")).toHaveCount(0);
    await expect(
      sheet.getByRole("button", { name: "Delete issue" }),
    ).toHaveCount(0);
  });

  test("creates an issue with a new label that survives a refresh", async () => {
    await openWorkspace(page, `?project=${key}`);
    await page.keyboard.press("c");
    const dialog = page.getByRole("dialog", { name: "Create issue" });
    const submit = dialog.getByRole("button", { name: "Create issue" });
    await dialog.getByLabel("Title").fill("   ");
    await submit.click();
    await expect(dialog.getByLabel("Title")).toHaveAttribute(
      "aria-invalid",
      "true",
    );

    await dialog.getByLabel("Title").fill("Created in a browser");
    await dialog.getByLabel("Description").fill("First line\nSecond line");
    await dialog.getByRole("button", { name: /^Priority/ }).click();
    await page.getByRole("menuitemradio", { name: "High" }).click();
    await dialog.getByRole("button", { name: "Add labels" }).click();
    const label = `label ${key}`;
    await page.getByPlaceholder("Find or create a label").fill(label);
    await page.getByRole("option", { name: label }).click();
    await expect(
      page.getByRole("option", { name: label, exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await submit.click();
    await expect(dialog).toBeHidden();
    const identifier = await identifierOf(page, "Created in a browser");

    await openWorkspace(page, `?project=${key}`);
    const sheet = await openIssue(page, "Created in a browser");
    await expect(sheet.getByRole("heading", { level: 2 })).toHaveText(
      identifier,
    );
    await expect(sheet.getByLabel("Description")).toHaveValue(
      "First line\nSecond line",
    );
    await expect(sheet.getByRole("button", { name: /^Status/ })).toHaveText(
      "Backlog",
    );
    await expect(sheet.getByRole("button", { name: /^Priority/ })).toHaveText(
      "High",
    );
    await expect(sheet.getByText(label)).toBeVisible();

    // Removing the label persists too.
    await sheet.getByRole("button", { name: "Edit labels" }).click();
    await page.getByRole("option", { name: label, exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(sheet.getByRole("button", { name: "Add labels" })).toBeVisible();
    await page.reload();
    await expect(sheet.getByRole("button", { name: "Add labels" })).toBeVisible();
  });

  test("edits an issue and returns to the same view", async () => {
    await openWorkspace(page, `?project=${key}`);
    await createIssue(page, "Before the edit");
    const query = `?project=${key}&view=board&q=edit&status=backlog`;
    await openWorkspace(page, query);
    const viewUrl = page.url();
    const sheet = await openIssue(page, "Before the edit");
    const title = sheet.getByLabel("Title");
    const save = sheet.getByRole("button", { name: "Save" });

    await title.fill(" ");
    await save.click();
    await expect(title).toHaveAttribute("aria-invalid", "true");
    await title.fill("After the edit");
    await save.click();
    await expect(sheet.getByText("Saved", { exact: true })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    expect(page.url()).toBe(viewUrl);
    await expect(issueButton(page, "After the edit")).toBeFocused();
    await page.reload();
    await expect(issueButton(page, "After the edit")).toBeVisible();
  });

  test("moves focus into an issue opened from its message", async () => {
    await openWorkspace(page, `?project=${key}`);
    const identifier = await createIssue(page, "Opened from a message");
    await page.getByRole("button", { name: "Open", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: identifier });
    await expect(sheet).toBeFocused();
    // The message returns focus to the page as it leaves.
    await page.mouse.move(0, 0);
    await expect(page.getByText(`${identifier} created`)).toHaveCount(0);
    await expect(sheet).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("keeps the text of a failed save and can retry", async () => {
    await openWorkspace(page, `?project=${key}`);
    await createIssue(page, "Saved while offline");
    const sheet = await openIssue(page, "Saved while offline");
    const title = sheet.getByLabel("Title");
    const save = sheet.getByRole("button", { name: "Save" });

    await page.context().setOffline(true);
    await title.fill("Saved after a retry");
    await save.click();
    await expect(sheet.getByRole("alert")).toContainText("could not be reached");
    await expect(title).toHaveValue("Saved after a retry");
    await expect(sheet.getByText("Saved", { exact: true })).toHaveCount(0);

    await page.context().setOffline(false);
    await save.click();
    await expect(sheet.getByText("Saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(title).toHaveValue("Saved after a retry");
  });

  test("deletes only after confirmation and never reuses the number", async () => {
    await openWorkspace(page, `?project=${key}`);
    const deleted = await createIssue(page, "To be deleted");
    const sheet = await openIssue(page, "To be deleted");
    const confirm = page.getByRole("alertdialog");

    await sheet.getByRole("button", { name: "Delete issue" }).click();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toBeHidden();
    await expect(sheet.getByLabel("Title")).toHaveValue("To be deleted");

    await sheet.getByRole("button", { name: "Delete issue" }).click();
    await confirm.getByRole("button", { name: "Delete issue" }).click();
    await expect(sheet).toBeHidden();
    await expect(issueButton(page, "To be deleted")).toHaveCount(0);
    await page.getByRole("button", { name: "Board", exact: true }).click();
    await expect(page.getByRole("region", { name: /Backlog/ })).toBeVisible();
    await expect(issueButton(page, "To be deleted")).toHaveCount(0);

    await openWorkspace(page, `?project=${key}`);
    await expect(issueButton(page, "To be deleted")).toHaveCount(0);
    const next = await createIssue(page, "Created after a delete");
    const numberOf = (identifier: string) => Number(identifier.split("-")[1]);
    expect(numberOf(next)).toBe(numberOf(deleted) + 1);
  });

  test("changes status with the keyboard in both views", async () => {
    await openWorkspace(page, `?project=${key}`);
    const identifier = await createIssue(page, "Moved by keyboard");
    const status = (name: string) =>
      page.getByRole("button", {
        name: `Status of ${identifier}: ${name}`,
        exact: true,
      });
    const choose = async (current: string, path: string[]) => {
      await status(current).focus();
      await page.keyboard.press("Enter");
      // The menu opens on its first item. The highlight moves a moment after
      // each key press.
      for (const [index, name] of path.entries()) {
        if (index > 0) await page.keyboard.press("ArrowDown");
        await expect(page.getByRole("menuitemradio", { name })).toBeFocused();
      }
      await page.keyboard.press("Enter");
    };

    await choose("Backlog", ["Backlog", "Todo"]);
    await expect(status("Todo")).toBeVisible();

    await page.getByRole("button", { name: "Board", exact: true }).click();
    const column = (name: RegExp) => page.getByRole("region", { name });
    await expect(
      column(/^Todo/).getByRole("button", { name: /Moved by keyboard/ }),
    ).toBeVisible();
    await choose("Todo", ["Backlog", "Todo", "In Progress"]);
    await expect(
      column(/^In Progress/).getByRole("button", { name: /Moved by keyboard/ }),
    ).toBeVisible();

    await page.getByRole("button", { name: "List", exact: true }).click();
    await expect(status("In Progress")).toBeVisible();
    await page.reload();
    await expect(status("In Progress")).toBeVisible();
  });

  test("combines search and filters, and clears them", async () => {
    await openWorkspace(page, `?project=${key}`);
    const identifier = await createIssue(page, "Findable one");
    await createIssue(page, "Findable two");
    await page
      .getByRole("button", { name: `Status of ${identifier}: Backlog` })
      .click();
    await page.getByRole("menuitemradio", { name: "Done" }).click();
    await expect(
      page.getByRole("button", { name: `Status of ${identifier}: Done` }),
    ).toBeVisible();

    const one = issueButton(page, "Findable one");
    const two = issueButton(page, "Findable two");
    await search(page).fill("FINDABLE");
    await expect(one).toBeVisible();
    await expect(two).toBeVisible();

    await page.getByRole("button", { name: "Filter", exact: true }).click();
    await page.getByRole("menuitemcheckbox", { name: "Done" }).click();
    await page.keyboard.press("Escape");
    await expect(two).toHaveCount(0);
    await expect(one).toBeVisible();
    await page.getByRole("button", { name: "Board", exact: true }).click();
    await expect(one).toBeVisible();
    await expect(two).toHaveCount(0);

    await page
      .getByRole("button", { name: "Remove filter Status: Done" })
      .click();
    await expect(two).toBeVisible();
    await page.getByRole("button", { name: "Clear all" }).click();
    await expect(search(page)).toHaveValue("");
    await expect(page.getByRole("group", { name: "Active filters" })).toHaveCount(
      0,
    );

    await search(page).fill(identifier.toLowerCase());
    await expect(one).toBeVisible();
    await expect(two).toHaveCount(0);
    await search(page).fill("nothing matches this");
    await expect(page.getByText("No matching issues")).toBeVisible();
    await page.getByRole("button", { name: "Clear search and filters" }).click();
    await expect(two).toBeVisible();
  });

  for (const { platform, modifier } of [
    { platform: "Win32", modifier: "Control" },
    { platform: "MacIntel", modifier: "Meta" },
  ]) {
    test(`runs every shortcut and returns focus on ${platform}`, async () => {
      await page.addInitScript((value) => {
        Object.defineProperty(navigator, "platform", { get: () => value });
      }, platform);
      await openWorkspace(page, `?project=${key}`);
      await createIssue(page, `Older ${platform}`);
      await createIssue(page, `Newer ${platform}`);
      await openWorkspace(page, `?project=${key}`);
      const newer = issueButton(page, `Newer ${platform}`);
      const older = issueButton(page, `Older ${platform}`);

      await page.keyboard.press("j");
      await expect(newer).toBeFocused();
      await page.keyboard.press("k");
      await expect(newer).toBeFocused();
      await page.keyboard.press("j");
      await expect(older).toBeFocused();
      await page.keyboard.press("Enter");
      const sheet = page.getByRole("dialog", { name: /^E\w{4}-\d+$/ });
      await expect(sheet).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(older).toBeFocused();

      const palette = page.getByRole("dialog", { name: "Command palette" });
      const wrongModifier = modifier === "Meta" ? "Control" : "Meta";
      await page.keyboard.press(`${wrongModifier}+k`);
      await expect(palette).toBeHidden();
      await page.keyboard.press(`${modifier}+k`);
      await expect(palette).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(older).toBeFocused();

      await page.keyboard.press("c");
      const create = page.getByRole("dialog", { name: "Create issue" });
      await expect(create).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(create).toBeHidden();
      await expect(older).toBeFocused();

      await page.keyboard.press("?");
      const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
      await expect(help).toContainText(modifier === "Meta" ? "⌘" : "Ctrl");
      await page.keyboard.press("Escape");
      await expect(older).toBeFocused();

      await page.keyboard.press("/");
      await expect(search(page)).toBeFocused();
      await expect(search(page)).toHaveValue("");
      await page.keyboard.press(`${modifier}+k`);
      await expect(palette).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(search(page)).toBeFocused();
    });
  }

  test("ignores shortcut characters while typing or composing", async () => {
    await openWorkspace(page, `?project=${key}`);
    await search(page).focus();
    await page.keyboard.type("c/jk?");
    await expect(search(page)).toHaveValue("c/jk?");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await search(page).fill("");
    const devtools = await page.context().newCDPSession(page);
    await devtools.send("Input.imeSetComposition", {
      text: "か",
      selectionStart: 1,
      selectionEnd: 1,
    });
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await devtools.send("Input.insertText", { text: "か" });
    await page.keyboard.press("Control+k");
    await expect(
      page.getByRole("dialog", { name: "Command palette" }),
    ).toBeVisible();
  });

  test("opens an issue from the command palette", async () => {
    await openWorkspace(page, `?project=${key}`);
    const identifier = await createIssue(page, "Found in the palette");
    await page.keyboard.press("Control+k");
    await page.keyboard.type(identifier);
    await expect(
      page.getByRole("option", { name: /Found in the palette/ }),
    ).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: identifier })).toBeVisible();
  });

  for (const width of [1440, 1024, 390]) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`fits a ${width}px window in the ${colorScheme} theme`, async ({
        browser,
      }) => {
        const sized = await newPage(browser, {
          viewport: { width, height: 800 },
          colorScheme,
        });
        await openWorkspace(sized);
        await expect(sized.locator("html")).toHaveClass(
          new RegExp(`\\b${colorScheme}\\b`),
        );

        if (width === 390) {
          await sized.getByRole("button", { name: "Open navigation" }).click();
        }
        await sized
          .getByRole("navigation", { name: "Workspace" })
          .getByRole("button", { name: `${key} Browser test ${key}` })
          .click();
        await expect(heading(sized)).toHaveText(`Browser test ${key}`);
        const title = `Made at ${width} ${colorScheme}`;
        await createIssue(sized, title);
        expect(await pageOverflow(sized)).toBeLessThanOrEqual(0);

        const sheet = await openIssue(sized, title);
        await sheet.getByLabel("Description").fill("Edited here");
        await sheet.getByRole("button", { name: "Save" }).click();
        await expect(sheet.getByText("Saved", { exact: true })).toBeVisible();
        expect(await pageOverflow(sized)).toBeLessThanOrEqual(0);
        await sized.keyboard.press("Escape");
        await expect(sheet).toBeHidden();

        await sized.getByRole("button", { name: "Board", exact: true }).click();
        await expect(
          sized.getByRole("region", { name: /Backlog/ }),
        ).toBeVisible();
        expect(await pageOverflow(sized)).toBeLessThanOrEqual(0);
        await sized.context().close();
      });
    }
  }
});
