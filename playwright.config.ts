import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { defineConfig } from "@playwright/test";

// Variables that are already set win over the file.
if (existsSync(".env.local")) loadEnvFile(".env.local");

// Set E2E_BASE_URL to test a deployment. Otherwise the existing production
// build is started here, so run `npm run build` first.
const deployedUrl = process.env.E2E_BASE_URL;
const PORT = 3100;

export default defineConfig({
  testDir: "e2e",
  // The tests share one account, so they cannot run side by side.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: deployedUrl ?? `http://localhost:${PORT}`,
    viewport: { width: 1440, height: 900 },
    actionTimeout: 10_000,
    // No traces: they would record the test account's password.
    trace: "off",
    screenshot: "only-on-failure",
  },
  webServer: deployedUrl
    ? undefined
    : {
        command: `npm run start -- --port ${PORT}`,
        url: `http://localhost:${PORT}/sign-in`,
        reuseExistingServer: false,
      },
});
