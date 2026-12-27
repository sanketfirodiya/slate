import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, useSyncExternalStore } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  OverlayProvider,
  useOverlay,
  useOverlays,
  type OverlayType,
} from "@/components/workspace/overlay-provider";
import { ShortcutHelp } from "@/components/workspace/shortcut-help";
import {
  useIssueControlProps,
  useLeaveGuard,
  useWorkspace,
  WorkspaceProvider,
} from "@/components/workspace/workspace-context";
import {
  type Issue,
  type Project,
  type WorkspaceSnapshot,
} from "@/lib/domain/types";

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

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);
let push: jest.SpyInstance;
let replace: jest.SpyInstance;

const DATE = "2026-12-27T00:00:00Z";

function project(key: string, archivedAt: string | null = null): Project {
  return {
    id: `p-${key}`,
    key,
    name: key,
    archivedAt,
    createdAt: DATE,
    updatedAt: DATE,
  };
}

function issue(number: number, title: string): Issue {
  return {
    id: `i-${number}`,
    projectId: "p-KEY",
    projectKey: "KEY",
    number,
    title,
    description: "",
    status: "todo",
    priority: "none",
    labelIds: [],
    createdAt: DATE,
    updatedAt: DATE,
  };
}

const SNAPSHOT: WorkspaceSnapshot = {
  projects: [project("KEY"), project("OLD", DATE)],
  labels: [],
  issues: [issue(3, "Third"), issue(2, "Second"), issue(1, "First")],
};

