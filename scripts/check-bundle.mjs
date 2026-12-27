// Fails if anything the browser can download from the production build holds an
// administrative credential. Run `npm run build` first.
//
//   npm run check:bundle
//
// Exit status: 0 clean, 1 credential found, 2 not run (no build).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { loadEnvFile } from "node:process";

if (existsSync(".env.local")) loadEnvFile(".env.local");

const STATIC = ".next/static";
// Prerendered pages, and the data sent with them, also reach the browser.
const PAGES = ".next/server/app";
const PAGE_FILES = /\.(html|rsc|body)$/;

if (!existsSync(STATIC)) {
  console.error(`NOT RUN: ${STATIC} does not exist. Run "npm run build" first.`);
  process.exit(2);
}

const listFiles = (directory) =>
  existsSync(directory)
    ? readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
    : [];

/** The role inside a Supabase key in the older JWT format. */
function getJwtRole(token) {
  try {
    const payload = Buffer.from(token.split(".")[1], "base64url").toString();
    return JSON.parse(payload).role;
  } catch {
    return undefined;
  }
}

const PATTERNS = [
  { name: "Supabase secret key", pattern: /sb_secret_[\w-]{8,}/ },
  { name: "Supabase access token", pattern: /sbp_[a-f0-9]{20,}/ },
  {
    name: "Database connection string with a password",
    pattern: /postgres(?:ql)?:\/\/[^\s"'`:@/]+:[^\s"'`@]+@/,
  },
  { name: "Private key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

// Exact values from this environment catch secrets that have no known format.
const SECRET_NAME =
  /(SECRET|SERVICE_ROLE|PASSWORD|PRIVATE_KEY|TOKEN|DATABASE_URL|POSTGRES.*URL)/;
const secrets = Object.entries(process.env).filter(
  ([name, value]) =>
    SECRET_NAME.test(name) &&
    !name.startsWith("NEXT_PUBLIC_") &&
    value.length >= 12,
);

const files = [
  ...listFiles(STATIC),
  ...listFiles(PAGES).filter((file) => PAGE_FILES.test(file)),
];
const findings = [];

for (const file of files) {
  const text = readFileSync(file, "latin1");
  const report = (name) =>
    findings.push(`${relative(process.cwd(), file)}: ${name}`);

  for (const { name, pattern } of PATTERNS) {
    if (pattern.test(text)) report(name);
  }
  const jwts = text.match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g) ?? [];
  if (jwts.some((jwt) => getJwtRole(jwt) === "service_role")) {
    report("Supabase service_role key");
  }
  for (const [name, value] of secrets) {
    if (text.includes(value)) report(`value of ${name}`);
  }
}

console.log(
  `Scanned ${files.length} files for ${PATTERNS.length + 1} credential formats and ${secrets.length} secret values from this environment.`,
);
if (findings.length > 0) {
  // Never print the credential itself.
  console.error(`FAIL: credentials found\n${findings.join("\n")}`);
  process.exit(1);
}
console.log("PASS: no administrative credential in browser-visible files.");
