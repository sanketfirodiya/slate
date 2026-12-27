/** @jest-environment node */
import type { PGlite } from "@electric-sql/pglite";
import {
  CHECK_VIOLATION,
  DENIED,
  FOREIGN_KEY_VIOLATION,
  archiveProject,
  asAnon,
  asUser,
  createDatabase,
  createIssue,
  createLabel,
  createProject,
  createUser,
  type IssueRow,
  type ProjectRow,
} from "./harness";

const TABLES = ["projects", "issues", "labels", "issue_labels"];

let db: PGlite;
let alice: string;
let mallory: string;
let project: ProjectRow;
let issue: IssueRow;
let label: string;
let unusedLabel: string;

/** Everything Alice owns, read as an administrator. */
async function aliceRows() {
  const result: Record<string, unknown[]> = {};
  for (const table of TABLES) {
    const { rows } = await db.query(
      `select * from ${table} where owner_id = $1 order by 1, 2`,
      [alice],
    );
    result[table] = rows;
  }
  return result;
}

beforeAll(async () => {
  db = await createDatabase();
}, 60_000);

afterAll(() => db?.close());

beforeEach(async () => {
  alice = await createUser(db);
  mallory = await createUser(db);
  project = await createProject(db, alice);
  label = await createLabel(db, alice, "Bug");
  unusedLabel = await createLabel(db, alice, "Docs");
  issue = await createIssue(db, alice, project.id, "Private", [label]);
});

describe("table configuration", () => {
  it("enables row-level security on every public table", async () => {
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class
       where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')`,
    );
    expect(rows.map((row) => row.relname).sort()).toEqual([...TABLES].sort());
    expect(rows.every((row) => row.relrowsecurity)).toBe(true);
  });

  it("grants signed-in users only the planned privileges", async () => {
    const { rows } = await db.query<{ grant: string }>(
      `select c.relname || ' ' || p.privilege as grant
       from pg_class c
       cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE',
         'TRUNCATE', 'REFERENCES', 'TRIGGER']) as p(privilege)
       where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
         and has_table_privilege('authenticated', c.oid, p.privilege)
       order by 1`,
    );
    expect(rows.map((row) => row.grant).sort()).toEqual([
      "issue_labels DELETE",
      "issue_labels SELECT",
      "issues DELETE",
      "issues SELECT",
      "labels SELECT",
      "projects SELECT",
    ]);

    const columns = await db.query<{ grant: string }>(
      `select c.relname || ' ' || p.privilege || ' ' ||
         string_agg(a.attname, ',' order by a.attname) as grant
       from pg_class c
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       cross join unnest(array['INSERT', 'UPDATE']) as p(privilege)
       where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
         and has_column_privilege('authenticated', c.oid, a.attnum, p.privilege)
       group by c.relname, p.privilege`,
    );
    expect(columns.rows.map((row) => row.grant).sort()).toEqual([
      "issue_labels INSERT issue_id,label_id",
      "issues INSERT description,priority,project_id,status,title",
      "issues UPDATE description,priority,status,title",
      "labels INSERT color,name",
      "projects INSERT key,name",
      "projects UPDATE archived_at,name",
    ]);
  });

  it("exposes only the two client functions, and only to signed-in users", async () => {
    const { rows } = await db.query<{ proname: string; anon: boolean; authed: boolean }>(
      `select proname,
         has_function_privilege('anon', oid, 'EXECUTE') as anon,
         has_function_privilege('authenticated', oid, 'EXECUTE') as authed
       from pg_proc where pronamespace = 'public'::regnamespace`,
    );
    expect(rows.filter((row) => row.anon)).toEqual([]);
    expect(rows.filter((row) => row.authed).map((row) => row.proname).sort()).toEqual([
      "add_sample_data",
      "create_issue",
    ]);
  });

  it("limits SECURITY DEFINER to numbering, with an empty search_path everywhere", async () => {
    const { rows } = await db.query<{
      proname: string;
      prosecdef: boolean;
      proconfig: string[] | null;
    }>(
      `select proname, prosecdef, proconfig from pg_proc
       where pronamespace = 'public'::regnamespace`,
    );
    expect(rows.filter((row) => row.prosecdef).map((row) => row.proname)).toEqual([
      "assign_issue_number",
    ]);
    for (const row of rows) expect(row.proconfig).toEqual(['search_path=""']);
  });
});

