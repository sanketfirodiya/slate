"use client";

import {
  CircleHelpIcon,
  Columns3Icon,
  FilterXIcon,
  FolderIcon,
  FolderPlusIcon,
  InboxIcon,
  ListIcon,
  PlusIcon,
  SearchIcon,
  type LucideIcon,
} from "lucide-react";
import { useRef, useState } from "react";

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  issueIdentifier,
  STATUS_NAMES,
  type Issue,
} from "@/lib/domain/types";
import {
  clearFilters,
  hasActiveFilters,
  matchesSearch,
} from "@/lib/domain/view-state";
import {
  ariaKeyShortcuts,
  getShortcut,
  type ShortcutId,
} from "@/lib/shortcuts/shortcuts";
import { useIsApplePlatform } from "@/lib/shortcuts/use-shortcuts";

import { StatusIcon } from "./issue-icons";
import { ArchivedBadge } from "./issue-list";
import { useOverlay, useOverlays } from "./overlay-provider";
import { ShortcutHint } from "./shortcut-hint";
import { useWorkspace } from "./workspace-context";

const RECENT_ISSUES = 5;
/** Rendering every match would make typing slow in a large workspace. */
const MAX_ISSUES = 20;

interface PaletteAction {
  id: string;
  label: string;
  Icon: LucideIcon;
  shortcut?: ShortcutId;
  run: () => void;
}

