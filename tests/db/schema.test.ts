/** @jest-environment node */
import type { PGlite } from "@electric-sql/pglite";
import {
  CHECK_VIOLATION,
  DENIED,
  FOREIGN_KEY_VIOLATION,
  NOT_NULL_VIOLATION,
  UNIQUE_VIOLATION,
  archiveProject,
  asUser,
  createDatabase,
  createIssue,
  createLabel,
  createProject,
  createUser,
  tick,
  type IssueRow,
  type ProjectRow,
} from "./harness";

let db: PGlite;
let user: string;

beforeAll(async () => {
  db = await createDatabase();
}, 60_000);

afterAll(() => db?.close());

beforeEach(async () => {
  user = await createUser(db);
});

describe("projects", () => {
  const insert = (key: string | null, name: string | null) =>
    asUser(db, user, "insert into projects (key, name) values ($1, $2)", [key, name]);

  it.each(["AB", "A1", "ABCDE", "K2345"])("accepts key %s", async (key) => {
    await expect(insert(key, "Name")).resolves.toEqual([]);
  });

  it.each(["A", "ABCDEF", "abc", "1AB", "A-B", "A B", "", "AB\n"])(
    "rejects key %j",
    async (key) => {
      await expect(insert(key, "Name")).rejects.toMatchObject(CHECK_VIOLATION);
    },
  );

  it.each(["", "   ", "\n\t", "x".repeat(81)])("rejects name %j", async (name) => {
    await expect(insert("KEY", name)).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it("requires a key and a name", async () => {
    await expect(insert(null, "Name")).rejects.toMatchObject(NOT_NULL_VIOLATION);
    await expect(insert("KEY", null)).rejects.toMatchObject(NOT_NULL_VIOLATION);
  });

  it("rejects a duplicate key within one account only", async () => {
    await createProject(db, user);
    await expect(insert("KEY", "Again")).rejects.toMatchObject(UNIQUE_VIOLATION);
    const other = await createUser(db);
    await expect(createProject(db, other)).resolves.toMatchObject({ key: "KEY" });
  });

  it("can be renamed, but the key is fixed", async () => {
    const { id } = await createProject(db, user);
    await tick(db);
    const renamed = await asUser(
      db,
      user,
      `update projects set name = 'Renamed' where id = $1
       returning name, updated_at > created_at as touched`,
      [id],
    );
    expect(renamed).toEqual([{ name: "Renamed", touched: true }]);
    await expect(
      asUser(db, user, "update projects set key = 'NEW' where id = $1", [id]),
    ).rejects.toMatchObject(DENIED);
  });
});

describe("issue numbers", () => {
  it("count up per project", async () => {
    const first = await createProject(db, user, "AAA");
    const second = await createProject(db, user, "BBB");
    expect((await createIssue(db, user, first.id)).number).toBe(1);
    expect((await createIssue(db, user, first.id)).number).toBe(2);
    expect((await createIssue(db, user, second.id)).number).toBe(1);
  });

  it("are not reused after deletion", async () => {
    const { id } = await createProject(db, user);
    await createIssue(db, user, id);
    const last = await createIssue(db, user, id);
    await asUser(db, user, "delete from issues where id = $1", [last.id]);
    expect((await createIssue(db, user, id)).number).toBe(3);
    await asUser(db, user, "delete from issues where project_id = $1", [id]);
    expect((await createIssue(db, user, id)).number).toBe(4);
  });

  it("are distinct within one multi-row insert", async () => {
    const { id } = await createProject(db, user);
    const rows = await asUser<IssueRow>(
      db,
      user,
      "insert into issues (project_id, title) values ($1, 'a'), ($1, 'b'), ($1, 'c') returning *",
      [id],
    );
    expect(rows.map((row) => row.number)).toEqual([1, 2, 3]);
  });

  it("do not mark the project as edited", async () => {
    const project = await createProject(db, user);
    await tick(db);
    await createIssue(db, user, project.id);
    expect(
      await asUser(
        db,
        user,
        "select next_issue_number, updated_at = created_at as untouched from projects",
      ),
    ).toEqual([{ next_issue_number: 2, untouched: true }]);
  });
});

describe("issues", () => {
  let projectId: string;

  beforeEach(async () => {
    projectId = (await createProject(db, user)).id;
  });

  it("default to Backlog, no priority and an empty description", async () => {
    expect(await createIssue(db, user, projectId)).toMatchObject({
      owner_id: user,
      status: "backlog",
      priority: "none",
      description: "",
    });
  });

  it.each([
    ["title", ""],
    ["title", "   "],
    ["title", "\n\t"],
    ["title", "x".repeat(201)],
    ["description", "x".repeat(10_001)],
    ["status", "cancelled"],
    ["priority", "critical"],
  ])("reject an invalid %s on create and edit (%#)", async (column, value) => {
    const values = { title: "Valid", [column]: value };
    const columns = Object.keys(values);
    await expect(
      asUser(
        db,
        user,
        `insert into issues (project_id, ${columns.join(", ")})
         values ($1, ${columns.map((_, index) => `$${index + 2}`).join(", ")})`,
        [projectId, ...Object.values(values)],
      ),
    ).rejects.toMatchObject(CHECK_VIOLATION);

    const issue = await createIssue(db, user, projectId);
    await expect(
      asUser(db, user, `update issues set ${column} = $1 where id = $2`, [
        value,
        issue.id,
      ]),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it("update updated_at only when something changes", async () => {
    const issue = await createIssue(db, user, projectId);
    await tick(db);
    const update = `update issues set status = $1 where id = $2
      returning updated_at > created_at as touched`;
    expect(await asUser(db, user, update, ["backlog", issue.id])).toEqual([
      { touched: false },
    ]);
    expect(await asUser(db, user, update, ["done", issue.id])).toEqual([
      { touched: true },
    ]);
  });
});

describe("labels", () => {
  it("are unique per account, ignoring case", async () => {
    await createLabel(db, user, "Bug");
    await expect(createLabel(db, user, "bUG")).rejects.toMatchObject(UNIQUE_VIOLATION);
    const other = await createUser(db);
    await expect(createLabel(db, other, "Bug")).resolves.toEqual(expect.any(String));
  });

  it.each([
    ["", "link"],
    ["  ", "link"],
    ["x".repeat(41), "link"],
    ["Bug", "#ff0000"],
  ])("reject name %j with color %s", async (name, color) => {
    await expect(
      asUser(db, user, "insert into labels (name, color) values ($1, $2)", [name, color]),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });
});

describe("create_issue", () => {
  it("saves every field and links each label once", async () => {
    const { id } = await createProject(db, user);
    const bug = await createLabel(db, user, "Bug");
    const docs = await createLabel(db, user, "Docs");
    const [issue] = await asUser<IssueRow>(
      db,
      user,
      "select * from create_issue($1, 'Title', 'Text', 'todo', 'high', $2)",
      [id, [bug, docs, bug]],
    );
    expect(issue).toMatchObject({
      number: 1,
      title: "Title",
      description: "Text",
      status: "todo",
      priority: "high",
    });
    const links = await asUser<{ label_id: string }>(
      db,
      user,
      "select label_id from issue_labels where issue_id = $1",
      [issue.id],
    );
    expect(links.map((link) => link.label_id).sort()).toEqual([bug, docs].sort());
  });

  it("leaves nothing behind when a label is invalid", async () => {
    const { id } = await createProject(db, user);
    await expect(
      createIssue(db, user, id, "Title", ["00000000-0000-4000-8000-000000000000"]),
    ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
    expect(await asUser(db, user, "select * from issues")).toEqual([]);
    expect((await createIssue(db, user, id)).number).toBe(1);
  });
});

describe("add_sample_data", () => {
  it("is the only source of sample rows and fills an empty workspace", async () => {
    expect(await asUser(db, user, "select * from projects")).toEqual([]);
    const [project] = await asUser<ProjectRow>(
      db,
      user,
      "select * from add_sample_data()",
    );
    expect(project).toMatchObject({ key: "DEMO", owner_id: user });
    const issues = await asUser<IssueRow>(db, user, "select * from issues");
    expect(project.next_issue_number).toBe(issues.length + 1);
    expect(new Set(issues.map((issue) => issue.status))).toEqual(
      new Set(["backlog", "todo", "in_progress", "done"]),
    );
    expect((await asUser(db, user, "select * from issue_labels")).length).toBeGreaterThan(0);
  });

  it("refuses when any project exists, even an archived one", async () => {
    const { id } = await createProject(db, user);
    await archiveProject(db, user, id);
    await expect(
      asUser(db, user, "select * from add_sample_data()"),
    ).rejects.toMatchObject({ code: "P0001" });
    expect(await asUser(db, user, "select * from projects")).toHaveLength(1);
  });

  it("reuses labels that already exist", async () => {
    await createLabel(db, user, "bug");
    await asUser(db, user, "select * from add_sample_data()");
    expect(await asUser(db, user, "select * from labels")).toHaveLength(3);
  });
});
