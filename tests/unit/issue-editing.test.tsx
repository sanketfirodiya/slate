import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import { CreateIssueDialog } from "@/components/workspace/create-issue-dialog";
import { DeleteIssueDialog } from "@/components/workspace/delete-issue-dialog";
import { DiscardDialog } from "@/components/workspace/discard-dialog";
import { IssueDetailSheet } from "@/components/workspace/issue-detail-sheet";
import { IssueList } from "@/components/workspace/issue-list";
import {
  OverlayProvider,
  useOverlays,
} from "@/components/workspace/overlay-provider";
import {
  useWorkspace,
  WorkspaceProvider,
} from "@/components/workspace/workspace-context";
import { createIssue, deleteIssue, updateIssue } from "@/lib/actions/issues";
import {
  addIssueLabel,
  createLabel,
  removeIssueLabel,
} from "@/lib/actions/labels";
import type { Issue, Project, WorkspaceSnapshot } from "@/lib/domain/types";

jest.mock("@/lib/actions/issues", () => ({
  createIssue: jest.fn(),
  deleteIssue: jest.fn(),
  updateIssue: jest.fn(),
}));
jest.mock("@/lib/actions/labels", () => ({
  addIssueLabel: jest.fn(),
  createLabel: jest.fn(),
  removeIssueLabel: jest.fn(),
}));
jest.mock("@/lib/actions/projects", () => ({}));
jest.mock("@/lib/auth/actions", () => ({}));
jest.mock("sonner", () => ({
  toast: { error: jest.fn(), success: jest.fn(), dismiss: jest.fn() },
}));

// Next.js re-renders useSearchParams after native history calls.
const mockListeners = new Set<() => void>();
jest.mock("next/navigation", () => ({
  useSearchParams: () => {
    const search = useSyncExternalStore(
      (listener) => {
        mockListeners.add(listener);
        return () => mockListeners.delete(listener);
      },
      () => window.location.search,
    );
    return new URLSearchParams(search);
  },
}));

const mockCreate = jest.mocked(createIssue);
const mockUpdate = jest.mocked(updateIssue);
const mockDelete = jest.mocked(deleteIssue);
const mockAddLabel = jest.mocked(addIssueLabel);
const mockRemoveLabel = jest.mocked(removeIssueLabel);
const mockCreateLabel = jest.mocked(createLabel);