/** Runs actions and opens projects and issues. Mount once. */
export function CommandPalette() {
  const { open, onOpenChange, onCloseAutoFocus } =
    useOverlay("command-palette");
  const { searchInputRef } = useWorkspace();
  const focusSearchRef = useRef(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        // Fixed at the top, so it does not move as the results change.
        className="top-[12dvh] block translate-y-0 overflow-hidden p-0"
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus(event);
          if (focusSearchRef.current) searchInputRef.current?.focus();
          focusSearchRef.current = false;
        }}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Command palette</DialogTitle>
          <DialogDescription>
            Search for an action, project or issue.
          </DialogDescription>
        </DialogHeader>
        {/* Unmounted when closed, so it always opens with an empty search. */}
        <PaletteCommands
          onSearchIssues={() => {
            focusSearchRef.current = true;
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function PaletteCommands({ onSearchIssues }: { onSearchIssues: () => void }) {
  const { issues, projects, updateView, viewState } = useWorkspace();
  const { closeOverlay, createIssue, openIssue, openOverlay, overlays } =
    useOverlays();
  const isApple = useIsApplePlatform();
  const [query, setQuery] = useState("");

  /** Leaves any open issue, which can prompt about unsaved changes. */
  function show(update: Parameters<typeof updateView>[0]) {
    // Before closing, so that the prompt takes the palette's place.
    updateView(update);
    closeOverlay("command-palette");
  }

  const actions: PaletteAction[] = [
    {
      id: "create-issue",
      label: getShortcut("create").label,
      Icon: PlusIcon,
      shortcut: "create",
      run: createIssue,
    },
    {
      id: "create-project",
      label: "Create project",
      Icon: FolderPlusIcon,
      run: () => openOverlay({ type: "create-project" }),
    },
    viewState.view === "list"
      ? {
          id: "view-board",
          label: "Switch to board",
          Icon: Columns3Icon,
          run: () => show({ view: "board", issue: null }),
        }
      : {
          id: "view-list",
          label: "Switch to list",
          Icon: ListIcon,
          run: () => show({ view: "list", issue: null }),
        },
  ];
  // The search field cannot take focus while something else covers it.
  if (
    viewState.issue === null &&
    overlays.every(({ type }) => type === "command-palette")
  ) {
    actions.push({
      id: "search",
      label: getShortcut("search").label,
      Icon: SearchIcon,
      shortcut: "search",
      run: () => {
        onSearchIssues();
        closeOverlay("command-palette");
      },
    });
  }
  if (hasActiveFilters(viewState)) {
    actions.push({
      id: "clear-filters",
      label: "Clear search and filters",
      Icon: FilterXIcon,
      run: () => show(clearFilters),
    });
  }
  actions.push({
    id: "help",
    label: getShortcut("help").label,
    Icon: CircleHelpIcon,
    shortcut: "help",
    run: () => openOverlay({ type: "shortcut-help" }),
  });

  const shownActions = actions.filter(({ label }) => matches(label, query));
  const showAllIssues = matches("All issues", query);
  const shownProjects = projects.filter(({ key, name }) =>
    matches(`${key} ${name}`, query),
  );
  const foundIssues = findIssues(issues, query);
  const shownIssues = foundIssues.slice(
    0,
    query.trim() ? MAX_ISSUES : RECENT_ISSUES,
  );

  return (
    <Command
      label="Command palette"
      // Issues must match the way the search field matches them.
      shouldFilter={false}
      // They include Ctrl+K, which opens the palette.
      vimBindings={false}
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Type a command or search…"
      />
      <CommandList label="Results" className="max-h-[min(24rem,60dvh)]">
        <CommandEmpty>No matching actions, projects or issues.</CommandEmpty>
        {shownActions.length > 0 && (
          <CommandGroup heading="Actions">
            {shownActions.map(({ id, label, Icon, shortcut, run }) => (
              <CommandItem
                key={id}
                value={`action:${id}`}
                aria-keyshortcuts={
                  shortcut && ariaKeyShortcuts(shortcut, isApple)
                }
                className="max-md:h-11"
                onSelect={run}
              >
                <Icon />
                {label}
                {shortcut && <ShortcutHint id={shortcut} />}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {(showAllIssues || shownProjects.length > 0) && (
          <CommandGroup heading="Projects">
            {showAllIssues && (
              <CommandItem
                value="project:all"
                className="max-md:h-11"
                onSelect={() => show({ project: null, issue: null })}
              >
                <InboxIcon />
                All issues
              </CommandItem>
            )}
            {shownProjects.map((project) => (
              <CommandItem
                key={project.id}
                value={`project:${project.id}`}
                className="max-md:h-11"
                onSelect={() => show({ project: project.key, issue: null })}
              >
                <FolderIcon />
                <Code>{project.key}</Code>{" "}
                <span className="truncate">{project.name}</span>
                {project.archivedAt && <ArchivedBadge />}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {shownIssues.length > 0 && (
          <CommandGroup heading={query.trim() ? "Issues" : "Newest issues"}>
            {shownIssues.map((issue) => (
              <CommandItem
                key={issue.id}
                value={`issue:${issue.id}`}
                className="max-md:h-11"
                onSelect={() => openIssue(issue)}
              >
                <StatusIcon status={issue.status} />
                <Code>{issueIdentifier(issue)}</Code>{" "}
                <span className="truncate">{issue.title}</span>
                <span className="sr-only">, {STATUS_NAMES[issue.status]}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {query.trim() && foundIssues.length > shownIssues.length && (
          <p className="px-3 pb-2 text-xs text-muted-foreground">
            Showing {shownIssues.length} of {foundIssues.length} issues. Keep
            typing to narrow them down.
          </p>
        )}
      </CommandList>
    </Command>
  );
}

function Code({ children }: { children: string }) {
  return (
    <span className="shrink-0 font-mono text-xs text-muted-foreground">
      {children}
    </span>
  );
}

/** Whether the text contains every typed word, ignoring case and order. */
function matches(text: string, query: string): boolean {
  const lower = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => lower.includes(word));
}

/** Newest first, except that `KEY-1` puts KEY-1 ahead of KEY-12. */
function findIssues(issues: Issue[], query: string): Issue[] {
  const found = issues.filter((issue) => matchesSearch(issue, query));
  const identifier = query.trim().toUpperCase();
  const exact = found.findIndex(
    (issue) => issueIdentifier(issue) === identifier,
  );
  if (exact > 0) found.unshift(...found.splice(exact, 1));
  return found;
}
