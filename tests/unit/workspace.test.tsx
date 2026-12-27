import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { useSyncExternalStore } from "react";

import IssuesError from "@/app/issues/error";
import IssuesPage from "@/app/issues/page";
import { Workspace, type WorkspaceData } from "@/components/workspace/workspace";
import { requireUser, SessionError } from "@/lib/auth/session";
import { loadSnapshot } from "@/lib/data/snapshot";
import type { Issue, Project, WorkspaceSnapshot } from "@/lib/domain/types";

jest.mock("@/lib/actions/issues", () => ({}));
jest.mock("@/lib/actions/labels", () => ({}));
jest.mock("@/lib/actions/projects", () => ({}));
jest.mock("@/lib/auth/actions", () => ({}));
jest.mock("@/lib/data/snapshot", () => ({ loadSnapshot: jest.fn() }));
jest.mock("@/lib/auth/session", () => ({
  requireUser: jest.fn(),
  SessionError: class extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
}));
jest.mock("next/server", () => ({ connection: async () => {} }));

// Next.js re-renders useSearchParams after native history calls.
const mockRouter = { refresh: jest.fn() };
const mockListeners = new Set<() => void>();
jest.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`);
  },
  useRouter: () => mockRouter,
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

const DATE = "2026-12-27T12:00:00Z";

function project(key: string, name: string, archivedAt: string | null = null): Project {
  return { id: `p-${key}`, key, name, archivedAt, createdAt: DATE, updatedAt: DATE };
}

function issue(projectKey: string, number: number, title: string): Issue {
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
    createdAt: new Date(Date.UTC(2026, 0, number)).toISOString(),
    updatedAt: DATE,
  };
}

const tasks = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    issue("KEY", count - i, `Task ${count - i}`),
  );
// Newest first, as the loader returns them. Few, because role queries are slow
// in a large document.
const SNAPSHOT: WorkspaceSnapshot = {
  projects: [project("KEY", "Tracker"), project("OLD", "Attic", DATE)],
  labels: [],
  issues: [issue("OLD", 40, "Ancient"), ...tasks(6)],
};
const EMPTY: WorkspaceSnapshot = { projects: [], labels: [], issues: [] };

const EMAIL = "me@example.com";
/** What a reload of the page's data does. Set by `setup`. */
let reload: (data: WorkspaceData | null) => void;

function setup(url = "/issues", snapshot = SNAPSHOT) {
  window.history.replaceState(null, "", url);
  const { rerender } = render(<Workspace data={{ snapshot, userEmail: EMAIL }} />);
  reload = (data) => rerender(<Workspace data={data} />);
  return userEvent.setup();
}

type User = ReturnType<typeof userEvent.setup>;

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const url = () => window.location.pathname + window.location.search;
const heading = () => screen.getByRole("heading", { level: 1 });
const options = () =>
  screen.getAllByRole("option").map((option) => option.textContent);
const palette = () => screen.findByRole("dialog", { name: "Command palette" });

async function openPalette(user: User, query = "") {
  await user.keyboard("{Control>}k{/Control}");
  await palette();
  if (query) await user.keyboard(query);
}

async function expectNoDialog() {
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);

beforeAll(() => {
  // cmdk and the toaster need these, and jsdom has none.
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.setPointerCapture = () => {};
  window.matchMedia = ((media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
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

describe("command palette", () => {
  it("offers actions, projects and the newest issues", async () => {
    const user = setup();
    await openPalette(user);
    expect(screen.getByRole("combobox")).toHaveFocus();
    const shown = options();
    expect(shown).toEqual(
      expect.arrayContaining([
        "Create issueC",
        "Switch to board",
        "Search issues/",
        "Show keyboard shortcuts?",
        "All issues",
        "KEY Tracker",
        "OLD AtticArchived",
        "OLD-40 Ancient, Todo",
        "KEY-6 Task 6, Todo",
      ]),
    );
    expect(shown.filter((text) => /-\d/.test(text ?? ""))).toHaveLength(5);
  });

  it("puts an exact identifier first and limits the matches", async () => {
    const user = setup("/issues?view=board&q=none", {
      ...SNAPSHOT,
      issues: tasks(30),
    });
    await openPalette(user, "key-1");
    expect(options()[0]).toBe("KEY-1 Task 1, Todo");
    await user.clear(screen.getByRole("combobox"));
    await user.keyboard("task");
    expect(options()).toHaveLength(20);
    expect(screen.getByText(/Showing 20 of 30 issues/)).toBeInTheDocument();
  });

  it("opens an issue and returns focus to where the user was", async () => {
    const user = setup();
    await user.keyboard("j");
    const row = document.activeElement;
    await openPalette(user, "key-3{Enter}");
    await screen.findByRole("dialog", { name: "KEY-3" });
    expect(url()).toBe("/issues?issue=KEY-3");
    await user.keyboard("{Escape}");
    await expectNoDialog();
    expect(row).toHaveFocus();
  });

  it("opens a project", async () => {
    const user = setup();
    await openPalette(user, "tracker{Enter}");
    await expectNoDialog();
    expect(url()).toBe("/issues?project=KEY");
    expect(heading()).toHaveTextContent("Tracker");
  });

  it("matches the words of an action in any order", async () => {
    const user = setup();
    await openPalette(user, "project create{Enter}");
    expect(
      await screen.findByRole("dialog", { name: "Create project" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Command palette" })).toBeNull();
  });

  it("moves focus to the search field", async () => {
    const user = setup();
    await user.keyboard("j");
    await openPalette(user, "search{Enter}");
    await expectNoDialog();
    expect(screen.getByRole("searchbox")).toHaveFocus();
    // Only that once: closing it normally still returns focus.
    button("New issue").focus();
    await openPalette(user);
    await user.keyboard("{Escape}");
    await expectNoDialog();
    expect(button("New issue")).toHaveFocus();
  });

  it("does not offer the search field while an issue covers it", async () => {
    const user = setup("/issues?issue=KEY-2");
    await screen.findByRole("dialog", { name: "KEY-2" });
    await openPalette(user);
    expect(options()).not.toContain("Search issues/");
  });

  it("switches view and clears filters", async () => {
    const user = setup("/issues?q=task&status=todo");
    await openPalette(user, "board{Enter}");
    await expectNoDialog();
    expect(url()).toBe("/issues?view=board&q=task&status=todo");
    await openPalette(user, "clear{Enter}");
    await expectNoDialog();
    expect(url()).toBe("/issues?view=board");
  });

  it("asks before leaving unsaved changes", async () => {
    const user = setup("/issues?issue=KEY-2");
    await user.type(await screen.findByLabelText("Title"), " more");
    await openPalette(user, "tracker{Enter}");
    const prompt = within(await screen.findByRole("alertdialog"));
    expect(url()).toBe("/issues?issue=KEY-2");
    await user.click(prompt.getByRole("button", { name: "Discard" }));
    await expectNoDialog();
    expect(url()).toBe("/issues?project=KEY");
  });

  it("says when nothing matches", async () => {
    const user = setup();
    await openPalette(user, "zzz");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText(/No matching actions/)).toBeInTheDocument();
  });
});

describe("workspace", () => {
  it.each([
    ["c", "Create issue"],
    ["?", "Keyboard shortcuts"],
  ])("opens a dialog with %s", async (key, name) => {
    const user = setup();
    await user.keyboard(key);
    await screen.findByRole("dialog", { name });
    await user.keyboard("{Escape}");
    await expectNoDialog();
  });

  it.each([
    ["Rename…", "dialog", "Rename project"],
    ["Archive…", "alertdialog", "Tracker"],
  ])("opens %s from a project's menu", async (item, role, text) => {
    const user = setup();
    await user.click(button("Actions for Tracker"));
    await user.click(await screen.findByRole("menuitem", { name: item }));
    expect(await screen.findByRole(role)).toHaveTextContent(text);
  });

  it("asks before deleting an issue", async () => {
    const user = setup("/issues?issue=KEY-2");
    await user.click(await screen.findByRole("button", { name: "Delete issue" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("KEY-2");
  });

  it("shows the list, the board or an empty state", async () => {
    const user = setup("/issues?project=KEY");
    expect(screen.getByRole("list", { name: "Issues" })).toBeInTheDocument();
    await user.click(button("Board"));
    expect(screen.queryByRole("list", { name: "Issues" })).toBeNull();
    expect(screen.getByRole("heading", { name: /In Progress/ })).toBeInTheDocument();
    await user.type(screen.getByRole("searchbox"), "zzz");
    expect(screen.getByText("No matching issues")).toBeInTheDocument();
  });

  it("keeps unsaved text when a reload fails, and offers a retry", async () => {
    const user = setup("/issues?issue=KEY-2");
    const title = await screen.findByLabelText("Title");
    await user.type(title, " more");
    reload(null);
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(screen.getByText(/could not reload/)).toBeInTheDocument();
    expect(title).toBeInTheDocument();
    expect(title).toHaveValue("Task 2 more");

    // Tailwind's pointer-events-auto on the toaster has no effect in jsdom.
    expect(retry.closest("[data-sonner-toaster]")).toHaveClass("pointer-events-auto");
    await user.setup({ pointerEventsCheck: 0 }).click(retry);
    expect(mockRouter.refresh).toHaveBeenCalledTimes(1);
    expect(title).toBeInTheDocument();
    reload({ snapshot: { ...SNAPSHOT }, userEmail: EMAIL });
    await waitFor(() => expect(screen.queryByText(/could not reload/)).toBeNull());
    expect(title).toHaveValue("Task 2 more");
  });

  it("leaves a failed first load to the error screen", () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Workspace data={null} />)).toThrow("could not be loaded");
  });

  it("starts a new account empty", () => {
    setup("/issues", EMPTY);
    expect(screen.getByText("Create your first project")).toBeInTheDocument();
    expect(button("Add sample data")).toBeInTheDocument();
  });
});

describe("/issues", () => {
  const mockUser = jest.mocked(requireUser);
  const mockLoad = jest.mocked(loadSnapshot);

  /** Runs the async Server Component inside the page's Suspense boundary. */
  function load() {
    const { children } = (IssuesPage() as ReactElement<{ children: ReactElement }>)
      .props;
    return (children.type as () => Promise<ReactElement>)();
  }

  beforeEach(() => {
    mockUser.mockResolvedValue({
      user: { id: "u", email: EMAIL },
    } as Awaited<ReturnType<typeof requireUser>>);
  });

  it("shows the loading outline", () => {
    render((IssuesPage() as ReactElement<{ fallback: ReactElement }>).props.fallback);
    expect(screen.getByRole("status")).toHaveTextContent("Loading your workspace");
  });

  it("passes the workspace to the client", async () => {
    mockLoad.mockResolvedValue(SNAPSHOT);
    expect((await load()).props).toEqual({
      data: { snapshot: SNAPSHOT, userEmail: EMAIL },
    });
  });

  it.each(["unauthenticated", "not_configured"] as const)(
    "redirects to sign-in when %s",
    async (code) => {
      mockUser.mockRejectedValue(new SessionError(code));
      await expect(load()).rejects.toThrow("redirect /sign-in");
    },
  );

  it("redirects when the session is rejected while loading", async () => {
    mockLoad.mockRejectedValue(new SessionError("unauthenticated"));
    await expect(load()).rejects.toThrow("redirect /sign-in");
  });

  it("reports other failures as missing data", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    mockUser.mockRejectedValueOnce(new SessionError("unavailable"));
    expect((await load()).props).toEqual({ data: null });
    mockLoad.mockRejectedValue(new Error("no database"));
    expect((await load()).props).toEqual({ data: null });
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("offers a retry after a failed load", async () => {
    const retry = jest.fn();
    render(<IssuesError retry={retry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
    expect(button("Try again")).toHaveFocus();
    await userEvent.setup().keyboard("{Enter}");
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
