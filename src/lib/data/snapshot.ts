import "server-only";

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import { requireUser, SessionError } from "@/lib/auth/session";
import { isSessionRejected } from "@/lib/data/result";
import type {
  Issue,
  Label,
  LabelColor,
  Priority,
  Project,
  Status,
  WorkspaceSnapshot,
} from "@/lib/domain/types";
import { compareNewestFirst } from "@/lib/domain/view-state";

/** Supabase returns at most this many rows per request by default. */
const PAGE_SIZE = 1000;

export const PROJECT_COLUMNS =
  "id, key, name, archived_at, created_at, updated_at";
export const LABEL_COLUMNS = "id, name, color";
/** Without labels, for responses that cannot include them. */
export const ISSUE_COLUMNS =
  "id, project_id, number, title, description, status, priority, created_at, updated_at, projects(key)";
export const ISSUE_WITH_LABELS_COLUMNS = `${ISSUE_COLUMNS}, issue_labels(label_id)`;

export type ProjectRow = {
  id: string;
  key: string;
  name: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export type LabelRow = { id: string; name: string; color: LabelColor };

export type IssueRow = {
  id: string;
  project_id: string;
  number: number;
  title: string;
  description: string;
  status: Status;
  priority: Priority;
  created_at: string;
  updated_at: string;
  projects: { key: string };
};

export type IssueWithLabelsRow = IssueRow & {
  issue_labels: { label_id: string }[];
};

export function toProject(row: ProjectRow): Project {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toLabel(row: LabelRow): Label {
  return { id: row.id, name: row.name, color: row.color };
}

export function toIssue(row: IssueRow, labelIds: string[]): Issue {
  return {
    id: row.id,
    projectId: row.project_id,
    projectKey: row.projects.key,
    number: row.number,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    labelIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toIssueWithLabels(row: IssueWithLabelsRow): Issue {
  return toIssue(
    row,
    row.issue_labels.map((link) => link.label_id),
  );
}

function toLoadError(error: PostgrestError | null, status: number): Error {
  if (isSessionRejected(status)) return new SessionError("unauthenticated");
  // Only the code: the message and details can contain the user's text.
  return new Error(
    `Slate could not load the workspace (${error?.code || status})`,
  );
}

/**
 * Every row of a table the user can see. Each page starts after the last ID
 * instead of at an offset, so a row deleted meanwhile cannot hide another one.
 * The count covers the rows still to come, which keeps this correct even if the
 * project's row limit is below PAGE_SIZE.
 */
async function loadAll<Row extends { id: string }>(
  supabase: SupabaseClient,
  table: "projects" | "labels" | "issues",
  columns: string,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    let query = supabase.from(table).select(columns, { count: "exact" });
    const last = rows.at(-1);
    if (last) query = query.gt("id", last.id);
    const { data, count, error, status } = await query
      .order("id")
      .limit(PAGE_SIZE)
      .overrideTypes<Row[], { merge: false }>();
    if (error || count === null) throw toLoadError(error, status);

    rows.push(...data);
    if (data.length === 0 || data.length >= count) return rows;
  }
}

function byName(a: { name: string; id: string }, b: typeof a): number {
  return a.name.localeCompare(b.name, "en") || (a.id < b.id ? -1 : 1);
}

/**
 * The signed-in user's whole workspace: projects and labels by name, issues
 * newest first. Throws rather than return part of it.
 */
export async function loadSnapshot(): Promise<WorkspaceSnapshot> {
  const { supabase } = await requireUser();
  const [projectRows, labelRows, issueRows] = await Promise.all([
    loadAll<ProjectRow>(supabase, "projects", PROJECT_COLUMNS),
    loadAll<LabelRow>(supabase, "labels", LABEL_COLUMNS),
    loadAll<IssueWithLabelsRow>(supabase, "issues", ISSUE_WITH_LABELS_COLUMNS),
  ]);

  // The requests are separate, so an issue can arrive without a project or
  // label created in between. Leave those for the next load.
  const projectIds = new Set(projectRows.map((row) => row.id));
  const labelIds = new Set(labelRows.map((row) => row.id));
  return {
    projects: projectRows.map(toProject).sort(byName),
    labels: labelRows.map(toLabel).sort(byName),
    issues: issueRows
      .filter((row) => projectIds.has(row.project_id))
      .map(toIssueWithLabels)
      .map((issue) => ({
        ...issue,
        labelIds: issue.labelIds.filter((id) => labelIds.has(id)),
      }))
      .sort(compareNewestFirst),
  };
}
