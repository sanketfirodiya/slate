import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/workspace/app-shell";
import { EmptyState } from "@/components/workspace/empty-states";
import { IssueBoard } from "@/components/workspace/issue-board";
import { IssueList } from "@/components/workspace/issue-list";
import {
  OverlayProvider,
  useOverlay,
} from "@/components/workspace/overlay-provider";
import { Toolbar } from "@/components/workspace/toolbar";
import {
  useWorkspace,
  WorkspaceProvider,
} from "@/components/workspace/workspace-context";
import { updateIssue } from "@/lib/actions/issues";
import type { Issue, Project, WorkspaceSnapshot } from "@/lib/domain/types";

jest.mock("@/lib/actions/issues", () => ({ updateIssue: jest.fn() }));
jest.mock("@/lib/actions/projects", () => ({ addSampleData: jest.fn() }));
jest.mock("@/lib/auth/actions", () => ({
  resendConfirmation: jest.fn(),
  signOut: jest.fn(),
}));
jest.mock("sonner", () => ({
  toast: { error: jest.fn(), dismiss: jest.fn() },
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

const mockUpdate = jest.mocked(updateIssue);

const DATE = "2026-12-27T12:00:00Z";

function project(key: string, name: string, archivedAt: string | null = null): Project {
  return { id: `p-${key}`, key, name, archivedAt, createdAt: DATE, updatedAt: DATE };
}

function issue(
  projectKey: string,
  number: number,
  title: string,
  rest: Partial<Issue> = {},
): Issue {
  return {
    id: `i-${projectKey}-${number}`,
    projectId: `p-${projectKey}`,
    projectKey,
    number,
    title,
    description: "",
    status: "todo",
    priority: "none",
    labelIds: [],
    createdAt: `2026-12-${10 + number}T12:00:00Z`,
    updatedAt: DATE,
    ...rest,
  };
}

const LOGIN = issue("KEY", 3, "Fix login", {
  priority: "high",
  labelIds: ["l-1", "l-2", "l-3"],
});
const README = issue("KEY", 2, "Write README", { status: "backlog" });
const DEPLOY = issue("KEY", 1, "Deploy login page", {
  status: "done",
  priority: "high",
});
const OLD = issue("OLD", 5, "Ancient");
const SNAPSHOT: WorkspaceSnapshot = {
  projects: [project("KEY", "Tracker"), project("OLD", "Attic", DATE)],
  labels: [
    { id: "l-1", name: "bug", color: "destructive" },
    { id: "l-2", name: "docs", color: "link" },
    { id: "l-3", name: "ops", color: "urgent" },
  ],
  issues: [DEPLOY, LOGIN, README],
};

function withIssue(changed: Issue): WorkspaceSnapshot {
  return {
    ...SNAPSHOT,
    issues: SNAPSHOT.issues.map((item) =>
      item.id === changed.id ? changed : item,
    ),
  };
}

function View() {
  const { visibleIssues, viewState } = useWorkspace();
  const create = useOverlay("create-issue");
  return (
    <AppShell>
      <Toolbar />
      {create.open && <p>Create issue is open</p>}
      {visibleIssues.length === 0 ? (
        <EmptyState />
      ) : viewState.view === "board" ? (
        <IssueBoard />
      ) : (
        <IssueList />
      )}
    </AppShell>
  );
}

function App({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  return (
    <WorkspaceProvider snapshot={snapshot}>
      <OverlayProvider>
        <View />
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
const heading = () => screen.getByRole("heading", { level: 1 });
const search = () => screen.getByRole("searchbox", { name: "Search issues" });
const column = (name: string) => within(screen.getByRole("region", { name: new RegExp(`^${name}`) }));
const url = () => window.location.pathname + window.location.search;
/** Identifiers of the issues on screen, in order. */
const shown = () =>
  Array.from(document.querySelectorAll("[data-issue-control]")).map(
    (control) => control.textContent?.split(" ")[0],
  );

async function choose(user: User, menu: string, option: string) {
  await user.click(button(menu));
  await user.click(await screen.findByRole("menuitemradio", { name: option }));
}

async function toggleFilters(user: User, ...names: string[]) {
  await user.click(button(/^Filter/));
  for (const name of names) {
    await user.click(await screen.findByRole("menuitemcheckbox", { name }));
  }
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
}

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);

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

describe("views", () => {
  it("lists issues newest first with their properties", () => {
    setup();
    expect(shown()).toEqual(["KEY-3", "KEY-2", "KEY-1"]);
    const row = within(button("KEY-3 Fix login").closest("li")!);
    expect(row.getByRole("button", { name: "Status of KEY-3: Todo" })).toHaveTextContent("Todo");
    expect(row.getByRole("button", { name: "Priority of KEY-3: High" })).toBeInTheDocument();
    expect(row.getByText("Dec 13")).toBeInTheDocument();
    expect(row.getByText("bug")).toBeInTheDocument();
    expect(row.getByText("docs")).toBeInTheDocument();
    // The third label is counted for the eye and named for screen readers.
    expect(row.getByText("+1")).toBeInTheDocument();
    expect(row.getByText("ops")).toHaveClass("sr-only");
    expect(screen.getByRole("status")).toHaveTextContent("3 issues");
  });

  it("shows the same issues on the board, grouped by status", async () => {
    const { user } = setup("/issues?q=login&priority=high");
    expect(shown()).toEqual(["KEY-3", "KEY-1"]);
    await user.click(button("Board"));
    expect(url()).toBe("/issues?view=board&q=login&priority=high");
    expect(button("Board")).toHaveAttribute("aria-pressed", "true");
    expect(shown().sort()).toEqual(["KEY-1", "KEY-3"]);
    expect(
      within(screen.getByRole("main"))
        .getAllByRole("heading", { level: 2 })
        .map((item) => item.textContent),
    ).toEqual(["Backlog0 issues", "Todo1 issue", "In Progress0 issues", "Done1 issue"]);
    expect(column("Todo").getByRole("button", { name: "KEY-3 Fix login" })).toBeInTheDocument();
    expect(column("Done").getByRole("button", { name: "KEY-1 Deploy login page" })).toBeInTheDocument();
    expect(column("Backlog").queryByRole("list")).toBeNull();
  });

  it("opens an issue from either view and keeps the filters", async () => {
    const { user } = setup("/issues?q=login");
    await user.click(button("KEY-3 Fix login"));
    expect(url()).toBe("/issues?q=login&issue=KEY-3");
    cleanup();
    const board = setup("/issues?view=board&status=done");
    await board.user.click(button("KEY-1 Deploy login page"));
    expect(url()).toBe("/issues?view=board&status=done&issue=KEY-1");
  });

  it.each(["list", "board"])("shows archived issues read-only in the %s", (view) => {
    setup(`/issues?view=${view}`, { ...SNAPSHOT, issues: [OLD] });
    const item = within(button("OLD-5 Ancient").closest("li")!);
    expect(item.getByText("Archived")).toBeInTheDocument();
    expect(item.getAllByRole("button")).toHaveLength(1);
    expect(item.getByText("Todo")).toBeInTheDocument();
    expect(item.getByText("None")).toBeInTheDocument();
  });
});

describe("toolbar", () => {
  it("names the project and creates issues", async () => {
    const { user } = setup("/issues?project=KEY");
    expect(heading()).toHaveTextContent("Tracker");
    await user.click(button("New issue"));
    expect(screen.getByText("Create issue is open")).toBeInTheDocument();
  });

  it("does not offer new issues in an archived project", () => {
    setup("/issues?project=OLD");
    expect(heading()).toHaveTextContent("Attic");
    expect(screen.queryByRole("button", { name: "New issue" })).toBeNull();
  });

  it("searches identifier and title while typing, without shortcuts", async () => {
    const { user } = setup();
    await user.keyboard("/");
    expect(search()).toHaveFocus();
    await user.keyboard("LOGIN");
    expect(shown()).toEqual(["KEY-3", "KEY-1"]);
    await user.clear(search());
    await user.keyboard("key-2");
    expect(shown()).toEqual(["KEY-2"]);
    await user.clear(search());
    await user.keyboard("cjk/?");
    expect(search()).toHaveValue("cjk/?");
    expect(screen.queryByText("Create issue is open")).toBeNull();
    expect(screen.getByText("No matching issues")).toBeInTheDocument();
  });

  it("keeps typed spaces that the URL leaves out", async () => {
    const { user } = setup();
    await user.type(search(), " ");
    expect(search()).toHaveValue(" ");
    expect(url()).toBe("/issues");
  });

  it("follows search changes made elsewhere", async () => {
    const { user } = setup();
    await user.type(search(), "zzz");
    await user.click(button("Clear search and filters"));
    expect(search()).toHaveValue("");

    await user.type(search(), "login");
    act(() => {
      realReplace(null, "", "/issues?q=readme");
      mockListeners.forEach((listener) => listener());
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(search()).toHaveFocus();
    expect(search()).toHaveValue("readme");
  });

  it("clears the search from inside the field", async () => {
    const { user } = setup("/issues?q=login");
    await user.click(button("Clear search"));
    expect(search()).toHaveValue("");
    expect(search()).toHaveFocus();
    expect(shown()).toHaveLength(3);
  });
});

describe("filters", () => {
  it("combines several values and keeps the menu open", async () => {
    const { user } = setup();
    await toggleFilters(user, "Todo", "Done");
    expect(url()).toBe("/issues?status=todo,done");
    expect(shown()).toEqual(["KEY-3", "KEY-1"]);
    expect(button("Filter, 2 active")).toHaveFocus();
    await toggleFilters(user, "Todo", "High");
    expect(url()).toBe("/issues?status=done&priority=high");
    expect(shown()).toEqual(["KEY-1"]);
  });

  it("removes filters one at a time and keeps focus nearby", async () => {
    const { user } = setup("/issues?project=KEY&q=login&status=done&priority=high");
    const bar = within(screen.getByRole("group", { name: "Active filters" }));
    expect(bar.getAllByRole("button").map((item) => item.textContent)).toEqual([
      "Search:login",
      "Status:Done",
      "Priority:High",
      "Clear all",
    ]);
    await user.click(button("Remove filter Status: Done"));
    expect(url()).toBe("/issues?project=KEY&q=login&priority=high");
    expect(button("Remove filter Search: login")).toHaveFocus();
    await user.click(button("Remove filter Search: login"));
    expect(search()).toHaveValue("");
    expect(button("Remove filter Priority: High")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(url()).toBe("/issues?project=KEY");
    expect(screen.queryByRole("group", { name: "Active filters" })).toBeNull();
    expect(heading()).toHaveFocus();
  });

  it("clears everything at once but keeps project and view", async () => {
    const { user } = setup("/issues?project=KEY&view=board&q=x&status=done&priority=high");
    await user.click(button("Clear all"));
    expect(url()).toBe("/issues?project=KEY&view=board");
    expect(heading()).toHaveFocus();
  });
});

describe("list keyboard selection", () => {
  it("moves through the filtered rows and marks the selected one", async () => {
    const { user } = setup("/issues?q=login");
    await user.keyboard("j");
    expect(button("KEY-3 Fix login")).toHaveFocus();
    await user.keyboard("jj");
    expect(button("KEY-1 Deploy login page")).toHaveFocus();
    expect(button("KEY-1 Deploy login page").closest("li")).toHaveAttribute("data-selected");
    expect(document.querySelectorAll("[data-selected]")).toHaveLength(1);
    await user.keyboard("{Enter}");
    expect(url()).toBe("/issues?q=login&issue=KEY-1");
  });

  it("continues from a row whose menu has focus, and leaves Enter to it", async () => {
    const { user } = setup();
    act(() => button("Status of KEY-2: Backlog").focus());
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("menu")).toBeInTheDocument();
    expect(url()).toBe("/issues");
    await user.keyboard("j{Escape}");
    await waitFor(() => expect(button("Status of KEY-2: Backlog")).toHaveFocus());
    await user.keyboard("j");
    expect(button("KEY-1 Deploy login page")).toHaveFocus();
  });
});

describe("status and priority menus", () => {
  it("saves with the keyboard and shows the old value until data arrives", async () => {
    let finish = () => {};
    mockUpdate.mockReturnValue(
      new Promise((resolve) => {
        finish = () => resolve({ ok: true, data: LOGIN });
      }),
    );
    const { user, load } = setup();
    act(() => button("Status of KEY-3: Todo").focus());
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(screen.getByRole("menuitemradio", { name: "Backlog" })).toHaveFocus(),
    );
    expect(screen.getByRole("menuitemradio", { name: "Todo" })).toBeChecked();
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(mockUpdate).toHaveBeenCalledWith({ id: LOGIN.id, status: "in_progress" });

    const trigger = button("Status of KEY-3: Todo");
    expect(trigger).toHaveAttribute("aria-busy", "true");
    await waitFor(() => expect(trigger).toHaveFocus());
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("menu")).toBeNull();

    await act(async () => finish());
    load(withIssue({ ...LOGIN, status: "in_progress" }));
    expect(button("Status of KEY-3: In Progress")).toHaveFocus();
    expect(button("Status of KEY-3: In Progress")).toHaveAttribute("aria-busy", "false");
    await user.click(button("Board"));
    expect(column("In Progress").getByText("Fix login")).toBeInTheDocument();
  });

  it("does not save the current value again", async () => {
    const { user } = setup();
    await choose(user, "Priority of KEY-3: High", "High");
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("reports a failure, keeps the old value and can retry", async () => {
    jest.mocked(toast.error).mockReturnValue("toast-1");
    mockUpdate.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mockUpdate.mockResolvedValueOnce({ ok: true, data: LOGIN });
    const { user } = setup();
    await choose(user, "Priority of KEY-3: High", "Urgent");
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    const [message, options] = jest.mocked(toast.error).mock.calls[0];
    expect(message).toBe("The priority of KEY-3 was not saved");
    expect(options?.description).toMatch(/could not be reached/);
    expect(button("Priority of KEY-3: High")).toHaveAttribute("aria-busy", "false");

    const retry = options?.action as unknown as { onClick: () => void };
    await act(async () => retry.onClick());
    expect(mockUpdate).toHaveBeenCalledTimes(2);
    expect(mockUpdate).toHaveBeenLastCalledWith({ id: LOGIN.id, priority: "urgent" });
    expect(toast.dismiss).toHaveBeenCalledWith("toast-1");
    // Reusing an ID makes Sonner drop the message of a save that fails at once.
    expect(options).not.toHaveProperty("id");
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it("offers no retry when the issue cannot be changed", async () => {
    mockUpdate.mockResolvedValue({ ok: false, code: "not_available", message: "Gone" });
    const { user } = setup();
    await choose(user, "Status of KEY-3: Todo", "Done");
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ description: "Gone", action: undefined }),
      ),
    );
  });
});

describe("focus when an issue moves", () => {
  it("follows the card to its new column", async () => {
    mockUpdate.mockResolvedValue({ ok: true, data: LOGIN });
    const { user, load } = setup("/issues?view=board");
    await choose(user, "Status of KEY-3: Todo", "Done");
    await waitFor(() => expect(button("Status of KEY-3: Todo")).toHaveFocus());
    await act(async () => load(withIssue({ ...LOGIN, status: "done" })));
    expect(column("Done").getByRole("button", { name: "Status of KEY-3: Done" })).toHaveFocus();
  });

  it("follows the card even while its menu is still open", async () => {
    const { user, load } = setup("/issues?view=board");
    await user.click(button("Status of KEY-3: Todo"));
    await screen.findByRole("menu");
    await act(async () => load(withIssue({ ...LOGIN, status: "done" })));
    await waitFor(() =>
      expect(button("Status of KEY-3: Done")).toHaveFocus(),
    );
  });

  it("goes to the next row, then the previous, then the heading", async () => {
    const { load } = setup("/issues?status=todo,backlog,done");
    act(() => button("Status of KEY-2: Backlog").focus());
    const without = (...gone: Issue[]) => ({
      ...SNAPSHOT,
      issues: SNAPSHOT.issues.filter((item) => !gone.includes(item)),
    });
    await act(async () => load(without(README)));
    expect(button("KEY-1 Deploy login page")).toHaveFocus();
    await act(async () => load(without(README, DEPLOY)));
    expect(button("KEY-3 Fix login")).toHaveFocus();
    await act(async () => load(without(README, DEPLOY, LOGIN)));
    expect(heading()).toHaveFocus();
  });

  it("leaves focus alone when it is elsewhere", async () => {
    const { load } = setup("/issues?view=board");
    act(() => search().focus());
    await act(async () => load(withIssue({ ...LOGIN, status: "done" })));
    expect(search()).toHaveFocus();
  });
});
