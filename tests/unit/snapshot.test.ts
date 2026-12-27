/**
 * @jest-environment node
 *
 * Runs the real Supabase client against a small in-memory database API.
 */
import { createClient } from "@supabase/supabase-js";

import { requireUser, SessionError } from "@/lib/auth/session";
import { loadSnapshot } from "@/lib/data/snapshot";

jest.mock("@/lib/auth/session", () => ({
  ...jest.requireActual("@/lib/auth/session"),
  requireUser: jest.fn(),
}));

type Row = { id: string } & Record<string, unknown>;
let tables: Record<string, Row[]>;
let maxRows: number;
let failWith: { table: string; request: number; status: number } | null;
let requests: { table: string; after: string | null }[];
let afterPage: (() => void) | null;

const NOW = "2026-12-27T03:00:00+00:00";

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function projectRow(n: number, name: string): Row {
  return {
    id: uuid(n),
    key: `P${n}`,
    name,
    archived_at: null,
    created_at: NOW,
    updated_at: NOW,
  };
}

function issueRow(n: number, fields: Record<string, unknown> = {}): Row {
  return {
    id: uuid(n),
    project_id: uuid(1),
    number: n,
    title: `Issue ${n}`,
    description: "",
    status: "backlog",
    priority: "none",
    created_at: NOW,
    updated_at: NOW,
    projects: { key: "P1" },
    issue_labels: [],
    ...fields,
  };
}

const supabase = createClient("https://ref.supabase.co", "public-key", {
  auth: { persistSession: false, autoRefreshToken: false },
  global: {
    fetch: async (input) => {
      const { pathname, searchParams } = new URL(String(input));
      const table = pathname.split("/").at(-1)!;
      const after = searchParams.get("id")?.replace("gt.", "") ?? null;
      requests.push({ table, after });
      const request = requests.filter((r) => r.table === table).length;
      if (failWith?.table === table && failWith.request === request) {
        const body = { code: "XX000", message: "private text" };
        return Response.json(body, { status: failWith.status });
      }
      expect(searchParams.get("order")).toBe("id.asc");
      const rest = tables[table]
        .filter((row) => after === null || row.id > after)
        .sort((a, b) => (a.id < b.id ? -1 : 1));
      const limit = Math.min(Number(searchParams.get("limit")), maxRows);
      const page = rest.slice(0, limit);
      afterPage?.();
      return Response.json(page, {
        headers: { "content-range": `0-${page.length}/${rest.length}` },
      });
    },
  },
});

beforeEach(() => {
  jest.mocked(requireUser).mockReset().mockResolvedValue({
    supabase,
    user: { id: "user", email: "a@b.co" },
  });
  tables = { projects: [projectRow(1, "Tracker")], labels: [], issues: [] };
  maxRows = 1000;
  failWith = null;
  afterPage = null;
  requests = [];
});

function issueRequests(): number {
  return requests.filter(({ table }) => table === "issues").length;
}

it("returns an empty workspace", async () => {
  tables.projects = [];
  expect(await loadSnapshot()).toEqual({ projects: [], labels: [], issues: [] });
  expect(requests).toHaveLength(3);
});

it("maps rows, sorting names alphabetically and issues newest first", async () => {
  tables.projects = [projectRow(1, "website"), projectRow(2, "Tracker")];
  tables.labels = [
    { id: uuid(8), name: "docs", color: "link" },
    { id: uuid(9), name: "Bug", color: "destructive" },
  ];
  tables.issues = [
    issueRow(1, { created_at: "2026-12-26T03:00:00+00:00" }),
    issueRow(2, { issue_labels: [{ label_id: uuid(9) }] }),
    issueRow(3),
  ];
  const snapshot = await loadSnapshot();
  expect(snapshot.projects.map(({ name }) => name)).toEqual([
    "Tracker",
    "website",
  ]);
  expect(snapshot.labels.map(({ name }) => name)).toEqual(["Bug", "docs"]);
  expect(snapshot.issues.map(({ number }) => number)).toEqual([3, 2, 1]);
  expect(snapshot.issues[1]).toEqual({
    id: uuid(2),
    projectId: uuid(1),
    projectKey: "P1",
    number: 2,
    title: "Issue 2",
    description: "",
    status: "backlog",
    priority: "none",
    labelIds: [uuid(9)],
    createdAt: NOW,
    updatedAt: NOW,
  });
});

it.each([
  [1000, 1],
  [1001, 2],
  [2500, 3],
])("loads all of %i issues in %i requests", async (total, expected) => {
  tables.issues = Array.from({ length: total }, (_, i) => issueRow(i + 1));
  const { issues } = await loadSnapshot();
  expect(new Set(issues.map(({ id }) => id)).size).toBe(total);
  expect(issueRequests()).toBe(expected);
});

it("loads everything when the server's row limit is lower", async () => {
  maxRows = 2;
  tables.issues = Array.from({ length: 5 }, (_, i) => issueRow(i + 1));
  expect((await loadSnapshot()).issues).toHaveLength(5);
  expect(issueRequests()).toBe(3);
});

it("skips no issue when an earlier one is deleted between pages", async () => {
  maxRows = 2;
  tables.issues = Array.from({ length: 5 }, (_, i) => issueRow(i + 1));
  afterPage = () => {
    if (issueRequests() !== 1) return;
    tables.issues = tables.issues.filter(({ id }) => id !== uuid(1));
  };
  const { issues } = await loadSnapshot();
  expect(issues.map(({ number }) => number)).toEqual([5, 4, 3, 2, 1]);
});

it("leaves out references to records created during the load", async () => {
  tables.issues = [
    issueRow(1, { project_id: uuid(7), projects: { key: "NEW" } }),
    issueRow(2, { issue_labels: [{ label_id: uuid(9) }] }),
  ];
  const { issues } = await loadSnapshot();
  expect(issues).toHaveLength(1);
  expect(issues[0]).toMatchObject({ number: 2, labelIds: [] });
});

it("throws rather than return part of the workspace", async () => {
  maxRows = 2;
  tables.issues = Array.from({ length: 5 }, (_, i) => issueRow(i + 1));
  failWith = { table: "issues", request: 2, status: 500 };
  await expect(loadSnapshot()).rejects.toThrow(
    "Slate could not load the workspace (XX000)",
  );
});

it("reports a session the database rejects as ended", async () => {
  failWith = { table: "labels", request: 1, status: 401 };
  await expect(loadSnapshot()).rejects.toMatchObject({
    name: "SessionError",
    code: "unauthenticated",
  });
});

it("requests nothing without a session", async () => {
  jest
    .mocked(requireUser)
    .mockRejectedValue(new SessionError("unauthenticated"));
  await expect(loadSnapshot()).rejects.toBeInstanceOf(SessionError);
  expect(requests).toHaveLength(0);
});
