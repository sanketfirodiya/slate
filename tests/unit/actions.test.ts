/**
 * @jest-environment node
 *
 * Runs the real Supabase client. Only the session, the network and refresh()
 * are replaced. The database's own rules are tested in tests/db.
 */
import { createClient } from "@supabase/supabase-js";
import { refresh } from "next/cache";

import { createIssue, deleteIssue, updateIssue } from "@/lib/actions/issues";
import {
  addIssueLabel,
  createLabel,
  removeIssueLabel,
} from "@/lib/actions/labels";
import {
  addSampleData,
  archiveProject,
  createProject,
  renameProject,
} from "@/lib/actions/projects";
import { requireUser, SessionError } from "@/lib/auth/session";
import type { ActionResult } from "@/lib/data/result";

jest.mock("next/cache", () => ({ refresh: jest.fn() }));
jest.mock("@/lib/auth/session", () => ({
  ...jest.requireActual("@/lib/auth/session"),
  requireUser: jest.fn(),
}));

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const ISSUE_ID = "22222222-2222-4222-8222-222222222222";
const LABEL_ID = "33333333-3333-4333-8333-333333333333";
const NOW = "2026-12-27T03:00:00+00:00";

const projectRow = {
  id: PROJECT_ID,
  key: "KEY",
  name: "Tracker",
  archived_at: null,
  created_at: NOW,
  updated_at: NOW,
};
const project = {
  id: PROJECT_ID,
  key: "KEY",
  name: "Tracker",
  archivedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
};
const issueRow = {
  id: ISSUE_ID,
  project_id: PROJECT_ID,
  number: 12,
  title: "Fix login",
  description: "",
  status: "todo",
  priority: "high",
  created_at: NOW,
  updated_at: NOW,
  projects: { key: "KEY" },
};
const issue = {
  id: ISSUE_ID,
  projectId: PROJECT_ID,
  projectKey: "KEY",
  number: 12,
  title: "Fix login",
  description: "",
  status: "todo",
  priority: "high",
  labelIds: [LABEL_ID],
  createdAt: NOW,
  updatedAt: NOW,
};

type Reply = { status?: number; body: unknown } | "offline";
let reply: Reply;
const requests: { method: string; url: URL; body: unknown }[] = [];
let logged: jest.SpyInstance;

