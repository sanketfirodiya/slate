// Proves on a real Supabase project that one account cannot reach another's
// data. Signs in two test users and sends requests straight to the data API,
// bypassing Slate, so only the database's own rules are tested.
//
//   npm run verify:isolation                    # Markdown report on stdout
//   npm run verify:isolation -- evidence.json   # also saved as JSON
//
// Needs NEXT_PUBLIC_SUPABASE_URL, a publishable (or legacy anon) key, and
// SLATE_TEST_USER_A_EMAIL, SLATE_TEST_USER_A_PASSWORD, SLATE_TEST_USER_B_EMAIL
// and SLATE_TEST_USER_B_PASSWORD, from the environment or .env.local.
//
// Reports never hold keys, tokens, emails or passwords. Each run leaves one
// archived project per user, because Slate has no way to delete projects.
//
// Exit status: 0 passed, 1 failed, 2 not run (settings missing).

import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { loadEnvFile } from "node:process";

if (existsSync(".env.local")) loadEnvFile(".env.local");

const env = (name) => process.env[name]?.trim() || undefined;
const supabaseUrl = env("NEXT_PUBLIC_SUPABASE_URL");
const publicKey =
  env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") ??
  env("NEXT_PUBLIC_SUPABASE_ANON_KEY");
const credentials = {
  A: {
    email: env("SLATE_TEST_USER_A_EMAIL"),
    password: env("SLATE_TEST_USER_A_PASSWORD"),
  },
  B: {
    email: env("SLATE_TEST_USER_B_EMAIL"),
    password: env("SLATE_TEST_USER_B_PASSWORD"),
  },
};

const missing = [
  !supabaseUrl && "NEXT_PUBLIC_SUPABASE_URL",
  !publicKey && "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  ...["A", "B"].flatMap((user) => [
    !credentials[user].email && `SLATE_TEST_USER_${user}_EMAIL`,
    !credentials[user].password && `SLATE_TEST_USER_${user}_PASSWORD`,
  ]),
].filter(Boolean);
if (missing.length > 0) {
  console.error(`NOT RUN: missing ${missing.join(", ")}`);
  process.exit(2);
}

// An administrative key bypasses row-level security, which would make every
// result meaningless.
function isAdminKey(key) {
  if (key.startsWith("sb_secret_")) return true;
  try {
    const payload = Buffer.from(key.split(".")[1], "base64url").toString();
    return JSON.parse(payload).role === "service_role";
  } catch {
    return false;
  }
}
if (isAdminKey(publicKey)) {
  console.error("FAIL: the configured key is an administrative key");
  process.exit(1);
}

const origin = new URL(supabaseUrl).origin;

