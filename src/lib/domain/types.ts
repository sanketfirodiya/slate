// Values stored in the database. They must match the checks in
// supabase/migrations; tests/unit/validation.test.ts compares them.

/** In workflow order, which is also the board's column order. */
export const STATUSES = ["backlog", "todo", "in_progress", "done"] as const;
export type Status = (typeof STATUSES)[number];

/** In order of increasing urgency. */
export const PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

/** Names of contrast-checked text tokens in globals.css. */
export const LABEL_COLORS = [
  "muted-foreground",
  "link",
  "destructive",
  "in-progress",
  "urgent",
] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

export const DEFAULT_STATUS: Status = "backlog";
export const DEFAULT_PRIORITY: Priority = "none";
export const DEFAULT_LABEL_COLOR: LabelColor = "muted-foreground";

export const STATUS_NAMES: Record<Status, string> = {
  backlog: "Backlog",
  todo: "Todo",
  in_progress: "In Progress",
  done: "Done",
};

export const PRIORITY_NAMES: Record<Priority, string> = {
  none: "None",
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

// Timestamps are ISO 8601 strings, as the database API returns them.

export interface Project {
  id: string;
  key: string;
  name: string;
  /** Null while the project is active. Archived projects are read-only. */
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Label {
  id: string;
  name: string;
  color: LabelColor;
}

export interface Issue {
  id: string;
  projectId: string;
  /** Copied from the project; safe because keys never change. */
  projectKey: string;
  number: number;
  title: string;
  description: string;
  status: Status;
  priority: Priority;
  labelIds: string[];
  createdAt: string;
  updatedAt: string;
}

/** Everything in one account's workspace. */
export interface WorkspaceSnapshot {
  projects: Project[];
  labels: Label[];
  issues: Issue[];
}

/** The permanent identifier, such as `KEY-12`. */
export function issueIdentifier(
  issue: Pick<Issue, "projectKey" | "number">,
): string {
  return `${issue.projectKey}-${issue.number}`;
}
