"use client";

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { issueIdentifier, type Issue } from "@/lib/domain/types";
import { useShortcuts } from "@/lib/shortcuts/use-shortcuts";

import { focusIssueControl, useWorkspace } from "./workspace-context";

/**
 * Every dialog in the workspace. The issue detail sheet is not one of them:
 * it is open whenever the URL names an issue.
 */
export type Overlay =
  | { type: "command-palette" }
  | { type: "shortcut-help" }
  /** `projectId` preselects a project. */
  | { type: "create-issue"; projectId?: string }
  /** `forIssue`: opened because an issue needs a project first. */
  | { type: "create-project"; forIssue?: boolean }
  | { type: "rename-project"; projectId: string }
  | { type: "archive-project"; projectId: string }
  | { type: "delete-issue"; issueId: string }
  /** `onDiscard` runs after the prompt has been closed. */
  | { type: "discard-changes"; onDiscard: () => void };

export type OverlayType = Overlay["type"];

interface Entry {
  overlay: Overlay;
  opener: HTMLElement | null;
}

interface OverlayContextValue {
  /** Open dialogs, topmost last. */
  overlays: Overlay[];
  /**
   * Opens a dialog on top of any others. Opened from the palette, it takes
   * the palette's place and will return focus to the palette's opener.
   */
  openOverlay: (overlay: Overlay) => void;
  /** Closes a dialog and any opened on top of it. */
  closeOverlay: (type: OverlayType) => void;
  /** Opens the create dialog, or asks for a project if none is active. */
  createIssue: () => void;
  /** Shows an issue in the detail sheet, closing the palette if open. */
  openIssue: (issue: Issue) => void;
  /** `force` skips the unsaved-changes guard, as after deleting the issue. */
  closeIssue: (options?: { force?: boolean }) => void;
  /** Pass to the content of any `Overlay` dialog; `useOverlay` returns it. */
  returnOverlayFocus: (event: Event) => void;
  /** Pass to the detail sheet's content as `onCloseAutoFocus`. */
  returnIssueFocus: (event: Event) => void;
}

const OverlayContext = createContext<OverlayContextValue | null>(null);

export function useOverlays(): OverlayContextValue {
  const value = use(OverlayContext);
  if (!value) throw new Error("useOverlays needs an OverlayProvider");
  return value;
}

/** Connects one dialog component to the provider. */
export function useOverlay<T extends OverlayType>(type: T) {
  const { overlays, closeOverlay, returnOverlayFocus } = useOverlays();
  const current =
    overlays.find(
      (overlay): overlay is Extract<Overlay, { type: T }> =>
        overlay.type === type,
    ) ?? null;

  const [latest, setLatest] = useState(current);
  if (current && current !== latest) setLatest(current);

  return {
    open: current !== null,
    /** Kept after closing, so the closing animation can still show it. */
    overlay: current ?? latest,
    close: () => closeOverlay(type),
    onOpenChange: (open: boolean) => {
      if (!open) closeOverlay(type);
    },
    onCloseAutoFocus: returnOverlayFocus,
  };
}

const DIALOG = '[role="dialog"], [role="alertdialog"]';
const POPUP = '[role="menu"], [data-slot="popover-content"]';

/** Menus and popovers close behind a dialog, so use what opened them. */
function outsidePopups(element: HTMLElement | null): HTMLElement | null {
  let current = element;
  let popup = current?.closest<HTMLElement>(POPUP);
  while (popup) {
    const trigger =
      document.querySelector<HTMLElement>(`[aria-controls="${popup.id}"]`) ??
      document.getElementById(popup.getAttribute("aria-labelledby") ?? "");
    if (!trigger || popup.contains(trigger)) return null;
    current = trigger;
    popup = current.closest<HTMLElement>(POPUP);
  }
  return current;
}

function focusedElement(): HTMLElement | null {
  const element = document.activeElement;
  return element instanceof HTMLElement && element !== document.body
    ? element
    : null;
}

/** A dialog that is animating out will take its controls with it. */
function isInClosingDialog(element: HTMLElement): boolean {
  return element.closest(DIALOG)?.getAttribute("data-state") === "closed";
}

function tryFocus(element: HTMLElement | null): boolean {
  if (!element?.isConnected || isInClosingDialog(element)) return false;
  element.focus();
  return document.activeElement === element;
}

