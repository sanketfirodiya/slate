import {
  issueIdentifier,
  PRIORITIES,
  STATUSES,
  type Issue,
  type Priority,
  type Status,
} from "./types";

export const VIEWS = ["list", "board"] as const;
export type View = (typeof VIEWS)[number];

/** What `/issues` shows. The URL is its only store. */
export interface ViewState {
  /** Project key, or null for all issues. */
  project: string | null;
  view: View;
  /** Search text as typed; matching ignores surrounding spaces. */
  q: string;
  /** Empty means any status. */
  statuses: Status[];
  /** Empty means any priority. */
  priorities: Priority[];
  /** Identifier of the issue open in the detail sheet. */
  issue: string | null;
}

export const DEFAULT_VIEW_STATE: Readonly<ViewState> = {
  project: null,
  view: "list",
  q: "",
  statuses: [],
  priorities: [],
  issue: null,
};

const IDENTIFIER_PATTERN = /^[A-Z][A-Z0-9]{1,4}-[1-9][0-9]*$/;

/** Known values only, without duplicates, in their defined order. */
function parseSet<T extends string>(
  value: string | null,
  allowed: readonly T[],
): T[] {
  const requested = new Set(value?.split(","));
  return allowed.filter((item) => requested.has(item));
}

/**
 * Reads view state from the URL, ignoring unknown values. An identifier that
 * is well formed but matches no issue is kept, so the detail sheet can say
 * that the issue was not found.
 */
export function parseViewState(
  params: Pick<URLSearchParams, "get">,
  projectKeys: readonly string[],
): ViewState {
  const project = params.get("project")?.toUpperCase();
  const issue = params.get("issue")?.toUpperCase();
  const q = params.get("q") ?? "";

  return {
    project: project && projectKeys.includes(project) ? project : null,
    view: params.get("view") === "board" ? "board" : "list",
    q: q.trim() ? q : "",
    statuses: parseSet(params.get("status"), STATUSES),
    priorities: parseSet(params.get("priority"), PRIORITIES),
    issue: issue && IDENTIFIER_PATTERN.test(issue) ? issue : null,
  };
}

/** The `/issues` URL for a view state, leaving out default values. */
export function viewStateHref(state: ViewState): string {
  const params = new URLSearchParams();
  if (state.project) params.set("project", state.project);
  if (state.view !== "list") params.set("view", state.view);
  if (state.q.trim()) params.set("q", state.q);
  if (state.statuses.length) params.set("status", state.statuses.join(","));
  if (state.priorities.length) {
    params.set("priority", state.priorities.join(","));
  }
  if (state.issue) params.set("issue", state.issue);

  // Commas are legal in a query string and easier to read unescaped.
  const query = params.toString().replaceAll("%2C", ",");
  return query ? `/issues?${query}` : "/issues";
}

function toggle<T>(selected: T[], value: T, all: readonly T[]): T[] {
  return all.filter((item) =>
    item === value ? !selected.includes(item) : selected.includes(item),
  );
}

export function toggleStatus(state: ViewState, status: Status): ViewState {
  return { ...state, statuses: toggle(state.statuses, status, STATUSES) };
}

export function togglePriority(
  state: ViewState,
  priority: Priority,
): ViewState {
  return {
    ...state,
    priorities: toggle(state.priorities, priority, PRIORITIES),
  };
}

/** Whether search, status or priority narrows the current project. */
export function hasActiveFilters(state: ViewState): boolean {
  return (
    state.q.trim() !== "" ||
    state.statuses.length > 0 ||
    state.priorities.length > 0
  );
}

/** Clears search, status and priority. Project and view are navigation. */
export function clearFilters(state: ViewState): ViewState {
  return { ...state, q: "", statuses: [], priorities: [] };
}

/** Whether the identifier or title contains the text, ignoring case. */
export function matchesSearch(issue: Issue, q: string): boolean {
  const text = q.trim().toLowerCase();
  return (
    issueIdentifier(issue).toLowerCase().includes(text) ||
    issue.title.toLowerCase().includes(text)
  );
}

/** Newest first. Issues created together fall back to number, then ID. */
export function compareNewestFirst(a: Issue, b: Issue): number {
  return (
    Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
    b.number - a.number ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/** The issues both views show, newest first. */
export function getVisibleIssues(
  issues: readonly Issue[],
  state: ViewState,
): Issue[] {
  return issues
    .filter(
      (issue) =>
        (state.project === null || issue.projectKey === state.project) &&
        (state.statuses.length === 0 ||
          state.statuses.includes(issue.status)) &&
        (state.priorities.length === 0 ||
          state.priorities.includes(issue.priority)) &&
        matchesSearch(issue, state.q),
    )
    .sort(compareNewestFirst);
}

/** Board columns. Every status is present, and issue order is kept. */
export function groupByStatus(
  issues: readonly Issue[],
): Record<Status, Issue[]> {
  const groups: Record<Status, Issue[]> = {
    backlog: [],
    todo: [],
    in_progress: [],
    done: [],
  };
  for (const issue of issues) groups[issue.status].push(issue);
  return groups;
}
