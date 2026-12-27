"use client";

import {
  Columns3Icon,
  ListIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { View } from "@/lib/domain/view-state";
import { ariaKeyShortcuts } from "@/lib/shortcuts/shortcuts";
import { useIsApplePlatform } from "@/lib/shortcuts/use-shortcuts";
import { cn } from "@/lib/utils";

import { ActiveFilters } from "./active-filters";
import { SidebarTrigger } from "./app-shell";
import { FilterMenu } from "./filter-menu";
import { ArchivedBadge } from "./issue-list";
import { useOverlays } from "./overlay-provider";
import { ShortcutHint } from "./shortcut-hint";
import { useWorkspace } from "./workspace-context";

const VIEW_BUTTONS: { view: View; label: string; Icon: typeof ListIcon }[] = [
  { view: "list", label: "List", Icon: ListIcon },
  { view: "board", label: "Board", Icon: Columns3Icon },
];

/** The view's heading and controls. Use inside `AppShell`. */
export function Toolbar() {
  const { currentProject, viewHeadingRef, visibleIssues } = useWorkspace();
  const { createIssue } = useOverlays();
  const isApple = useIsApplePlatform();
  const isArchived = Boolean(currentProject?.archivedAt);
  const count = visibleIssues.length;

  // Narrow screens use three lines: heading, search and filter, view.
  return (
    <>
      <header className="flex shrink-0 items-center gap-2 border-b px-4 max-md:flex-wrap max-md:px-2 max-md:py-2 md:h-toolbar">
        <SidebarTrigger />
        <div className="flex min-w-0 flex-1 items-center gap-2 max-md:basis-[calc(100%-6.5rem)]">
          <h1
            ref={viewHeadingRef}
            tabIndex={-1}
            title={currentProject?.name}
            className="truncate text-xl font-semibold -outline-offset-2"
          >
            {currentProject?.name ?? "All issues"}
          </h1>
          {isArchived && <ArchivedBadge />}
          <p
            role="status"
            className="shrink-0 text-xs whitespace-nowrap text-muted-foreground"
          >
            {count} {count === 1 ? "issue" : "issues"}
          </p>
        </div>
        <SearchField className="max-md:order-1 max-md:flex-1 md:w-56" />
        <FilterMenu className="max-md:order-1 max-md:h-11" />
        <ViewSwitch className="max-md:order-1 max-md:basis-full" />
        {!isArchived && (
          <Button
            aria-label="New issue"
            aria-keyshortcuts={ariaKeyShortcuts("create", isApple)}
            className="max-md:size-11"
            onClick={createIssue}
          >
            <PlusIcon />
            <span className="max-md:hidden">New</span>
            <ShortcutHint id="create" className="max-md:hidden" />
          </Button>
        )}
      </header>
      <ActiveFilters />
    </>
  );
}

function SearchField({ className }: { className: string }) {
  const { searchInputRef, updateView, viewState } = useWorkspace();
  const isApple = useIsApplePlatform();
  // The URL updates in a transition, too late for typing. While the field has
  // focus it shows what was typed; otherwise it follows the URL.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? viewState.q;

  useEffect(() => {
    const onHistoryMove = () => setDraft(null);
    window.addEventListener("popstate", onHistoryMove);
    return () => window.removeEventListener("popstate", onHistoryMove);
  }, []);

  function change(q: string) {
    setDraft(q);
    updateView({ q });
  }

  return (
    <div role="search" className={cn("relative", className)}>
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={searchInputRef}
        type="search"
        aria-label="Search issues"
        aria-keyshortcuts={ariaKeyShortcuts("search", isApple)}
        placeholder="Search"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => change(event.target.value)}
        onBlur={() => setDraft(null)}
        className="px-8 max-md:h-11 max-md:pr-11 [&::-webkit-search-cancel-button]:hidden"
      />
      {text ? (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Clear search"
          className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground max-md:right-0 max-md:size-11"
          onClick={() => {
            searchInputRef.current?.focus();
            change("");
          }}
        >
          <XIcon />
        </Button>
      ) : (
        <ShortcutHint
          id="search"
          className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 max-md:hidden"
        />
      )}
    </div>
  );
}

function ViewSwitch({ className }: { className: string }) {
  const { updateView, viewState } = useWorkspace();
  return (
    <div
      role="group"
      aria-label="View"
      className={cn("flex shrink-0 rounded-md border", className)}
    >
      {VIEW_BUTTONS.map(({ view, label, Icon }) => (
        <Button
          key={view}
          variant="ghost"
          aria-pressed={viewState.view === view}
          className="h-7.5 -outline-offset-2 aria-pressed:bg-selected max-md:h-11 max-md:flex-1"
          onClick={() => updateView({ view })}
        >
          <Icon />
          {label}
        </Button>
      ))}
    </div>
  );
}
