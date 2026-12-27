import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AppShell, SidebarTrigger } from "@/components/workspace/app-shell";
import { ArchiveProjectDialog } from "@/components/workspace/archive-project-dialog";
import { EmptyState } from "@/components/workspace/empty-states";
import {
  OverlayProvider,
  useOverlay,
} from "@/components/workspace/overlay-provider";
import { ProjectDialog } from "@/components/workspace/project-dialog";
import {
  useWorkspace,
  WorkspaceProvider,
} from "@/components/workspace/workspace-context";
import { WorkspaceSkeleton } from "@/components/workspace/workspace-skeleton";
import {
  addSampleData,
  archiveProject,
  createProject,
  renameProject,
} from "@/lib/actions/projects";
import { signOut } from "@/lib/auth/actions";
import type { Issue, Project, WorkspaceSnapshot } from "@/lib/domain/types";

jest.mock("@/lib/actions/projects", () => ({
  addSampleData: jest.fn(),
  archiveProject: jest.fn(),
  createProject: jest.fn(),
  renameProject: jest.fn(),
}));
jest.mock("@/lib/auth/actions", () => ({
  resendConfirmation: jest.fn(),
  signOut: jest.fn(),
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn() } }));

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

const mockCreate = jest.mocked(createProject);
const mockRename = jest.mocked(renameProject);
const mockArchive = jest.mocked(archiveProject);
const mockSample = jest.mocked(addSampleData);

const DATE = "2026-12-27T00:00:00Z";

function project(
  key: string,
  name: string,
  archivedAt: string | null = null,
): Project {
  return { id: `p-${key}`, key, name, archivedAt, createdAt: DATE, updatedAt: DATE };
}

// The rename schema requires a real ID.
const KEY: Project = {
  ...project("KEY", "Tracker"),
  id: "11111111-1111-4111-8111-111111111111",
};
const OLD = project("OLD", "Attic", DATE);
const EMPTY: WorkspaceSnapshot = { projects: [], labels: [], issues: [] };
const SNAPSHOT: WorkspaceSnapshot = { ...EMPTY, projects: [KEY, OLD] };
const ISSUE: Issue = {
  id: "i-1",
  projectId: KEY.id,
  projectKey: "KEY",
  number: 1,
  title: "First",
  description: "",
  status: "todo",
  priority: "none",
  labelIds: [],
  createdAt: DATE,
  updatedAt: DATE,
};