function Row({ item }: { item: Issue }) {
  const { openIssue, openOverlay } = useOverlays();
  return (
    <li>
      <button {...useIssueControlProps(item)} onClick={() => openIssue(item)}>
        {item.title}
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger>{`Menu ${item.title}`}</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            onSelect={() =>
              openOverlay({ type: "delete-issue", issueId: item.id })
            }
          >
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function TestDialog({
  type,
  children,
}: {
  type: OverlayType;
  children?: React.ReactNode;
}) {
  const { open, onOpenChange, onCloseAutoFocus } = useOverlay(type);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogTitle>{type}</DialogTitle>
        <DialogDescription>Test dialog</DialogDescription>
        <input aria-label={`${type} field`} />
        {children}
      </DialogContent>
    </Dialog>
  );
}

function PaletteItems() {
  const { createIssue, openIssue } = useOverlays();
  const { issues } = useWorkspace();
  return (
    <>
      <button onClick={createIssue}>Palette create</button>
      <button onClick={() => openIssue(issues[2])}>Palette open First</button>
    </>
  );
}

function DiscardButton() {
  const { overlay, close } = useOverlay("discard-changes");
  return (
    <button
      onClick={() => {
        close();
        overlay?.onDiscard();
      }}
    >
      Discard
    </button>
  );
}

function DetailSheet() {
  const { viewState, openedIssue } = useWorkspace();
  const { closeIssue, openOverlay, returnIssueFocus } = useOverlays();
  const [dirty, setDirty] = useState(false);
  const [guard] = useState(() => (proceed: () => void) => {
    openOverlay({
      type: "discard-changes",
      onDiscard: () => {
        setDirty(false);
        proceed();
      },
    });
  });
  useLeaveGuard(dirty ? guard : null);
  return (
    <Sheet
      open={viewState.issue !== null}
      onOpenChange={(open) => !open && closeIssue()}
    >
      <SheetContent
        aria-describedby={undefined}
        onCloseAutoFocus={returnIssueFocus}
      >
        <SheetTitle>{`Detail ${openedIssue?.title}`}</SheetTitle>
        <input aria-label="Detail field" onChange={() => setDirty(true)} />
      </SheetContent>
    </Sheet>
  );
}

function View({ search = true }: { search?: boolean }) {
  const { searchInputRef, updateView, viewHeadingRef, visibleIssues } =
    useWorkspace();
  const { createIssue, overlays } = useOverlays();
  return (
    <>
      <h1 ref={viewHeadingRef} tabIndex={-1}>
        Issues
      </h1>
      {search && <input ref={searchInputRef} aria-label="Search" />}
      <button onClick={createIssue}>New</button>
      <button
        onClick={() => {
          updateView({ q: "first" });
          updateView({ statuses: ["todo"] });
        }}
      >
        Filter twice
      </button>
      <button onClick={() => updateView({ view: "board" })}>Board</button>
      <output>{JSON.stringify(overlays)}</output>
      <ul>
        {visibleIssues.map((item) => (
          <Row key={item.id} item={item} />
        ))}
      </ul>
      <TestDialog type="command-palette">
        <PaletteItems />
      </TestDialog>
      <TestDialog type="create-issue" />
      <TestDialog type="create-project" />
      <TestDialog type="delete-issue" />
      <TestDialog type="discard-changes">
        <DiscardButton />
      </TestDialog>
      <DetailSheet />
      <ShortcutHelp />
    </>
  );
}

function App(props: { snapshot?: WorkspaceSnapshot; search?: boolean }) {
  return (
    <WorkspaceProvider snapshot={props.snapshot ?? SNAPSHOT}>
      <OverlayProvider>
        <View search={props.search} />
      </OverlayProvider>
    </WorkspaceProvider>
  );
}

function setup(url = "/issues", props: Parameters<typeof App>[0] = {}) {
  realReplace(null, "", url);
  const user = userEvent.setup();
  return { user, ...render(<App {...props} />) };
}

const button = (name: string) => screen.getByRole("button", { name });
const dialog = (name: string) => screen.findByRole("dialog", { name });
const url = () => window.location.pathname + window.location.search;

async function expectClosed() {
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

beforeEach(() => {
  const notify = () => mockListeners.forEach((listener) => listener());
  push = jest
    .spyOn(window.history, "pushState")
    .mockImplementation((...args) => {
      realPush(...args);
      notify();
    });
  replace = jest
    .spyOn(window.history, "replaceState")
    .mockImplementation((...args) => {
      realReplace(...args);
      notify();
    });
});

afterEach(async () => {
  // Radix returns focus in a timer after unmounting. Let it run now, or it
  // would move focus in the next test.
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  jest.restoreAllMocks();
});

describe("focus return", () => {
  it("returns to the button that opened a dialog", async () => {
    const { user } = setup();
    await user.click(button("New"));
    await dialog("create-issue");
    await user.keyboard("{Escape}");
    await expectClosed();
    await waitFor(() => expect(button("New")).toHaveFocus());
  });

  it("returns to a clicked button that the browser did not focus", async () => {
    const { user } = setup();
    // Safari's behavior: the press does not move focus.
    button("New").addEventListener("mousedown", (event) =>
      event.preventDefault(),
    );
    await user.click(button("New"));
    await dialog("create-issue");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(button("New")).toHaveFocus());
  });

  it("returns to a menu's trigger, not its item", async () => {
    const { user } = setup();
    await user.click(button("Menu Second"));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await dialog("delete-issue");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(button("Menu Second")).toHaveFocus());
  });

  it("keeps the first opener from palette to dialog", async () => {
    const { user } = setup();
    await user.click(screen.getByLabelText("Search"));
    await user.keyboard("{Control>}k{/Control}");
    await dialog("command-palette");
    await user.click(button("Palette create"));
    const create = await dialog("create-issue");
    await waitFor(() =>
      expect(screen.queryByText("command-palette")).toBeNull(),
    );
    await waitFor(() =>
      expect(create).toContainElement(document.activeElement as HTMLElement),
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByLabelText("Search")).toHaveFocus());
  });

  it("closes only the topmost layer and returns into the one below", async () => {
    const { user } = setup();
    await user.click(button("New"));
    const field = await screen.findByLabelText("create-issue field");
    await user.type(field, "ck?");
    await user.keyboard("{Control>}k{/Control}");
    await dialog("command-palette");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveValue("ck?");
  });

  it("goes back to an open create dialog instead of starting another", async () => {
    const { user } = setup();
    await user.click(button("New"));
    const field = await screen.findByLabelText("create-issue field");
    await user.type(field, "Draft");
    await user.keyboard("{Control>}k{/Control}");
    await user.click(await screen.findByText("Palette create"));
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveValue("Draft");
  });

  it("falls back to the selected row, then the heading", async () => {
    const { user, rerender } = setup();
    await user.click(button("Menu Second"));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await dialog("delete-issue");
    rerender(
      <App
        snapshot={{
          ...SNAPSHOT,
          issues: SNAPSHOT.issues.filter((item) => item.number !== 2),
        }}
      />,
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByRole("heading")).toHaveFocus());

    await user.keyboard("j");
    act(() => button("Third").blur());
    await user.keyboard("c");
    await dialog("create-issue");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(button("Third")).toHaveFocus());
  });
});