const DATE = "2026-12-27T12:00:00Z";
/** The schemas require real IDs. */
const uuid = (n: number) =>
  `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;

function project(
  id: number,
  key: string,
  name: string,
  archivedAt: string | null = null,
): Project {
  return { id: uuid(id), key, name, archivedAt, createdAt: DATE, updatedAt: DATE };
}

const KEY = project(1, "KEY", "Tracker");
const WEB = project(2, "WEB", "Website");
const OLD = project(3, "OLD", "Attic", DATE);
const BUG = { id: uuid(21), name: "Bug", color: "destructive" as const };
const DOCS = { id: uuid(22), name: "docs", color: "link" as const };

const LOGIN: Issue = {
  id: uuid(11),
  projectId: KEY.id,
  projectKey: "KEY",
  number: 2,
  title: "Fix login",
  description: "It <b>loops</b>",
  status: "todo",
  priority: "high",
  labelIds: [BUG.id],
  createdAt: DATE,
  updatedAt: DATE,
};
const README: Issue = {
  ...LOGIN,
  id: uuid(12),
  number: 1,
  title: "Write README",
  description: "",
  labelIds: [],
  createdAt: "2026-12-26T12:00:00Z",
};
const ANCIENT: Issue = {
  ...LOGIN,
  id: uuid(13),
  projectId: OLD.id,
  projectKey: "OLD",
  number: 5,
  title: "Ancient",
  createdAt: "2026-12-25T12:00:00Z",
};
const SNAPSHOT: WorkspaceSnapshot = {
  projects: [KEY, OLD, WEB],
  labels: [BUG, DOCS],
  issues: [LOGIN, README, ANCIENT],
};

const withLogin = (changes: Partial<Issue>): WorkspaceSnapshot => ({
  ...SNAPSHOT,
  issues: [{ ...LOGIN, ...changes }, README, ANCIENT],
});

function View() {
  const { viewHeadingRef } = useWorkspace();
  const { createIssue: openCreate } = useOverlays();
  return (
    <main>
      <h1 ref={viewHeadingRef} tabIndex={-1}>
        Issues
      </h1>
      <button onClick={openCreate}>New</button>
      <IssueList />
    </main>
  );
}

function App({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  return (
    <WorkspaceProvider snapshot={snapshot}>
      <OverlayProvider>
        <View />
        <IssueDetailSheet />
        <CreateIssueDialog />
        <DeleteIssueDialog />
        <DiscardDialog />
      </OverlayProvider>
    </WorkspaceProvider>
  );
}

function setup(url = "/issues", snapshot = SNAPSHOT) {
  window.history.replaceState(null, "", url);
  const user = userEvent.setup();
  const { rerender } = render(<App snapshot={snapshot} />);
  return {
    user,
    load: (next: WorkspaceSnapshot) => rerender(<App snapshot={next} />),
  };
}

type User = ReturnType<typeof userEvent.setup>;

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const url = () => window.location.pathname + window.location.search;
const ok = <T,>(data: T) => ({ ok: true as const, data });
const failed = (message: string, fieldErrors?: Record<string, string>) => ({
  ok: false as const,
  code: "unavailable" as const,
  message,
  fieldErrors,
});

/** A result that the test delivers when it is ready. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function openCreate(user: User) {
  await user.click(button("New"));
  return within(await screen.findByRole("dialog", { name: "Create issue" }));
}

async function openLogin(user: User) {
  await user.click(button("KEY-2 Fix login"));
  return within(await screen.findByRole("dialog", { name: "KEY-2" }));
}

const labelSearch = () => screen.findByPlaceholderText("Find or create a label");

async function expectClosed(role = "dialog") {
  await waitFor(() => expect(screen.queryByRole(role)).toBeNull());
}

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);

beforeAll(() => {
  // cmdk needs these, and jsdom has neither.
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  jest.resetAllMocks();
  const notify = () => mockListeners.forEach((listener) => listener());
  jest.spyOn(window.history, "pushState").mockImplementation((...args) => {
    realPush(...args);
    notify();
  });
  jest.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    realReplace(...args);
    notify();
  });
});

afterEach(async () => {
  // Radix returns focus in a timer after unmounting.
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  jest.restoreAllMocks();
});

describe("creating an issue", () => {
  it("saves with the defaults in the viewed project", async () => {
    mockCreate.mockResolvedValue(ok({ ...LOGIN, id: uuid(14), number: 3 }));
    const { user } = setup("/issues?project=KEY");
    const dialog = await openCreate(user);
    expect(dialog.getByLabelText("Title")).toHaveFocus();
    expect(dialog.getByRole("button", { name: "Project: Tracker" })).toBeVisible();
    await user.keyboard("Fix login{Enter}");

    await expectClosed();
    expect(mockCreate).toHaveBeenCalledWith({
      projectId: KEY.id,
      title: "Fix login",
      description: "",
      status: "backlog",
      priority: "none",
      labelIds: [],
    });
    expect(toast.success).toHaveBeenCalledWith("KEY-3 created", expect.anything());
    expect(url()).toBe("/issues?project=KEY");
    await waitFor(() => expect(button("New")).toHaveFocus());
  });

  it("sends every chosen value and offers only active projects", async () => {
    mockCreate.mockResolvedValue(ok(LOGIN));
    const { user } = setup();
    const dialog = await openCreate(user);
    await user.type(dialog.getByLabelText("Title"), "New page");
    await user.type(dialog.getByLabelText("Description"), "Two{Enter}lines");

    await user.click(dialog.getByRole("button", { name: "Project: none chosen" }));
    expect(
      (await screen.findAllByRole("menuitemradio")).map((item) => item.textContent),
    ).toEqual(["KEYTracker", "WEBWebsite"]);
    await user.click(screen.getByRole("menuitemradio", { name: /Website/ }));
    await user.click(dialog.getByRole("button", { name: "Status: Backlog" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "In Progress" }));
    await user.click(dialog.getByRole("button", { name: "Priority: None" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Urgent" }));
    await user.click(dialog.getByRole("button", { name: "Add labels" }));
    await user.click(await screen.findByRole("option", { name: "docs" }));
    await user.keyboard("{Escape}");
    expect(dialog.getByRole("list", { name: "Labels" })).toHaveTextContent("docs");
    await user.click(dialog.getByRole("button", { name: "Create issue" }));

    await expectClosed();
    expect(mockCreate).toHaveBeenCalledWith({
      projectId: WEB.id,
      title: "New page",
      description: "Two\nlines",
      status: "in_progress",
      priority: "urgent",
      labelIds: [DOCS.id],
    });
  });

  it("rejects a blank title and a missing project beside the fields", async () => {
    const { user } = setup();
    const dialog = await openCreate(user);
    await user.type(dialog.getByLabelText("Title"), "   {Enter}");
    expect(dialog.getByLabelText("Title")).toHaveAccessibleDescription(
      "Title is required",
    );
    expect(dialog.getByLabelText("Title")).toHaveFocus();
    expect(
      dialog.getByRole("button", { name: /^Project/ }),
    ).toHaveAccessibleDescription("Choose a project");
    await user.click(dialog.getByRole("button", { name: /^Project/ }));
    await user.click(await screen.findByRole("menuitemradio", { name: /Website/ }));
    expect(
      dialog.getByRole("button", { name: "Project: Website" }),
    ).toHaveAccessibleDescription("");
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("keeps the text after a failed save and when offline, then saves", async () => {
    mockCreate.mockResolvedValueOnce(failed("The database is away."));
    mockCreate.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mockCreate.mockResolvedValueOnce(ok(LOGIN));
    const { user } = setup("/issues?project=KEY");
    const dialog = await openCreate(user);
    await user.type(dialog.getByLabelText("Title"), "Keep me");
    await user.type(dialog.getByLabelText("Description"), "Me too");
    const submit = dialog.getByRole("button", { name: "Create issue" });

    for (const message of ["The database is away.", "Slate could not be reached"]) {
      await user.click(submit);
      await waitFor(() =>
        expect(dialog.getByRole("alert")).toHaveTextContent(message),
      );
      expect(dialog.getByLabelText("Title")).toHaveValue("Keep me");
      expect(dialog.getByLabelText("Description")).toHaveValue("Me too");
      expect(toast.success).not.toHaveBeenCalled();
    }
    await user.click(submit);
    await expectClosed();
  });

  it("submits once and stays open while saving", async () => {
    const save = deferred<Awaited<ReturnType<typeof createIssue>>>();
    mockCreate.mockReturnValue(save.promise);
    const { user } = setup("/issues?project=KEY");
    const dialog = await openCreate(user);
    await user.type(dialog.getByLabelText("Title"), "Once{Enter}{Enter}{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(mockCreate).toHaveBeenCalledTimes(1);
    await act(async () => save.resolve(ok(LOGIN)));
    await expectClosed();
  });

  it("asks before discarding text", async () => {
    const { user } = setup();
    await openCreate(user);
    await user.keyboard("{Escape}");
    await expectClosed();

    const dialog = await openCreate(user);
    await user.type(dialog.getByLabelText("Title"), "Draft{Escape}");
    await user.click(await screen.findByRole("button", { name: "Keep editing" }));
    await expectClosed("alertdialog");
    expect(dialog.getByLabelText("Title")).toHaveValue("Draft");
    await waitFor(() => expect(dialog.getByLabelText("Title")).toHaveFocus());

    await user.keyboard("{Escape}");
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    await expectClosed();
    await waitFor(() => expect(button("New")).toHaveFocus());
  });
});

describe("the detail sheet", () => {
  it("shows the issue as plain text and returns to the same view", async () => {
    const { user } = setup("/issues?project=KEY&q=login&priority=high");
    const sheet = await openLogin(user);
    expect(url()).toContain("issue=KEY-2");
    expect(sheet.getByLabelText("Title")).toHaveValue("Fix login");
    expect(sheet.getByLabelText("Description")).toHaveValue("It <b>loops</b>");
    await user.keyboard("{Escape}");
    await expectClosed();
    expect(url()).toBe("/issues?project=KEY&q=login&priority=high");
    await waitFor(() => expect(button("KEY-2 Fix login")).toHaveFocus());
  });

  it("explains an issue that does not exist", async () => {
    const { user } = setup("/issues?view=board&issue=KEY-99");
    const sheet = within(await screen.findByRole("dialog", { name: "Issue not found" }));
    expect(sheet.getByText(/no issue KEY-99/)).toBeInTheDocument();
    await user.click(sheet.getByRole("button", { name: "Back to issues" }));
    await expectClosed();
    expect(url()).toBe("/issues?view=board");
  });

  it("saves only what changed", async () => {
    mockUpdate.mockResolvedValue(ok(LOGIN));
    const { user, load } = setup();
    const sheet = await openLogin(user);
    await user.click(sheet.getByRole("button", { name: "Save" }));
    expect(mockUpdate).not.toHaveBeenCalled();

    await user.type(sheet.getByLabelText("Title"), " loop");
    expect(sheet.getByText("Unsaved changes")).toBeInTheDocument();
    await user.click(sheet.getByRole("button", { name: "Save" }));
    expect(mockUpdate).toHaveBeenCalledWith({ id: LOGIN.id, title: "Fix login loop" });
    load(withLogin({ title: "Fix login loop" }));
    expect(await sheet.findByText("Saved")).toBeInTheDocument();
    expect(sheet.getByLabelText("Title")).toHaveValue("Fix login loop");
    await user.keyboard("{Escape}");
    await expectClosed();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("rejects a blank title", async () => {
    const { user } = setup();
    const sheet = await openLogin(user);
    await user.clear(sheet.getByLabelText("Title"));
    await user.type(sheet.getByLabelText("Title"), "  {Enter}");
    expect(sheet.getByLabelText("Title")).toHaveAccessibleDescription(
      "Title is required",
    );
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("keeps the text after a failed save, then saves on retry", async () => {
    mockUpdate.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mockUpdate.mockResolvedValueOnce(ok(LOGIN));
    const { user } = setup();
    const sheet = await openLogin(user);
    await user.type(sheet.getByLabelText("Description"), " forever");
    await user.click(sheet.getByRole("button", { name: "Save" }));
    expect(await sheet.findByRole("alert")).toHaveTextContent(
      "Slate could not be reached",
    );
    expect(sheet.getByLabelText("Description")).toHaveValue("It <b>loops</b> forever");
    expect(sheet.getByText("Unsaved changes")).toBeInTheDocument();
    expect(sheet.queryByText("Saved")).toBeNull();
    await user.click(sheet.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sheet.queryByRole("alert")).toBeNull());
    expect(mockUpdate).toHaveBeenCalledTimes(2);
  });

  it("does not let refreshed data replace unsaved text", async () => {
    const { user, load } = setup();
    const sheet = await openLogin(user);
    await user.type(sheet.getByLabelText("Title"), " now");
    load(withLogin({ title: "Other", description: "Newer", status: "done" }));
    expect(sheet.getByLabelText("Title")).toHaveValue("Fix login now");
    expect(sheet.getByLabelText("Description")).toHaveValue("Newer");
    expect(
      sheet.getByRole("button", { name: "Status of KEY-2: Done" }),
    ).toBeInTheDocument();
  });

  it("keeps text typed while saving", async () => {
    const save = deferred<Awaited<ReturnType<typeof updateIssue>>>();
    mockUpdate.mockReturnValue(save.promise);
    const { user, load } = setup();
    const sheet = await openLogin(user);
    await user.type(sheet.getByLabelText("Title"), "!{Enter}?{Escape}");
    // Closing now would hide the result.
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(sheet.getByLabelText("Title")).toHaveValue("Fix login!?");
    await act(async () => save.resolve(ok(LOGIN)));
    load(withLogin({ title: "Fix login!" }));
    expect(sheet.getByLabelText("Title")).toHaveValue("Fix login!?");
    expect(sheet.getByText("Unsaved changes")).toBeInTheDocument();
  });

  it("asks before closing with unsaved text", async () => {
    const { user } = setup();
    const sheet = await openLogin(user);
    await user.type(sheet.getByLabelText("Title"), "!{Escape}");
    await user.click(await screen.findByRole("button", { name: "Keep editing" }));
    await expectClosed("alertdialog");
    expect(url()).toContain("issue=KEY-2");
    expect(sheet.getByLabelText("Title")).toHaveValue("Fix login!");

    await user.click(sheet.getByRole("button", { name: "Close" }));
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    await expectClosed();
    expect(url()).toBe("/issues");
    await waitFor(() => expect(button("KEY-2 Fix login")).toHaveFocus());
    expect((await openLogin(user)).getByLabelText("Title")).toHaveValue("Fix login");
  });

  it("is read-only in an archived project", async () => {
    setup("/issues?issue=OLD-5");
    const sheet = within(await screen.findByRole("dialog", { name: "OLD-5" }));
    expect(sheet.getByText(/project is archived/)).toBeInTheDocument();
    expect(sheet.getByText("Ancient")).toBeInTheDocument();
    expect(sheet.getByText("It <b>loops</b>")).toBeInTheDocument();
    expect(sheet.queryByRole("textbox")).toBeNull();
    expect(sheet.getAllByRole("button").map((item) => item.textContent)).toEqual([
      "Close",
    ]);
  });
});

describe("labels", () => {
  it("adds and removes labels, showing only what is saved", async () => {
    const save = deferred<Awaited<ReturnType<typeof addIssueLabel>>>();
    mockAddLabel.mockReturnValue(save.promise);
    mockRemoveLabel.mockResolvedValue(ok(null));
    const { user } = setup();
    const sheet = await openLogin(user);
    await user.click(sheet.getByRole("button", { name: "Edit labels" }));
    const docs = await screen.findByRole("option", { name: "docs" });
    expect(screen.getByRole("option", { name: "Bug" })).toBeChecked();
    await user.click(docs);
    await user.click(docs);
    expect(mockAddLabel).toHaveBeenCalledTimes(1);
    expect(mockAddLabel).toHaveBeenCalledWith({ issueId: LOGIN.id, labelId: DOCS.id });
    expect(docs).not.toBeChecked();
    await act(async () => save.resolve(ok(null)));

    await user.click(screen.getByRole("option", { name: "Bug" }));
    expect(mockRemoveLabel).toHaveBeenCalledWith({ issueId: LOGIN.id, labelId: BUG.id });
  });

  it("creates a label from the keyboard and adds it", async () => {
    mockCreateLabel.mockResolvedValue(
      ok({ id: uuid(23), name: "ops", color: "in-progress" }),
    );
    mockAddLabel.mockResolvedValue(ok(null));
    const { user } = setup();
    const sheet = await openLogin(user);
    await user.click(sheet.getByRole("button", { name: "Edit labels" }));
    await user.type(await labelSearch(), " ops {Enter}");
    await waitFor(() =>
      expect(mockAddLabel).toHaveBeenCalledWith({
        issueId: LOGIN.id,
        labelId: uuid(23),
      }),
    );
    expect(mockCreateLabel).toHaveBeenCalledWith({ name: "ops", color: "destructive" });
    expect(await labelSearch()).toHaveValue("");
  });

  it("does not offer a name that differs only in case", async () => {
    const { user } = setup();
    const sheet = await openLogin(user);
    await user.click(sheet.getByRole("button", { name: "Edit labels" }));
    await user.type(await labelSearch(), "BUG");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("option", { name: "Bug" })).toBeInTheDocument();
  });

  it("keeps the name when a label cannot be created", async () => {
    mockCreateLabel.mockResolvedValue(
      failed("Try again.", { name: "A label with this name already exists" }),
    );
    const { user } = setup();
    const sheet = await openLogin(user);
    await user.click(sheet.getByRole("button", { name: "Edit labels" }));
    await user.type(await labelSearch(), "ops{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("already exists");
    expect(await labelSearch()).toHaveValue("ops");
    expect(mockAddLabel).not.toHaveBeenCalled();
  });

  it("says so when a new label exists but could not be added", async () => {
    mockCreateLabel.mockResolvedValue(
      ok({ id: uuid(23), name: "ops", color: "in-progress" }),
    );
    mockAddLabel.mockResolvedValue(failed("Not added."));
    const { user } = setup();
    const sheet = await openLogin(user);
    await user.click(sheet.getByRole("button", { name: "Edit labels" }));
    await user.type(await labelSearch(), "ops{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Not added.");
    expect(mockCreateLabel).toHaveBeenCalledTimes(1);
  });

  it("rejects a name over the limit without a request", async () => {
    const { user } = setup();
    const sheet = await openLogin(user);
    await user.click(sheet.getByRole("button", { name: "Edit labels" }));
    await user.click(await labelSearch());
    await user.paste("x".repeat(41));
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(/40/);
    expect(mockCreateLabel).not.toHaveBeenCalled();
  });

  it("can take a label off again before the issue is created", async () => {
    mockCreate.mockResolvedValue(ok(LOGIN));
    const { user } = setup("/issues?project=KEY");
    const dialog = await openCreate(user);
    await user.type(dialog.getByLabelText("Title"), "New page");
    await user.click(dialog.getByRole("button", { name: "Add labels" }));
    await user.click(await screen.findByRole("option", { name: "docs" }));
    await user.click(screen.getByRole("option", { name: "Bug" }));
    await user.click(screen.getByRole("option", { name: "docs" }));
    await user.keyboard("{Escape}");
    await user.click(dialog.getByRole("button", { name: "Create issue" }));
    await expectClosed();
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ labelIds: [BUG.id] }),
    );
  });

  it("shows a failure that arrives after the menu was closed", async () => {
    const save = deferred<Awaited<ReturnType<typeof addIssueLabel>>>();
    mockAddLabel.mockReturnValue(save.promise);
    const { user } = setup();
    const sheet = await openLogin(user);
    await user.click(sheet.getByRole("button", { name: "Edit labels" }));
    await user.click(await screen.findByRole("option", { name: "docs" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
    await act(async () => save.resolve(failed("Not saved.")));
    expect(await sheet.findByRole("alert")).toHaveTextContent("Not saved.");
  });
});

describe("deleting an issue", () => {
  async function askToDelete(user: User) {
    const sheet = await openLogin(user);
    await user.click(sheet.getByRole("button", { name: "Delete issue" }));
    return within(await screen.findByRole("alertdialog", { name: "Delete KEY-2?" }));
  }

  it("changes nothing when cancelled", async () => {
    const { user } = setup();
    const prompt = await askToDelete(user);
    await user.click(prompt.getByRole("button", { name: "Cancel" }));
    await expectClosed("alertdialog");
    expect(mockDelete).not.toHaveBeenCalled();
    expect(url()).toContain("issue=KEY-2");
    await waitFor(() => expect(button("Delete issue")).toHaveFocus());
  });

  it("closes the sheet without asking about unsaved text", async () => {
    mockDelete.mockResolvedValue(ok(null));
    const { user, load } = setup("/issues?q=e");
    await user.click(button("KEY-1 Write README"));
    await user.type(await screen.findByLabelText("Title"), "!");
    await user.click(button("Delete issue"));
    const prompt = within(await screen.findByRole("alertdialog"));
    await user.click(prompt.getByRole("button", { name: "Delete issue" }));
    load({ ...SNAPSHOT, issues: [LOGIN, ANCIENT] });
    await expectClosed("alertdialog");
    await expectClosed();
    expect(mockDelete).toHaveBeenCalledWith({ id: README.id });
    expect(url()).toBe("/issues?q=e");
    expect(screen.queryByText("Write README")).toBeNull();
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });

  it("stays open with an error when it fails, then retries", async () => {
    mockDelete.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mockDelete.mockResolvedValueOnce(ok(null));
    const { user } = setup();
    const prompt = await askToDelete(user);
    await user.click(prompt.getByRole("button", { name: "Delete issue" }));
    expect(await prompt.findByRole("alert")).toHaveTextContent(
      "Slate could not be reached",
    );
    expect(url()).toContain("issue=KEY-2");
    await user.click(prompt.getByRole("button", { name: "Delete issue" }));
    await expectClosed("alertdialog");
    expect(url()).toBe("/issues");
  });
});