/** Stands in for the prompt, which is not part of these components. */
function DiscardPrompt() {
  const { open, overlay, close, onCloseAutoFocus } =
    useOverlay("discard-changes");
  return (
    <AlertDialog open={open}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogTitle>Discard?</AlertDialogTitle>
        <AlertDialogDescription>Test prompt</AlertDialogDescription>
        <button
          onClick={() => {
            close();
            overlay?.onDiscard();
          }}
        >
          Discard
        </button>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function View() {
  const { viewHeadingRef, visibleIssues } = useWorkspace();
  const create = useOverlay("create-issue");
  return (
    <AppShell>
      <SidebarTrigger />
      <h1 ref={viewHeadingRef} tabIndex={-1}>
        Issues
      </h1>
      {create.open && <p>Create issue is open</p>}
      {visibleIssues.length === 0 && <EmptyState />}
    </AppShell>
  );
}

function App({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  return (
    <WorkspaceProvider snapshot={snapshot} userEmail="a@b.co">
      <OverlayProvider>
        <View />
        <ProjectDialog />
        <ArchiveProjectDialog />
        <DiscardPrompt />
      </OverlayProvider>
    </WorkspaceProvider>
  );
}

function setup(snapshot = SNAPSHOT, url = "/issues") {
  window.history.replaceState(null, "", url);
  const user = userEvent.setup();
  const { rerender } = render(<App snapshot={snapshot} />);
  return {
    user,
    load: (next: WorkspaceSnapshot) => rerender(<App snapshot={next} />),
  };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const heading = () => screen.getByRole("heading", { level: 1 });
const url = () => window.location.pathname + window.location.search;
const failed = (message: string, fieldErrors?: Record<string, string>) => ({
  ok: false as const,
  code: "conflict" as const,
  message,
  fieldErrors,
});

async function openCreate(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    within(screen.getByRole("navigation")).getByRole("button", {
      name: "Create project",
    }),
  );
  return within(await screen.findByRole("dialog", { name: "Create project" }));
}

async function chooseAction(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await user.click(button("Actions for Tracker"));
  await user.click(await screen.findByRole("menuitem", { name }));
}

async function expectClosed(role = "dialog") {
  await waitFor(() => expect(screen.queryByRole(role)).toBeNull());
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
  // jsdom has no matchMedia.
  window.matchMedia = jest.fn().mockReturnValue({
    matches: false,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  });
});

afterEach(async () => {
  // Radix returns focus in a timer after unmounting.
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  jest.restoreAllMocks();
});

describe("creating a project", () => {
  it("rejects a missing name and an invalid key beside each field", async () => {
    const { user } = setup();
    const dialog = await openCreate(user);
    await user.type(dialog.getByLabelText("Key"), "1A");
    await user.click(dialog.getByRole("button", { name: "Create project" }));

    expect(dialog.getByLabelText("Name")).toHaveAccessibleDescription(
      "Name is required",
    );
    expect(dialog.getByLabelText("Name")).toHaveFocus();
    expect(dialog.getByLabelText("Key")).toHaveAccessibleDescription(
      /starting with a letter/,
    );
    expect(dialog.getByLabelText("Key")).toBeInvalid();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("saves the key in capitals and shows the new project", async () => {
    mockCreate.mockResolvedValue({ ok: true, data: project("WEB", "Website") });
    const { user } = setup(SNAPSHOT, "/issues?view=board&q=x");
    const dialog = await openCreate(user);
    await user.type(dialog.getByLabelText("Name"), "Website");
    await user.type(dialog.getByLabelText("Key"), "web{Enter}");

    await expectClosed();
    expect(mockCreate).toHaveBeenCalledWith({ name: "Website", key: "WEB" });
    expect(url()).toBe("/issues?project=WEB&view=board&q=x");
  });

  it("shows a duplicate key at the field and keeps the text", async () => {
    mockCreate.mockResolvedValue(
      failed("Choose a different key and try again.", {
        key: "KEY is already used by another project",
      }),
    );
    const { user } = setup();
    const dialog = await openCreate(user);
    await user.type(dialog.getByLabelText("Name"), "Again");
    await user.type(dialog.getByLabelText("Key"), "KEY{Enter}");

    expect(await dialog.findByRole("alert")).toHaveTextContent(
      "Choose a different key",
    );
    expect(dialog.getByLabelText("Key")).toHaveAccessibleDescription(
      "KEY is already used by another project",
    );
    await waitFor(() => expect(dialog.getByLabelText("Key")).toHaveFocus());
    expect(dialog.getByLabelText("Name")).toHaveValue("Again");
    expect(url()).toBe("/issues");
  });

  it("keeps the text when offline, then saves on retry", async () => {
    mockCreate.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mockCreate.mockResolvedValueOnce({
      ok: true,
      data: project("WEB", "Website"),
    });
    const { user } = setup();
    const dialog = await openCreate(user);
    await user.type(dialog.getByLabelText("Name"), "Website");
    await user.type(dialog.getByLabelText("Key"), "WEB{Enter}");
    expect(await dialog.findByRole("alert")).toHaveTextContent(
      "Slate could not be reached",
    );
    expect(dialog.getByLabelText("Name")).toHaveValue("Website");
    await user.click(dialog.getByRole("button", { name: "Create project" }));
    await expectClosed();
  });

  it("submits once and stays open while saving", async () => {
    let finish = () => {};
    mockCreate.mockReturnValue(
      new Promise((resolve) => {
        finish = () => resolve({ ok: true, data: project("WEB", "Website") });
      }),
    );
    const { user } = setup();
    const dialog = await openCreate(user);
    await user.type(dialog.getByLabelText("Name"), "Website");
    await user.type(dialog.getByLabelText("Key"), "WEB{Enter}{Enter}");
    await user.keyboard("{Escape}");
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByText("Discard")).toBeNull();
    expect(mockCreate).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await expectClosed();
  });

  it("asks before discarding text, but not when there is none", async () => {
    const { user } = setup();
    await openCreate(user);
    await user.keyboard("{Escape}");
    await expectClosed();

    const dialog = await openCreate(user);
    await user.type(dialog.getByLabelText("Name"), "Draft");
    await user.keyboard("{Escape}");
    expect(dialog.getByLabelText("Name")).toHaveValue("Draft");
    await user.click(await screen.findByText("Discard"));
    await expectClosed();
    await expectClosed("alertdialog");
    await waitFor(() => expect(button("Create project")).toHaveFocus());
    expect(
      (await openCreate(user)).getByLabelText("Name"),
    ).toHaveValue("");
  });
});

describe("renaming a project", () => {
  it("starts from the current name and returns focus to the menu", async () => {
    mockRename.mockResolvedValue({ ok: true, data: KEY });
    const { user } = setup();
    await chooseAction(user, "Rename…");
    const name = await screen.findByLabelText("Name");
    expect(name).toHaveValue("Tracker");
    expect(screen.queryByLabelText("Key")).toBeNull();
    await user.clear(name);
    await user.type(name, "   {Enter}");
    expect(name).toHaveAccessibleDescription("Name is required");
    await user.clear(name);
    await user.type(name, "New name{Enter}");
    await expectClosed();
    expect(mockRename).toHaveBeenCalledTimes(1);
    expect(mockRename).toHaveBeenCalledWith({ id: KEY.id, name: "New name" });
    await waitFor(() => expect(button("Actions for Tracker")).toHaveFocus());
  });

  it("does not save an unchanged name", async () => {
    const { user } = setup();
    await chooseAction(user, "Rename…");
    await user.type(await screen.findByLabelText("Name"), "{Enter}");
    await expectClosed();
    expect(mockRename).not.toHaveBeenCalled();
  });
});

describe("archiving a project", () => {
  it("warns that it is permanent and does nothing on cancel", async () => {
    const { user } = setup();
    await chooseAction(user, "Archive…");
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveAccessibleName("Archive “Tracker”?");
    expect(dialog).toHaveAccessibleDescription(/cannot be undone/);
    await waitFor(() => expect(button("Cancel")).toHaveFocus());
    await user.keyboard("{Enter}");
    await expectClosed("alertdialog");
    expect(mockArchive).not.toHaveBeenCalled();
    await waitFor(() => expect(button("Actions for Tracker")).toHaveFocus());
  });

  it("shows a failure, then archives and moves focus to the heading", async () => {
    mockArchive.mockResolvedValueOnce(failed("Not archived"));
    mockArchive.mockResolvedValueOnce({ ok: true, data: KEY });
    const { user, load } = setup();
    await chooseAction(user, "Archive…");
    await user.click(await screen.findByText("Archive project"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not archived");
    await user.click(button("Archive project"));
    await expectClosed("alertdialog");
    expect(mockArchive).toHaveBeenLastCalledWith({ id: KEY.id });

    await waitFor(() => expect(button("Actions for Tracker")).toHaveFocus());
    load({ ...EMPTY, projects: [{ ...KEY, archivedAt: DATE }, OLD] });
    expect(heading()).toHaveFocus();
  });
});

describe("sidebar", () => {
  // The refreshed data can arrive before or after the dialog has closed.
  it.each(["before", "after"])(
    "keeps focus in the sheet when data arrives %s archiving ends",
    async (order) => {
      const archived = {
        ...EMPTY,
        projects: [{ ...KEY, archivedAt: DATE }, OLD],
      };
      const { user, load } = setup();
      mockArchive.mockImplementation(async () => {
        if (order === "before") act(() => load(archived));
        return { ok: true, data: KEY };
      });
      await user.click(button("Open navigation"));
      const sheet = await screen.findByRole("dialog", { name: "Navigation" });
      await chooseAction(user, "Archive…");
      await user.click(await screen.findByText("Archive project"));
      await expectClosed("alertdialog");
      if (order === "after") {
        await waitFor(() =>
          expect(button("Actions for Tracker")).toHaveFocus(),
        );
        load(archived);
      }
      await waitFor(() => expect(sheet).toHaveFocus());
    },
  );

  it("switches project, keeping view and filters", async () => {
    const { user } = setup(SNAPSHOT, "/issues?view=board&status=todo");
    expect(button("All issues")).toHaveAttribute("aria-current", "page");
    await user.click(button("KEY Tracker"));
    expect(url()).toBe("/issues?project=KEY&view=board&status=todo");
    expect(button("KEY Tracker")).toHaveAttribute("aria-current", "page");
    await user.click(button("All issues"));
    expect(url()).toBe("/issues?view=board&status=todo");
  });

  it("lists archived projects separately, without actions", async () => {
    const { user } = setup();
    expect(screen.queryByRole("button", { name: "OLD Attic" })).toBeNull();
    await user.click(button("Archived"));
    await user.click(button("OLD Attic"));
    expect(url()).toBe("/issues?project=OLD");
    expect(screen.queryByRole("button", { name: "Actions for Attic" })).toBeNull();
  });

  it("shows the archived list when one of them is open", () => {
    setup(SNAPSHOT, "/issues?project=OLD");
    expect(button("OLD Attic")).toHaveAttribute("aria-current", "page");
  });

  it("closes the narrow-screen sheet after choosing a project", async () => {
    const { user } = setup();
    await user.click(button("Open navigation"));
    const sheet = await screen.findByRole("dialog", { name: "Navigation" });
    await user.click(within(sheet).getByRole("button", { name: "KEY Tracker" }));
    await expectClosed();
    await waitFor(() => expect(button("Open navigation")).toHaveFocus());
  });

  it("closes the narrow-screen sheet when the window widens", async () => {
    const listeners = new Set<() => void>();
    const query = {
      matches: false,
      addEventListener: (_: string, listener: () => void) =>
        listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) =>
        listeners.delete(listener),
    };
    window.matchMedia = jest.fn().mockReturnValue(query);
    const { user } = setup();
    await user.click(button("Open navigation"));
    await screen.findByRole("dialog", { name: "Navigation" });
    query.matches = true;
    act(() => listeners.forEach((listener) => listener()));
    await expectClosed();
    expect(listeners.size).toBe(0);
  });

  it("reports a failed sign-out", async () => {
    jest.mocked(signOut).mockRejectedValue(new TypeError("Failed to fetch"));
    const { user } = setup();
    await user.click(button("Account"));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining("still be signed in"),
      ),
    );
  });
});

describe("empty states", () => {
  it("offers a project or sample data, and adds nothing by itself", async () => {
    mockSample.mockResolvedValueOnce(failed("Not added"));
    mockSample.mockResolvedValueOnce({ ok: true, data: KEY });
    const { user, load } = setup(EMPTY);
    expect(screen.getByText("Create your first project")).toBeInTheDocument();
    expect(mockSample).not.toHaveBeenCalled();

    await user.click(button("Add sample data"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not added");
    await user.click(button("Add sample data"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    load({ ...SNAPSHOT, issues: [ISSUE] });
    expect(screen.queryByText("Create your first project")).toBeNull();
    expect(heading()).toHaveFocus();
  });

  it("offers to create an issue", async () => {
    const { user } = setup();
    expect(screen.getByText("No issues yet")).toBeInTheDocument();
    await user.click(button("Create issue"));
    expect(screen.getByText("Create issue is open")).toBeInTheDocument();
  });

  it("explains that an issue needs an active project", async () => {
    const { user } = setup({ ...EMPTY, projects: [OLD] });
    await user.click(button("Create issue"));
    expect(await screen.findByRole("dialog")).toHaveAccessibleDescription(
      /create an active project first/,
    );
  });

  it("does not offer new issues in an archived project", async () => {
    const { user } = setup(SNAPSHOT, "/issues?project=OLD");
    expect(screen.queryByRole("button", { name: "Create issue" })).toBeNull();
    await user.click(button("View all issues"));
    expect(url()).toBe("/issues");
  });

  it("clears search and filters but keeps the project and view", async () => {
    const { user } = setup(
      { ...SNAPSHOT, issues: [ISSUE] },
      "/issues?project=KEY&view=board&q=zzz&status=done&priority=low",
    );
    expect(screen.getByText("No matching issues")).toBeInTheDocument();
    await user.click(button("Clear search and filters"));
    expect(url()).toBe("/issues?project=KEY&view=board");
    expect(heading()).toHaveFocus();
  });
});

it("announces loading", () => {
  render(<WorkspaceSkeleton />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading your workspace…");
});