async function signIn(user) {
  const response = await fetch(`${origin}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: publicKey, "content-type": "application/json" },
    body: JSON.stringify(credentials[user]),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) {
    const code = body.code ?? body.error_code ?? response.status;
    throw new Error(`User ${user} could not sign in (${code})`);
  }
  return { token: body.access_token, id: body.user.id };
}

const sessions = {};

/** Sends one data request as user A, user B or a signed-out visitor. */
async function send(actor, method, path, body) {
  const headers = {
    apikey: publicKey,
    "content-type": "application/json",
    // Makes updates and deletes return the rows they touched.
    prefer: "return=representation",
  };
  if (sessions[actor]) headers.authorization = `Bearer ${sessions[actor].token}`;
  const response = await fetch(`${origin}/rest/v1/${path}`, {
    method,
    headers,
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  let result = null;
  try {
    result = text ? JSON.parse(text) : null;
  } catch {
    result = "(not JSON)";
  }
  return { status: response.status, ok: response.ok, body: result };
}

const EXPECTATIONS = {
  "no rows": ({ ok, body }) => ok && Array.isArray(body) && body.length === 0,
  // Other errors, such as an expired token, would prove nothing.
  // 42501: insufficient privilege. 23503: the owner-aware foreign keys.
  refused: ({ ok, body }) => !ok && ["42501", "23503"].includes(body?.code),
  "one row": ({ ok, body }) => ok && Array.isArray(body) && body.length === 1,
};

const records = [];

async function check(actor, purpose, expected, method, path, body) {
  const response = await send(actor, method, path, body);
  records.push({
    purpose,
    actor: sessions[actor] ? `User ${actor}` : "Signed out",
    request: { method, path: `/rest/v1/${path}`, body: body ?? null },
    expected,
    status: response.status,
    response: response.body,
    passed: EXPECTATIONS[expected](response),
  });
}

/** For preparation, where any failure ends the run. */
async function must(actor, method, path, body) {
  const response = await send(actor, method, path, body);
  const row = Array.isArray(response.body) ? response.body[0] : response.body;
  if (!response.ok || !row) {
    const code = response.body?.code ?? "no row";
    throw new Error(
      `Setup failed: ${method} ${path.split("?")[0]} as user ${actor} (${response.status}, ${code})`,
    );
  }
  return row;
}

const LABEL_NAME = "Isolation check";

/** Labels cannot be deleted, so every run uses the same one. */
async function getLabel(actor) {
  const path = `labels?name=eq.${encodeURIComponent(LABEL_NAME)}`;
  const { ok, body } = await send(actor, "GET", path);
  if (ok && body.length > 0) return body[0];
  return must(actor, "POST", "labels", { name: LABEL_NAME, color: "link" });
}

async function createWorkspaceRows(actor) {
  const project = await must(actor, "POST", "projects", {
    key: `V${randomBytes(2).toString("hex").toUpperCase()}`,
    name: "Isolation check",
  });
  const label = await getLabel(actor);
  const issue = await must(actor, "POST", "rpc/create_issue", {
    p_project_id: project.id,
    p_title: `Owned by user ${actor}`,
    p_label_ids: [label.id],
  });
  return { project, label, issue };
}

/** The rows as text, to compare. A missing row shows as an empty list. */
async function readRows(actor, { project, label, issue }) {
  const responses = await Promise.all([
    send(actor, "GET", `projects?id=eq.${project.id}`),
    send(actor, "GET", `issues?id=eq.${issue.id}`),
    send(actor, "GET", `labels?id=eq.${label.id}`),
    send(actor, "GET", `issue_labels?issue_id=eq.${issue.id}`),
  ]);
  return JSON.stringify(responses.map(({ body }) => body));
}

async function run() {
  sessions.A = await signIn("A");
  sessions.B = await signIn("B");
  if (sessions.A.id === sessions.B.id) {
    throw new Error("The two test users must be different accounts");
  }

  const a = await createWorkspaceRows("A");
  const b = await createWorkspaceRows("B");
  const link = `issue_labels?issue_id=eq.${a.issue.id}&label_id=eq.${a.label.id}`;
  const before = await readRows("A", a);

  // Without these, a broken session for user B would look like isolation.
  await check("B", "Control: read own project", "one row", "GET", `projects?id=eq.${b.project.id}`);
  await check("B", "Control: edit own issue", "one row", "PATCH", `issues?id=eq.${b.issue.id}`, { priority: "high" });

  for (const actor of ["B", "visitor"]) {
    const read = actor === "B" ? "no rows" : "refused";
    await check(actor, "Read A's project", read, "GET", `projects?id=eq.${a.project.id}`);
    await check(actor, "Read A's issue", read, "GET", `issues?id=eq.${a.issue.id}`);
    await check(actor, "Read A's label", read, "GET", `labels?id=eq.${a.label.id}`);
    await check(actor, "Read A's issue-label link", read, "GET", link);
    await check(actor, "List everything A owns", read, "GET", `issues?owner_id=eq.${sessions.A.id}`);
  }

  const owner_id = sessions.A.id;
  await check("B", "Create a project owned by A", "refused", "POST", "projects", { key: "EVIL", name: "Not A's", owner_id });
  await check("B", "Create a label owned by A", "refused", "POST", "labels", { name: "Not A's", owner_id });
  await check("B", "Create an issue in A's project", "refused", "POST", "issues", { project_id: a.project.id, title: "Not A's" });
  await check("B", "Create an issue in A's project through the function", "refused", "POST", "rpc/create_issue", { p_project_id: a.project.id, p_title: "Not A's" });
  await check("B", "Create an issue with A's label", "refused", "POST", "rpc/create_issue", { p_project_id: b.project.id, p_title: "Uses A's label", p_label_ids: [a.label.id] });
  await check("B", "Link B's label to A's issue", "refused", "POST", "issue_labels", { issue_id: a.issue.id, label_id: b.label.id });
  await check("B", "Link A's label to B's issue", "refused", "POST", "issue_labels", { issue_id: b.issue.id, label_id: a.label.id });

  await check("B", "Rename A's project", "no rows", "PATCH", `projects?id=eq.${a.project.id}`, { name: "Taken" });
  await check("B", "Archive A's project", "no rows", "PATCH", `projects?id=eq.${a.project.id}`, { archived_at: new Date().toISOString() });
  await check("B", "Edit A's issue", "no rows", "PATCH", `issues?id=eq.${a.issue.id}`, { title: "Taken" });
  await check("B", "Give B's issue to A", "refused", "PATCH", `issues?id=eq.${b.issue.id}`, { owner_id });
  // Nobody may edit labels or links, or delete projects or labels.
  await check("B", "Edit A's label", "refused", "PATCH", `labels?id=eq.${a.label.id}`, { name: "Taken" });
  await check("B", "Edit A's issue-label link", "refused", "PATCH", link, { label_id: b.label.id });

  await check("B", "Delete A's project", "refused", "DELETE", `projects?id=eq.${a.project.id}`);
  await check("B", "Delete A's issue", "no rows", "DELETE", `issues?id=eq.${a.issue.id}`);
  await check("B", "Delete A's label", "refused", "DELETE", `labels?id=eq.${a.label.id}`);
  await check("B", "Delete A's issue-label link", "no rows", "DELETE", link);

  const unchanged = await readRows("A", a) === before;

  await check("A", "Control: archive own project", "one row", "PATCH", `projects?id=eq.${a.project.id}`, { archived_at: new Date().toISOString() });
  await check("A", "Read an issue in an archived project", "one row", "GET", `issues?id=eq.${a.issue.id}`);
  await check("A", "Create an issue in an archived project", "refused", "POST", "issues", { project_id: a.project.id, title: "Too late" });
  await check("A", "Create an issue in an archived project through the function", "refused", "POST", "rpc/create_issue", { p_project_id: a.project.id, p_title: "Too late" });
  await check("A", "Edit an issue in an archived project", "no rows", "PATCH", `issues?id=eq.${a.issue.id}`, { title: "Too late" });
  await check("A", "Delete an issue in an archived project", "no rows", "DELETE", `issues?id=eq.${a.issue.id}`);
  await check("B", "Control: archive own project", "one row", "PATCH", `projects?id=eq.${b.project.id}`, { archived_at: new Date().toISOString() });

  return unchanged;
}

let unchanged;
try {
  unchanged = await run();
} catch (error) {
  // `fetch failed` hides its reason in `cause`.
  const reason = error.cause?.code ? ` (${error.cause.code})` : "";
  console.error(`FAIL: ${error.message}${reason}`);
  process.exit(1);
}

const failed = records.filter(({ passed }) => !passed).length;
const passed = failed === 0 && unchanged;
const report = {
  checkedAt: new Date().toISOString(),
  project: origin,
  passed,
  rowsOfUserAUnchanged: unchanged,
  records,
};

const summarize = (body) => {
  if (!Array.isArray(body)) return body?.code ?? "";
  return body.length === 1 ? "1 row" : `${body.length} rows`;
};
console.log(`# Isolation check, ${report.checkedAt}\n\nProject: ${origin}\n`);
console.log("| Result | Actor | Attempt | Request | Expected | Response |");
console.log("| -- | -- | -- | -- | -- | -- |");
for (const { passed: ok, actor, purpose, request, expected, status, response } of records) {
  console.log(
    `| ${ok ? "PASS" : "FAIL"} | ${actor} | ${purpose} | \`${request.method} ${request.path}\` | ${expected} | ${status} ${summarize(response)} |`,
  );
}
console.log(
  `\n${unchanged ? "PASS" : "FAIL"}: user A's rows are ${unchanged ? "unchanged" : "CHANGED"} after user B's attempts.`,
);
console.log(
  `${passed ? "PASS" : "FAIL"}: ${records.length - failed} of ${records.length} requests behaved as expected.`,
);

const outputFile = process.argv[2];
if (outputFile) {
  writeFileSync(outputFile, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Saved to ${outputFile}`);
}
process.exit(passed ? 0 : 1);