const supabase = createClient("https://ref.supabase.co", "public-key", {
  auth: { persistSession: false, autoRefreshToken: false },
  global: {
    fetch: async (input, init) => {
      requests.push({
        method: init?.method ?? "GET",
        url: new URL(String(input)),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (reply === "offline") throw new TypeError("fetch failed");
      return Response.json(reply.body, { status: reply.status ?? 200 });
    },
  },
});

function databaseError(code: string, status = 400): Reply {
  const message = `private text for ${code}`;
  return { status, body: { code, message, details: message, hint: null } };
}

beforeEach(() => {
  jest.mocked(refresh).mockClear();
  jest.mocked(requireUser).mockReset().mockResolvedValue({
    supabase,
    user: { id: "user", email: "a@b.co" },
  });
  logged = jest.spyOn(console, "error").mockImplementation(() => {});
  requests.length = 0;
  reply = { body: [] };
});

afterEach(() => logged.mockRestore());

const link = { issueId: ISSUE_ID, labelId: LABEL_ID };

/** Every action with valid input. */
const ACTIONS: [string, () => Promise<ActionResult<unknown>>][] = [
  ["createProject", () => createProject({ key: "KEY", name: "Tracker" })],
  ["renameProject", () => renameProject({ id: PROJECT_ID, name: "New" })],
  ["archiveProject", () => archiveProject({ id: PROJECT_ID })],
  ["addSampleData", () => addSampleData()],
  ["createIssue", () => createIssue({ projectId: PROJECT_ID, title: "Fix" })],
  ["updateIssue", () => updateIssue({ id: ISSUE_ID, status: "done" })],
  ["deleteIssue", () => deleteIssue({ id: ISSUE_ID })],
  ["createLabel", () => createLabel({ name: "Bug" })],
  ["addIssueLabel", () => addIssueLabel(link)],
  ["removeIssueLabel", () => removeIssueLabel(link)],
];

describe.each(ACTIONS)("%s", (_name, run) => {
  it.each(["unauthenticated", "not_configured", "unavailable"] as const)(
    "reports a session that is %s without writing",
    async (code) => {
      jest.mocked(requireUser).mockRejectedValue(new SessionError(code));
      expect(await run()).toMatchObject({ ok: false, code });
      expect(requests).toHaveLength(0);
      expect(refresh).not.toHaveBeenCalled();
    },
  );

  it("reports a session the database rejects as ended", async () => {
    reply = databaseError("PGRST303", 401);
    expect(await run()).toMatchObject({ ok: false, code: "unauthenticated" });
  });

  it("reports an unreachable database, sending the write only once", async () => {
    reply = "offline";
    expect(await run()).toMatchObject({ ok: false, code: "unavailable" });
    expect(requests).toHaveLength(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("hides and does not log the text of an unexpected error", async () => {
    reply = databaseError("XX000");
    const result = await run();
    expect(result).toMatchObject({ ok: false, code: "unexpected" });
    expect(JSON.stringify(result)).not.toContain("private text");
    expect(JSON.stringify(logged.mock.calls)).not.toContain("private text");
    expect(JSON.stringify(logged.mock.calls)).toContain("XX000");
  });

  it("does not report success when the saved row is missing", async () => {
    reply = { body: null };
    expect(await createLabel({ name: "Bug" })).toMatchObject({
      ok: false,
      code: "unexpected",
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("turns a thrown error into a failure", async () => {
    jest.mocked(requireUser).mockRejectedValue(new Error("private text"));
    expect(await run()).toMatchObject({ ok: false, code: "unexpected" });
    expect(JSON.stringify(logged.mock.calls)).not.toContain("private text");
  });
});

describe("writes that affect no rows", () => {
  const names = [
    "renameProject",
    "archiveProject",
    "updateIssue",
    "deleteIssue",
    "removeIssueLabel",
  ];
  it.each(ACTIONS.filter(([name]) => names.includes(name)))(
    "%s fails",
    async (_name, run) => {
      expect(await run()).toMatchObject({ ok: false, code: "not_available" });
      expect(refresh).not.toHaveBeenCalled();
    },
  );
});

describe("validation", () => {
  it("rejects bad input with field messages before any request", async () => {
    expect(await createProject({ key: "key", name: " " })).toMatchObject({
      ok: false,
      code: "validation",
      fieldErrors: { key: expect.any(String), name: "Name is required" },
    });
    expect(
      await createIssue({ projectId: PROJECT_ID, title: "  " }),
    ).toMatchObject({ fieldErrors: { title: "Title is required" } });
    expect(await updateIssue({ id: ISSUE_ID, title: "" })).toMatchObject({
      fieldErrors: { title: "Title is required" },
    });
    expect(requireUser).not.toHaveBeenCalled();
    expect(requests).toHaveLength(0);
  });

  it("explains an update that changes nothing", async () => {
    const result = await updateIssue({ id: ISSUE_ID });
    expect(result).toEqual({
      ok: false,
      code: "validation",
      message: "Nothing to update",
    });
  });

  it("survives input of the wrong type", async () => {
    expect(await deleteIssue(null as never)).toMatchObject({
      ok: false,
      code: "validation",
    });
  });
});

describe("projects", () => {
  it("creates a project, ignoring fields a client may not set", async () => {
    reply = { status: 201, body: projectRow };
    const input = { key: "KEY", name: " Tracker ", owner_id: "someone" };
    expect(await createProject(input)).toEqual({ ok: true, data: project });
    expect(requests[0]).toMatchObject({
      method: "POST",
      body: { key: "KEY", name: "Tracker" },
    });
    expect(requests[0].body).not.toHaveProperty("owner_id");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("puts a duplicate key beside the key field", async () => {
    reply = databaseError("23505", 409);
    expect(await createProject({ key: "KEY", name: "A" })).toMatchObject({
      code: "conflict",
      fieldErrors: { key: "KEY is already used by another project" },
    });
  });

  it("renames and archives only an active project", async () => {
    reply = { body: [projectRow] };
    expect(await renameProject({ id: PROJECT_ID, name: "Tracker" })).toEqual({
      ok: true,
      data: project,
    });
    expect((await archiveProject({ id: PROJECT_ID })).ok).toBe(true);
    for (const { method, url } of requests) {
      expect(method).toBe("PATCH");
      expect(url.searchParams.get("id")).toBe(`eq.${PROJECT_ID}`);
      expect(url.searchParams.get("archived_at")).toBe("is.null");
    }
  });

  it.each(["P0001", "23505"])(
    "refuses sample data in a used workspace (%s)",
    async (code) => {
      reply = databaseError(code);
      expect(await addSampleData()).toMatchObject({ code: "conflict" });
    },
  );
});

describe("issues", () => {
  it("creates an issue with its labels in one request", async () => {
    reply = { body: issueRow };
    const result = await createIssue({
      projectId: PROJECT_ID,
      title: "Fix login",
      labelIds: [LABEL_ID, LABEL_ID],
    });
    expect(result).toEqual({ ok: true, data: issue });
    expect(requests).toHaveLength(1);
    expect(requests[0].url.pathname).toBe("/rest/v1/rpc/create_issue");
    expect(requests[0].body).toEqual({
      p_project_id: PROJECT_ID,
      p_title: "Fix login",
      p_description: "",
      p_status: "backlog",
      p_priority: "none",
      p_label_ids: [LABEL_ID],
    });
  });

  it.each([
    ["42501", 403, "projectId"],
    ["23503", 409, "labelIds"],
  ])("explains refusal %s beside its field", async (code, status, field) => {
    reply = databaseError(code, status);
    expect(
      await createIssue({ projectId: PROJECT_ID, title: "Fix" }),
    ).toMatchObject({
      code: "not_available",
      fieldErrors: { [field]: expect.any(String) },
    });
  });

  it("sends only the changed fields", async () => {
    reply = { body: [{ ...issueRow, issue_labels: [{ label_id: LABEL_ID }] }] };
    const result = await updateIssue({ id: ISSUE_ID, status: "todo" });
    expect(result).toEqual({ ok: true, data: issue });
    expect(requests[0].body).toEqual({ status: "todo" });
    expect(requests[0].url.searchParams.get("id")).toBe(`eq.${ISSUE_ID}`);
  });

  it("deletes one issue", async () => {
    reply = { body: [{ id: ISSUE_ID }] };
    expect(await deleteIssue({ id: ISSUE_ID })).toEqual({
      ok: true,
      data: null,
    });
    expect(requests[0].method).toBe("DELETE");
    expect(requests[0].url.searchParams.get("id")).toBe(`eq.${ISSUE_ID}`);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("labels", () => {
  it("creates a label", async () => {
    const label = { id: LABEL_ID, name: "Bug", color: "muted-foreground" };
    reply = { status: 201, body: label };
    expect(await createLabel({ name: "Bug" })).toEqual({
      ok: true,
      data: label,
    });
  });

  it("puts a duplicate name beside the name field", async () => {
    reply = databaseError("23505", 409);
    expect(await createLabel({ name: "bug" })).toMatchObject({
      code: "conflict",
      fieldErrors: { name: "A label with this name already exists" },
    });
  });

  it("treats a label that is already on the issue as added", async () => {
    reply = databaseError("23505", 409);
    expect(await addIssueLabel(link)).toEqual({ ok: true, data: null });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each(["42501", "23503"])("explains refusal %s", async (code) => {
    reply = databaseError(code, 403);
    expect(await addIssueLabel(link)).toMatchObject({ code: "not_available" });
  });

  it("removes one label from one issue", async () => {
    reply = { body: [{ label_id: LABEL_ID }] };
    expect(await removeIssueLabel(link)).toEqual({ ok: true, data: null });
    const { method, url } = requests[0];
    expect(method).toBe("DELETE");
    expect(url.searchParams.get("issue_id")).toBe(`eq.${ISSUE_ID}`);
    expect(url.searchParams.get("label_id")).toBe(`eq.${LABEL_ID}`);
  });
});
