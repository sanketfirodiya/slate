import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  DEFAULT_LABEL_COLOR,
  DEFAULT_PRIORITY,
  DEFAULT_STATUS,
  LABEL_COLORS,
  PRIORITIES,
  STATUSES,
} from "@/lib/domain/types";
import {
  createIssueSchema,
  createLabelSchema,
  createProjectSchema,
  getFieldErrors,
  issueLabelSchema,
  LIMITS,
  PROJECT_KEY_PATTERN,
  recordIdSchema,
  renameProjectSchema,
  updateIssueSchema,
} from "@/lib/domain/validation";

const ID = "7d3f0c52-4a43-4f0e-9d0a-0f6f5f1f2a11";
const OTHER_ID = "b1c6a3de-52a1-4c9b-8f57-3f0f6a5d9e22";

const projectErrors = (input: object) => {
  const result = createProjectSchema.safeParse(input);
  return result.success ? null : getFieldErrors(result.error);
};
const issueErrors = (input: object) => {
  const result = createIssueSchema.safeParse({
    projectId: ID,
    title: "Title",
    ...input,
  });
  return result.success ? null : getFieldErrors(result.error);
};

describe("agreement with the migration", () => {
  const sql = readFileSync(
    join(process.cwd(), "supabase/migrations/20261227091247_init.sql"),
    "utf8",
  );
  const table = (name: string) => {
    const start = sql.indexOf(`create table public.${name} (`);
    if (start === -1) throw new Error(`No ${name} table in the migration`);
    return sql.slice(start, sql.indexOf("\n);", start));
  };
  const quoted = (list: string | undefined) =>
    [...(list ?? "").matchAll(/'([^']+)'/g)].map((match) => match[1]);

  it("uses the same limits and key format", () => {
    expect(table("projects")).toContain(
      `char_length(name) between 1 and ${LIMITS.projectName} `,
    );
    expect(table("projects")).toContain(
      `key ~ '${PROJECT_KEY_PATTERN.source}'`,
    );
    expect(table("issues")).toContain(
      `char_length(title) between 1 and ${LIMITS.issueTitle} `,
    );
    expect(table("issues")).toContain(
      `char_length(description) <= ${LIMITS.issueDescription})`,
    );
    expect(table("labels")).toContain(
      `char_length(name) between 1 and ${LIMITS.labelName} `,
    );
  });

  it("uses the same statuses, priorities and label colors", () => {
    const issues = table("issues");
    expect(quoted(issues.match(/status in \(([^)]+)\)/)?.[1])).toEqual([
      ...STATUSES,
    ]);
    expect(quoted(issues.match(/priority in \(([^)]+)\)/)?.[1])).toEqual([
      ...PRIORITIES,
    ]);
    expect(quoted(table("labels").match(/color in \(([^)]+)\)/)?.[1])).toEqual([
      ...LABEL_COLORS,
    ]);
  });

  it("uses the same defaults", () => {
    expect(table("issues")).toContain(
      `status text not null default '${DEFAULT_STATUS}'`,
    );
    expect(table("issues")).toContain(
      `priority text not null default '${DEFAULT_PRIORITY}'`,
    );
    expect(table("labels")).toContain(
      `color text not null default '${DEFAULT_LABEL_COLOR}'`,
    );
  });
});

describe("projects", () => {
  it.each(["AB", "KEY", "A1", "ABCDE", "K2345"])("accepts key %s", (key) => {
    expect(projectErrors({ key, name: "Website" })).toBeNull();
  });

  it.each(["A", "ABCDEF", "1AB", "key", "A-B", "A B", "ÉCO", "AB\nC"])(
    "rejects key %j with a message on the key field",
    (key) => {
      expect(projectErrors({ key, name: "Website" })).toEqual({
        key: expect.stringContaining("2-5 uppercase"),
      });
    },
  );

  it("reports missing and blank fields separately", () => {
    const required = { key: "Key is required", name: "Name is required" };
    expect(projectErrors({})).toEqual(required);
    expect(projectErrors({ key: " ", name: " \t\n" })).toEqual(required);
  });

  it("trims the key and name", () => {
    expect(
      createProjectSchema.parse({ key: " KEY ", name: "  Website " }),
    ).toEqual({ key: "KEY", name: "Website" });
  });

  it("validates a rename", () => {
    expect(renameProjectSchema.parse({ id: ID, name: " New " })).toEqual({
      id: ID,
      name: "New",
    });
    expect(renameProjectSchema.safeParse({ id: ID, name: " " }).success).toBe(
      false,
    );
  });
});

