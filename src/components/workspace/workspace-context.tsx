"use client";

import { useSearchParams } from "next/navigation";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import {
  issueIdentifier,
  type Issue,
  type Project,
  type WorkspaceSnapshot,
} from "@/lib/domain/types";
import {
  getVisibleIssues,
  parseViewState,
  viewStateHref,
  type ViewState,
} from "@/lib/domain/view-state";

/** Decides whether to call `proceed`, which leaves the open issue. */
export type LeaveGuard = (proceed: () => void) => void;

export type ViewUpdate =
  | Partial<ViewState>
  | ((current: ViewState) => ViewState);

interface WorkspaceContextValue extends WorkspaceSnapshot {
  userEmail: string | null;
  /** Projects that accept new issues. */
  activeProjects: Project[];
  viewState: ViewState;
  /** The project being viewed, or null for all issues. */
  currentProject: Project | null;
  /** The issue in the URL. Null if there is none or it does not exist. */
  openedIssue: Issue | null;
  /** What the list and board show, newest first. */
  visibleIssues: Issue[];
  /** Null when the selected issue is not visible. */
  selectedIssue: Issue | null;
  selectIssue: (id: string | null) => void;
  /**
   * Changes the URL without a server request. Changing the project or view,
   * or opening an issue, adds a history entry; anything else replaces it.
   * Leaving an open issue asks its guard first, unless `force` is set.
   */
  updateView: (update: ViewUpdate, options?: { force?: boolean }) => void;
  leaveGuardRef: RefObject<LeaveGuard | null>;
  /** Attach to the issue search field; `/` focuses it. */
  searchInputRef: RefObject<HTMLInputElement | null>;
  /**
   * Attach to the view's heading, with `tabIndex={-1}`. It receives focus
   * when a closed dialog has nothing better to return to.
   */
  viewHeadingRef: RefObject<HTMLHeadingElement | null>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace(): WorkspaceContextValue {
  const value = use(WorkspaceContext);
  if (!value) throw new Error("useWorkspace needs a WorkspaceProvider");
  return value;
}

const ISSUE_CONTROL = "data-issue-control";

/** Focuses an issue's open control. False if it is not on screen. */
export function focusIssueControl(id: string): boolean {
  const control = Array.from(
    document.querySelectorAll<HTMLElement>(`[${ISSUE_CONTROL}]`),
  ).find((element) => element.getAttribute(ISSUE_CONTROL) === id);
  control?.focus();
  return control !== undefined && document.activeElement === control;
}

/**
 * Props for the button that opens an issue, in the list and on the board.
 * They let J and K focus it, and make focusing it select the issue.
 */
export function useIssueControlProps(issue: Issue) {
  const { selectIssue } = useWorkspace();
  return {
    [ISSUE_CONTROL]: issue.id,
    onFocus: () => selectIssue(issue.id),
  };
}

/** Runs before the open issue is left. Pass null when nothing is unsaved. */
export function useLeaveGuard(guard: LeaveGuard | null): void {
  const { leaveGuardRef } = useWorkspace();
  useEffect(() => {
    leaveGuardRef.current = guard;
    return () => {
      leaveGuardRef.current = null;
    };
  }, [guard, leaveGuardRef]);
}

/** Uses the URL, so it must be rendered inside a Suspense boundary. */
export function WorkspaceProvider({
  snapshot,
  userEmail = null,
  children,
}: {
  snapshot: WorkspaceSnapshot;
  userEmail?: string | null;
  children: ReactNode;
}) {
  const { projects, labels, issues } = snapshot;
  const searchParams = useSearchParams();
  const [selectedId, selectIssue] = useState<string | null>(null);
  const leaveGuardRef = useRef<LeaveGuard | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const viewHeadingRef = useRef<HTMLHeadingElement>(null);

  const projectKeys = useMemo(
    () => projects.map((project) => project.key),
    [projects],
  );
  const viewState = useMemo(
    () => parseViewState(searchParams, projectKeys),
    [searchParams, projectKeys],
  );
  const visibleIssues = useMemo(
    () => getVisibleIssues(issues, viewState),
    [issues, viewState],
  );

  const updateView = useCallback(
    (update: ViewUpdate, { force = false }: { force?: boolean } = {}) => {
      // The hook's value lags behind the address bar, which would lose the
      // first of two quick changes.
      const current = parseViewState(
        new URLSearchParams(window.location.search),
        projectKeys,
      );
      const next =
        typeof update === "function"
          ? update(current)
          : { ...current, ...update };

      const commit = () => {
        const href = viewStateHref(next);
        if (href === window.location.pathname + window.location.search) return;
        const isNavigation =
          next.project !== current.project ||
          next.view !== current.view ||
          (next.issue !== null && next.issue !== current.issue);
        if (isNavigation) window.history.pushState(null, "", href);
        else window.history.replaceState(null, "", href);
      };

      const guard = leaveGuardRef.current;
      const leavesIssue =
        current.issue !== null && next.issue !== current.issue;
      if (guard && leavesIssue && !force) guard(commit);
      else commit();
    },
    [projectKeys],
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      projects,
      labels,
      issues,
      userEmail,
      activeProjects: projects.filter((project) => !project.archivedAt),
      viewState,
      currentProject:
        projects.find((project) => project.key === viewState.project) ?? null,
      openedIssue:
        issues.find((issue) => issueIdentifier(issue) === viewState.issue) ??
        null,
      visibleIssues,
      selectedIssue:
        visibleIssues.find((issue) => issue.id === selectedId) ?? null,
      selectIssue,
      updateView,
      leaveGuardRef,
      searchInputRef,
      viewHeadingRef,
    }),
    [
      projects,
      labels,
      issues,
      userEmail,
      viewState,
      visibleIssues,
      selectedId,
      updateView,
    ],
  );

  return <WorkspaceContext value={value}>{children}</WorkspaceContext>;
}
