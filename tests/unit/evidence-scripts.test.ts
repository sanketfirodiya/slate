/**
 * @jest-environment node
 *
 * The evidence scripts must fail when they should: a check that always passes
 * proves nothing. Each one runs as it does from npm, in a temporary directory.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "slate-evidence-"));
});

afterEach(() => rmSync(directory, { recursive: true, force: true }));

function run(script: string, env: Record<string, string> = {}) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [resolve("scripts", script)],
    {
      cwd: directory,
      encoding: "utf8",
      // Nothing from this machine, which may hold real settings.
      env: { NODE_ENV: "test", ...env },
    },
  );
  return { status, output: stdout + stderr };
}

function addFile(path: string, text: string) {
  const file = join(directory, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const CHUNK = ".next/static/chunks/app.js";
const toJwt = (role: string) =>
  ["header", "payload", "signature"]
    .map((part) =>
      Buffer.from(
        JSON.stringify(part === "payload" ? { role } : { part }),
      ).toString("base64url"),
    )
    .join(".");

describe("check-bundle", () => {
  it("is not a pass when there is no build", () => {
    const { status, output } = run("check-bundle.mjs");
    expect(status).toBe(2);
    expect(output).toContain("NOT RUN");
  });

  it("passes a build that holds only public keys", () => {
    addFile(CHUNK, `key="sb_publishable_abcdefgh";old="${toJwt("anon")}"`);
    const { status, output } = run("check-bundle.mjs");
    expect(output).toContain("Scanned 1 files");
    expect(status).toBe(0);
  });

  // Assembled here, so that secret scanners do not report this file.
  it.each([
    ["Supabase secret key", ["sb_sec", "ret_abcdefgh12"].join("")],
    ["Supabase access token", ["sb", "p_", "a1".repeat(12)].join("")],
    ["Supabase service_role key", toJwt("service_role")],
    ["Database connection string", ["postgresql://u", ":pw@host/db"].join("")],
    ["Private key", ["-----BEGIN ", "PRIVATE KEY-----"].join("")],
  ])("fails on a %s without printing it", (name, credential) => {
    addFile(CHUNK, `const value = "${credential}";`);
    const { status, output } = run("check-bundle.mjs");
    expect(status).toBe(1);
    expect(output).toContain(name);
    expect(output).not.toContain(credential);
  });

  it("finds a secret from the environment in a prerendered page", () => {
    addFile(CHUNK, "clean");
    addFile(".next/server/app/sign-in.html", "<p>value-without-format</p>");
    const { status, output } = run("check-bundle.mjs", {
      MY_SECRET: "value-without-format",
    });
    expect(status).toBe(1);
    expect(output).toContain("value of MY_SECRET");
  });

  it("ignores files that stay on the server", () => {
    addFile(CHUNK, "clean");
    addFile(".next/server/app/page.js", toJwt("service_role"));
    expect(run("check-bundle.mjs").status).toBe(0);
  });
});

describe("verify-isolation", () => {
  it("is not a pass when settings are missing", () => {
    const { status, output } = run("verify-isolation.mjs");
    expect(status).toBe(2);
    expect(output).toContain("NOT RUN");
  });
});
