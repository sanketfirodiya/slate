import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { PGlite, type Transaction } from "@electric-sql/pglite";

// V8's optimizing WebAssembly compiler pushes each PGlite instance to a peak of
// about 1.5 GB, enough to get parallel Jest workers killed. Staying on the
// baseline compiler more than halves that and costs these tests no time.
setFlagsFromString("--no-wasm-tier-up");
setFlagsFromString("--no-wasm-dynamic-tiering");

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

/**
 * The parts of a hosted Supabase project the migration relies on. API roles get
 * every privilege by default, as on Supabase, so the tests prove the migration
 * takes them away. The migration runs as a non-superuser, also as on Supabase.
 */
const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create role supabase_auth_admin nologin;
  create role migration_owner nologin bypassrls;

  create schema auth authorization supabase_auth_admin;
  set role supabase_auth_admin;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', ''
    )::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role, migration_owner;
  grant references on auth.users to migration_owner;
  reset role;

  grant usage on schema public to anon, authenticated, service_role;
  grant usage, create on schema public to migration_owner;
  alter default privileges for role migration_owner in schema public
    grant all on tables to anon, authenticated, service_role;
  alter default privileges for role migration_owner in schema public
    grant all on functions to anon, authenticated, service_role;
`;

export type ProjectRow = {
  id: string;
  owner_id: string;
  key: string;
  name: string;
  next_issue_number: number;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export type IssueRow = {
  id: string;
  owner_id: string;
  project_id: string;
  number: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  created_at: Date;
  updated_at: Date;
};

export async function createDatabase(): Promise<PGlite> {
  const db = await PGlite.create();
  await db.exec(SUPABASE_STUB);
  await db.exec("set role migration_owner");
  for (const file of readdirSync(MIGRATIONS).sort()) {
    if (file.endsWith(".sql")) {
      await db.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
    }
  }
  await db.exec("reset role");
  return db;
}

export async function createUser(db: PGlite): Promise<string> {
  const id = randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, $2)", [
    id,
    `${id}@example.test`,
  ]);
  return id;
}

/** Runs one API request: a transaction with the caller's role and JWT claims. */
function request<T>(
  db: PGlite,
  role: "anon" | "authenticated",
  claims: Record<string, string>,
  run: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ role, ...claims }),
    ]);
    await tx.exec(`set local role ${role}`);
    return run(tx);
  });
}

/** Runs a statement as a signed-in user and returns its rows. */
export async function asUser<T = Record<string, unknown>>(
  db: PGlite,
  userId: string,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return request(
    db,
    "authenticated",
    { sub: userId },
    async (tx) => (await tx.query<T>(sql, params)).rows,
  );
}

/** Runs a statement as a signed-out visitor and returns its rows. */
export async function asAnon<T = Record<string, unknown>>(
  db: PGlite,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return request(
    db,
    "anon",
    {},
    async (tx) => (await tx.query<T>(sql, params)).rows,
  );
}

export async function createProject(
  db: PGlite,
  userId: string,
  key = "KEY",
): Promise<ProjectRow> {
  const [project] = await asUser<ProjectRow>(
    db,
    userId,
    "insert into projects (key, name) values ($1, $2) returning *",
    [key, `Project ${key}`],
  );
  return project;
}

export async function createIssue(
  db: PGlite,
  userId: string,
  projectId: string,
  title = "An issue",
  labelIds: string[] = [],
): Promise<IssueRow> {
  const [issue] = await asUser<IssueRow>(
    db,
    userId,
    "select * from create_issue(p_project_id => $1, p_title => $2, p_label_ids => $3)",
    [projectId, title, labelIds],
  );
  return issue;
}

export async function createLabel(
  db: PGlite,
  userId: string,
  name = "Bug",
): Promise<string> {
  const [label] = await asUser<{ id: string }>(
    db,
    userId,
    "insert into labels (name, color) values ($1, 'destructive') returning id",
    [name],
  );
  return label.id;
}

export async function archiveProject(
  db: PGlite,
  userId: string,
  projectId: string,
): Promise<void> {
  await asUser(db, userId, "update projects set archived_at = now() where id = $1", [
    projectId,
  ]);
}

/** SQLSTATE codes the tests expect, as PostgREST would report them. */
export const DENIED = { code: "42501" };
export const CHECK_VIOLATION = { code: "23514" };
export const UNIQUE_VIOLATION = { code: "23505" };
export const FOREIGN_KEY_VIOLATION = { code: "23503" };
export const NOT_NULL_VIOLATION = { code: "23502" };

/** PGlite's clock ticks in milliseconds; wait so that now() moves on. */
export async function tick(db: PGlite): Promise<void> {
  await db.query("select pg_sleep(0.005)");
}