describe("creating an issue", () => {
  it("applies the defaults", () => {
    expect(createIssueSchema.parse({ projectId: ID, title: " Fix " })).toEqual({
      projectId: ID,
      title: "Fix",
      description: "",
      status: "backlog",
      priority: "none",
      labelIds: [],
    });
  });

  it.each(["", "   ", "\n\t", "\u00a0"])("rejects blank title %j", (title) => {
    expect(issueErrors({ title })).toEqual({ title: "Title is required" });
  });

  it("measures the title after trimming, in characters", () => {
    expect(issueErrors({ title: ` ${"a".repeat(200)} ` })).toBeNull();
    expect(issueErrors({ title: "🎉".repeat(200) })).toBeNull();
    expect(issueErrors({ title: "a".repeat(201) })).toEqual({
      title: "Title must be 200 characters or fewer",
    });
  });

  it("keeps description whitespace and enforces its limit", () => {
    const description = "  indented\n\n";
    expect(
      createIssueSchema.parse({ projectId: ID, title: "T", description })
        .description,
    ).toBe(description);
    expect(issueErrors({ description: "a".repeat(10_000) })).toBeNull();
    expect(issueErrors({ description: "a".repeat(10_001) })).toEqual({
      description: "Description must be 10,000 characters or fewer",
    });
  });

  it.each(["a\0b", "a\ud800b"])("rejects unstorable text %j", (text) => {
    expect(issueErrors({ title: text, description: text })).toEqual({
      title: expect.stringContaining("cannot be saved"),
      description: expect.stringContaining("cannot be saved"),
    });
  });

  it("rejects unknown values and malformed IDs", () => {
    expect(
      issueErrors({
        projectId: "nope",
        status: "doing",
        priority: "p1",
        labelIds: [ID, "nope"],
      }),
    ).toEqual({
      projectId: "Choose a project",
      status: "Choose a valid status",
      priority: "Choose a valid priority",
      labelIds: "Invalid ID",
    });
  });

  it("drops fields a client must not set", () => {
    const parsed = createIssueSchema.parse({
      projectId: ID,
      title: "T",
      owner_id: OTHER_ID,
      number: 99,
    });
    expect(parsed).not.toHaveProperty("owner_id");
    expect(parsed).not.toHaveProperty("number");
  });
});

describe("updating an issue", () => {
  it("returns only the fields given, without defaults", () => {
    expect(updateIssueSchema.parse({ id: ID, status: "done" })).toEqual({
      id: ID,
      status: "done",
    });
  });

  it("allows clearing the description", () => {
    expect(updateIssueSchema.parse({ id: ID, description: "" })).toEqual({
      id: ID,
      description: "",
    });
  });

  it("rejects a blank title", () => {
    const result = updateIssueSchema.safeParse({ id: ID, title: "  " });
    expect(result.success).toBe(false);
    expect(getFieldErrors(result.error!)).toEqual({
      title: "Title is required",
    });
  });

  it("rejects an update that changes nothing", () => {
    expect(updateIssueSchema.safeParse({ id: ID }).success).toBe(false);
    expect(
      updateIssueSchema.safeParse({ id: ID, title: undefined }).success,
    ).toBe(false);
  });
});

describe("labels and IDs", () => {
  it("trims the name and applies the default color", () => {
    expect(createLabelSchema.parse({ name: " Bug " })).toEqual({
      name: "Bug",
      color: "muted-foreground",
    });
  });

  it("rejects blank or long names and unknown colors", () => {
    expect(createLabelSchema.safeParse({ name: " " }).success).toBe(false);
    expect(createLabelSchema.safeParse({ name: "a".repeat(41) }).success).toBe(
      false,
    );
    expect(
      createLabelSchema.safeParse({ name: "Bug", color: "#f00" }).success,
    ).toBe(false);
  });

  it("requires well-formed IDs", () => {
    expect(recordIdSchema.safeParse({ id: ID }).success).toBe(true);
    expect(recordIdSchema.safeParse({ id: "1" }).success).toBe(false);
    expect(
      issueLabelSchema.safeParse({ issueId: ID, labelId: OTHER_ID }).success,
    ).toBe(true);
    expect(issueLabelSchema.safeParse({ issueId: ID }).success).toBe(false);
  });
});