describe("issue sheet", () => {
  it("returns to the row and keeps the rest of the URL", async () => {
    const { user } = setup("/issues?project=KEY&q=s&status=todo");
    await user.click(button("Second"));
    await dialog("Detail Second");
    expect(url()).toBe("/issues?project=KEY&q=s&status=todo&issue=KEY-2");
    await user.keyboard("{Escape}");
    await expectClosed();
    expect(url()).toBe("/issues?project=KEY&q=s&status=todo");
    await waitFor(() => expect(button("Second")).toHaveFocus());
  });

  it("returns to the palette's opener", async () => {
    const { user } = setup();
    act(() => button("New").focus());
    await user.keyboard("{Control>}k{/Control}");
    await user.click(await screen.findByText("Palette open First"));
    await dialog("Detail First");
    await waitFor(() =>
      expect(screen.queryByText("command-palette")).toBeNull(),
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(button("New")).toHaveFocus());
  });

  it("moves to the heading after closing an issue opened by its URL", async () => {
    const { user } = setup("/issues?issue=KEY-2");
    await dialog("Detail Second");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByRole("heading")).toHaveFocus());
  });

  it("asks before leaving unsaved changes, including from the palette", async () => {
    const { user } = setup();
    await user.click(button("Second"));
    const field = await screen.findByLabelText("Detail field");
    await user.type(field, "x");

    await user.keyboard("{Escape}");
    await dialog("discard-changes");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(field).toHaveFocus());
    expect(url()).toContain("KEY-2");

    await user.keyboard("{Control>}k{/Control}");
    await user.click(await screen.findByText("Palette open First"));
    await dialog("discard-changes");
    expect(url()).toContain("KEY-2");
    await user.click(screen.getByText("Discard"));
    await dialog("Detail First");
    expect(url()).toContain("KEY-1");
  });
});

describe("workspace shortcuts", () => {
  it("moves with J and K, stops at the ends, and opens with Enter", async () => {
    const { user } = setup();
    await user.keyboard("j");
    expect(button("Third")).toHaveFocus();
    await user.keyboard("k");
    expect(button("Third")).toHaveFocus();
    await user.keyboard("jjjj");
    expect(button("First")).toHaveFocus();
    await user.keyboard("k");
    expect(button("Second")).toHaveFocus();
    await user.keyboard("{Enter}");
    await dialog("Detail Second");
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("opens the selected issue when nothing has focus", async () => {
    const { user } = setup();
    await user.keyboard("j");
    act(() => button("Third").blur());
    await user.keyboard("{Enter}");
    await dialog("Detail Third");
  });

  it("continues from a row reached with Tab or the mouse", async () => {
    const { user } = setup();
    act(() => button("Second").focus());
    await user.keyboard("j");
    expect(button("First")).toHaveFocus();
  });

  it("leaves J and Enter alone in the board view", async () => {
    const { user } = setup("/issues?view=board");
    await user.keyboard("j{Enter}");
    expect(document.body).toHaveFocus();
    expect(url()).toBe("/issues?view=board");
  });

  it("focuses search without typing the slash", async () => {
    const { user } = setup();
    await user.keyboard("/");
    expect(screen.getByLabelText("Search")).toHaveFocus();
    expect(screen.getByLabelText("Search")).toHaveValue("");
  });

  it("does nothing for / when there is no search field", async () => {
    const { user } = setup("/issues", { search: false });
    await user.keyboard("/");
    expect(document.body).toHaveFocus();
  });

  it("preselects only an active project when creating", async () => {
    const { user, unmount } = setup("/issues?project=KEY");
    await user.keyboard("c");
    await dialog("create-issue");
    expect(screen.getByText(/"projectId":"p-KEY"/)).toBeInTheDocument();
    unmount();

    const second = setup("/issues?project=OLD");
    await second.user.keyboard("c");
    await dialog("create-issue");
    expect(screen.queryByText(/projectId/)).toBeNull();
  });

  it("asks for a project when none is active", async () => {
    const { user } = setup("/issues", {
      snapshot: { projects: [project("OLD", DATE)], labels: [], issues: [] },
    });
    await user.keyboard("c");
    await dialog("create-project");
    expect(screen.getByText(/"forIssue":true/)).toBeInTheDocument();
  });

  it("shows help with every shortcut and the platform's modifier", async () => {
    const { user } = setup();
    await user.keyboard("?");
    const help = within(await dialog("Keyboard shortcuts"));
    expect(help.getAllByRole("term")).toHaveLength(8);
    expect(help.getByText("Ctrl K")).toBeInTheDocument();
    await user.keyboard("c");
    expect(screen.queryByText("create-issue")).toBeNull();
  });
});

describe("updateView", () => {
  it("keeps both of two quick changes and replaces history", async () => {
    const { user } = setup();
    await user.click(button("Filter twice"));
    expect(url()).toBe("/issues?q=first&status=todo");
    expect(replace).toHaveBeenCalledTimes(2);
    expect(push).not.toHaveBeenCalled();
  });

  it("adds a history entry for a view change", async () => {
    const { user } = setup();
    await user.click(button("Board"));
    expect(push).toHaveBeenCalledTimes(1);
    expect(url()).toBe("/issues?view=board");
  });
});