describe("a second user", () => {
  it.each(TABLES)("reads no rows from %s, while the owner does", async (table) => {
    expect(await asUser(db, mallory, `select * from ${table}`)).toEqual([]);
    expect((await asUser(db, alice, `select * from ${table}`)).length).toBeGreaterThan(0);
  });

  it("cannot create an issue in the first user's project", async () => {
    const before = await aliceRows();
    await expect(
      asUser(db, mallory, "insert into issues (project_id, title) values ($1, 'x')", [
        project.id,
      ]),
    ).rejects.toMatchObject(DENIED);
    await expect(createIssue(db, mallory, project.id)).rejects.toMatchObject(DENIED);
    expect(await aliceRows()).toEqual(before);
  });

  it("gets the same answer for a foreign project as for a missing one", async () => {
    const failure = (id: string) =>
      createIssue(db, mallory, id).then(
        () => "created",
        (error: Error) => error.message,
      );
    expect(await failure(project.id)).toBe(
      await failure("00000000-0000-4000-8000-000000000000"),
    );
  });

  it.each(["projects", "issues", "labels", "issue_labels"])(
    "cannot supply an owner when inserting into %s",
    async (table) => {
      const row: Record<string, [string, unknown[]]> = {
        projects: ["key, name", ["BAD", "x"]],
        issues: ["project_id, title", [project.id, "x"]],
        labels: ["name, color", ["x", "link"]],
        issue_labels: ["issue_id, label_id", [issue.id, unusedLabel]],
      };
      const [columns, values] = row[table];
      await expect(
        asUser(
          db,
          mallory,
          `insert into ${table} (${columns}, owner_id) values ($1, $2, $3)`,
          [...values, alice],
        ),
      ).rejects.toMatchObject(DENIED);
    },
  );

  it("cannot update or delete the first user's rows", async () => {
    const before = await aliceRows();
    const attempts: [string, string][] = [
      ["update projects set name = 'x' where id = $1 returning id", project.id],
      ["update projects set archived_at = now() where id = $1 returning id", project.id],
      ["update issues set title = 'x' where id = $1 returning id", issue.id],
      ["delete from issues where id = $1 returning id", issue.id],
      ["delete from issue_labels where issue_id = $1 returning issue_id", issue.id],
    ];
    for (const [sql, id] of attempts) {
      expect(await asUser(db, mallory, sql, [id])).toEqual([]);
    }
    for (const sql of [
      "delete from projects where id = $1",
      "update labels set name = 'x' where id = $1",
      "delete from labels where id = $1",
      "update issue_labels set label_id = $1",
    ]) {
      const id = sql.includes("projects") ? project.id : label;
      await expect(asUser(db, mallory, sql, [id])).rejects.toMatchObject(DENIED);
    }
    expect(await aliceRows()).toEqual(before);
  });

  it("cannot link labels and issues across accounts", async () => {
    const ownProject = await createProject(db, mallory);
    const ownIssue = await createIssue(db, mallory, ownProject.id);
    const ownLabel = await createLabel(db, mallory);
    const link = "insert into issue_labels (issue_id, label_id) values ($1, $2)";
    await expect(
      asUser(db, mallory, link, [issue.id, unusedLabel]),
    ).rejects.toMatchObject(DENIED);
    await expect(
      asUser(db, mallory, link, [issue.id, ownLabel]),
    ).rejects.toMatchObject(DENIED);
    await expect(
      asUser(db, mallory, link, [ownIssue.id, label]),
    ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
    await expect(
      createIssue(db, mallory, ownProject.id, "x", [label]),
    ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
  });
});

describe("protected columns", () => {
  it("cannot be written even by the owner", async () => {
    for (const [sql, params] of [
      ["update projects set owner_id = $1", [mallory]],
      ["update projects set next_issue_number = 1", []],
      ["update issues set owner_id = $1", [mallory]],
      ["update issues set number = 99", []],
      ["update issues set project_id = $1", [project.id]],
      ["insert into issues (project_id, title, number) values ($1, 'x', 99)", [project.id]],
    ] as [string, unknown[]][]) {
      await expect(asUser(db, alice, sql, params)).rejects.toMatchObject(DENIED);
    }
  });
});

describe("a signed-out visitor", () => {
  it.each(TABLES)("has no access to %s", async (table) => {
    await expect(asAnon(db, `select * from ${table}`)).rejects.toMatchObject(DENIED);
    await expect(asAnon(db, `delete from ${table}`)).rejects.toMatchObject(DENIED);
  });

  it("cannot call the client functions", async () => {
    await expect(
      asAnon(db, "select create_issue($1, 'x')", [project.id]),
    ).rejects.toMatchObject(DENIED);
    await expect(asAnon(db, "select add_sample_data()")).rejects.toMatchObject(DENIED);
  });
});

describe("an archived project", () => {
  beforeEach(() => archiveProject(db, alice, project.id));

  it("keeps its issues and labels readable", async () => {
    expect(await asUser(db, alice, "select * from issues")).toEqual([issue]);
    expect(await asUser(db, alice, "select * from issue_labels")).toHaveLength(1);
  });

  it("rejects new issues by insert and by function", async () => {
    await expect(
      asUser(db, alice, "insert into issues (project_id, title) values ($1, 'x')", [
        project.id,
      ]),
    ).rejects.toMatchObject(DENIED);
    await expect(createIssue(db, alice, project.id)).rejects.toMatchObject(DENIED);
  });

  it("rejects issue edits, deletes and label changes", async () => {
    const before = await aliceRows();
    for (const sql of [
      "update issues set title = 'x' where id = $1 returning id",
      "delete from issues where id = $1 returning id",
      "delete from issue_labels where issue_id = $1 returning issue_id",
    ]) {
      expect(await asUser(db, alice, sql, [issue.id])).toEqual([]);
    }
    await expect(
      asUser(db, alice, "insert into issue_labels (issue_id, label_id) values ($1, $2)", [
        issue.id,
        unusedLabel,
      ]),
    ).rejects.toMatchObject(DENIED);
    expect(await aliceRows()).toEqual(before);
  });

  it("cannot be restored or given another archive time", async () => {
    for (const value of ["null", "now() + interval '1 day'"]) {
      await expect(
        asUser(db, alice, `update projects set archived_at = ${value} where id = $1`, [
          project.id,
        ]),
      ).rejects.toMatchObject(CHECK_VIOLATION);
    }
  });
});

it("sets the archive time on the server, ignoring the client's value", async () => {
  const [archived] = await asUser<ProjectRow & { server_time: Date }>(
    db,
    alice,
    `update projects set archived_at = '2001-01-01' where id = $1
     returning *, now() as server_time`,
    [project.id],
  );
  expect(archived.archived_at).toEqual(archived.server_time);
});

it("deleting an account removes all its data, archived or not, and no one else's", async () => {
  const active = await createProject(db, alice, "LIVE");
  await createIssue(db, alice, active.id, "Open", [label]);
  await archiveProject(db, alice, project.id);
  const kept = await createProject(db, mallory);
  await createIssue(db, mallory, kept.id);

  // Hosted accounts are deleted by the auth service's own role.
  await db.transaction(async (tx) => {
    await tx.exec("set local role supabase_auth_admin");
    await tx.query("delete from auth.users where id = $1", [alice]);
  });

  expect(await aliceRows()).toEqual({
    projects: [],
    issues: [],
    labels: [],
    issue_labels: [],
  });
  expect(await asUser(db, mallory, "select * from issues")).toHaveLength(1);
});