/** Owns dialogs, focus return and the workspace's keyboard shortcuts. */
export function OverlayProvider({ children }: { children: ReactNode }) {
  const {
    activeProjects,
    currentProject,
    searchInputRef,
    selectedIssue,
    selectIssue,
    updateView,
    viewHeadingRef,
    viewState,
    visibleIssues,
  } = useWorkspace();

  const [entries, setEntries] = useState<Entry[]>([]);
  // The same value, readable by several calls within one event.
  const entriesRef = useRef<Entry[]>([]);
  /** Set from closing a dialog until its content has gone. */
  const pendingReturnRef = useRef<{ opener: HTMLElement | null } | null>(null);
  const issueOpenerRef = useRef<HTMLElement | null>(null);
  const pressedRef = useRef<HTMLElement | null>(null);

  // Safari does not focus a button when it is clicked.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      pressedRef.current =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("button, a[href], [role^=menuitem]")
          : null;
    };
    const onKeyDown = () => {
      pressedRef.current = null;
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  const commitEntries = useCallback((next: Entry[]) => {
    entriesRef.current = next;
    setEntries(next);
  }, []);

  const findOpener = useCallback((): HTMLElement | null => {
    const top = entriesRef.current.at(-1);
    if (top?.overlay.type === "command-palette") return top.opener;
    const focused = focusedElement();
    // Focus may still be inside a dialog that was closed a moment ago.
    if (pendingReturnRef.current && (!focused || focused.closest(DIALOG))) {
      return pendingReturnRef.current.opener;
    }
    return outsidePopups(focused ?? pressedRef.current);
  }, []);

  const closeOverlay = useCallback(
    (type: OverlayType) => {
      const index = entriesRef.current.findIndex(
        (entry) => entry.overlay.type === type,
      );
      if (index === -1) return;
      pendingReturnRef.current = { opener: entriesRef.current[index].opener };
      commitEntries(entriesRef.current.slice(0, index));
    },
    [commitEntries],
  );

  const openOverlay = useCallback(
    (overlay: Overlay) => {
      const current = entriesRef.current;
      const existing = current.findIndex(
        (entry) => entry.overlay.type === overlay.type,
      );
      if (existing !== -1) {
        // Already open, perhaps with unsaved text: go back to it.
        const above = current[existing + 1];
        if (above) closeOverlay(above.overlay.type);
        return;
      }
      const opener = findOpener();
      pendingReturnRef.current = null;
      commitEntries([
        ...current.filter((entry) => entry.overlay.type !== "command-palette"),
        { overlay, opener },
      ]);
    },
    [closeOverlay, commitEntries, findOpener],
  );

  const createIssue = useCallback(() => {
    if (activeProjects.length === 0) {
      openOverlay({ type: "create-project", forIssue: true });
      return;
    }
    openOverlay({
      type: "create-issue",
      projectId:
        currentProject && !currentProject.archivedAt
          ? currentProject.id
          : undefined,
    });
  }, [activeProjects, currentProject, openOverlay]);

  const openIssue = useCallback(
    (issue: Issue) => {
      // Moving between issues keeps the control that opened the sheet.
      if (!viewState.issue) issueOpenerRef.current = findOpener();
      selectIssue(issue.id);
      // Before closing the palette, so that a prompt about unsaved changes
      // takes the palette's place.
      updateView({ issue: issueIdentifier(issue) });
      closeOverlay("command-palette");
    },
    [closeOverlay, findOpener, selectIssue, updateView, viewState.issue],
  );

  const closeIssue = useCallback(
    (options?: { force?: boolean }) => updateView({ issue: null }, options),
    [updateView],
  );

  const restoreFocus = useCallback(
    (opener: HTMLElement | null) => {
      if (tryFocus(opener)) return;
      // Another layer may already have put focus somewhere useful.
      const focused = focusedElement();
      if (focused && !isInClosingDialog(focused)) return;
      if (selectedIssue && focusIssueControl(selectedIssue.id)) return;
      viewHeadingRef.current?.focus();
    },
    [selectedIssue, viewHeadingRef],
  );

  const returnOverlayFocus = useCallback(
    (event: Event) => {
      event.preventDefault();
      const pending = pendingReturnRef.current;
      // Nothing is pending when another dialog took this one's place.
      if (!pending) return;
      pendingReturnRef.current = null;
      restoreFocus(pending.opener);
    },
    [restoreFocus],
  );

  const returnIssueFocus = useCallback(
    (event: Event) => {
      event.preventDefault();
      const opener = issueOpenerRef.current;
      issueOpenerRef.current = null;
      restoreFocus(opener);
    },
    [restoreFocus],
  );

  function moveSelection(step: 1 | -1): void | false {
    if (viewState.view !== "list" || visibleIssues.length === 0) return false;
    const index = visibleIssues.findIndex(
      (issue) => issue.id === selectedIssue?.id,
    );
    const last = visibleIssues.length - 1;
    const next =
      index === -1 ? 0 : Math.min(Math.max(index + step, 0), last);
    selectIssue(visibleIssues[next].id);
    focusIssueControl(visibleIssues[next].id);
  }

  useShortcuts({
    palette: () => openOverlay({ type: "command-palette" }),
    help: () => openOverlay({ type: "shortcut-help" }),
    create: createIssue,
    search: () => {
      const input = searchInputRef.current;
      if (!input) return false;
      input.focus();
      input.select();
    },
    next: () => moveSelection(1),
    previous: () => moveSelection(-1),
    open: () => {
      if (viewState.view !== "list" || !selectedIssue) return false;
      openIssue(selectedIssue);
    },
  });

  const value = useMemo<OverlayContextValue>(
    () => ({
      overlays: entries.map((entry) => entry.overlay),
      openOverlay,
      closeOverlay,
      createIssue,
      openIssue,
      closeIssue,
      returnOverlayFocus,
      returnIssueFocus,
    }),
    [
      entries,
      openOverlay,
      closeOverlay,
      createIssue,
      openIssue,
      closeIssue,
      returnOverlayFocus,
      returnIssueFocus,
    ],
  );

  return <OverlayContext value={value}>{children}</OverlayContext>;
}
