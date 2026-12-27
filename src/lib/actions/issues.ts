"use server";

import { requireUser } from "@/lib/auth/session";
import {
  failure,
  runAction,
  unwrap,
  unwrapRow,
  type ActionResult,
} from "@/lib/data/result";
import {
  ISSUE_COLUMNS,
  ISSUE_WITH_LABELS_COLUMNS,
  toIssue,
  toIssueWithLabels,
  type IssueRow,
  type IssueWithLabelsRow,
} from "@/lib/data/snapshot";
import type { Issue } from "@/lib/domain/types";
import {
  createIssueSchema,
  recordIdSchema,
  updateIssueSchema,
  type CreateIssueInput,
  type RecordIdInput,
  type UpdateIssueInput,
} from "@/lib/domain/validation";

const READ_ONLY_MESSAGE =
  "This issue cannot be changed. It may have been deleted, or its project archived.";

export async function createIssue(
  input: CreateIssueInput,
): Promise<ActionResult<Issue>> {
  return runAction(createIssueSchema, input, async (issue) => {
    const { supabase } = await requireUser();
    const labelIds = [...new Set(issue.labelIds)];
    // The response cannot include the new label links: Postgres does not show
    // a statement the rows that a function it calls has inserted.
    const response = await supabase
      .rpc("create_issue", {
        p_project_id: issue.projectId,
        p_title: issue.title,
        p_description: issue.description,
        p_status: issue.status,
        p_priority: issue.priority,
        p_label_ids: labelIds,
      })
      .select(ISSUE_COLUMNS)
      .single<IssueRow>();
    const row = unwrap(response, {
      "42501": failure(
        "not_available",
        "Issues cannot be added to this project. It may have been archived.",
        { projectId: "Choose an active project" },
      ),
      "23503": failure(
        "not_available",
        "A selected label is no longer available. Remove it and try again.",
        { labelIds: "Choose labels from the list" },
      ),
    });
    return toIssue(row, labelIds);
  });
}

/** Changes only the fields that are present in the input. */
export async function updateIssue(
  input: UpdateIssueInput,
): Promise<ActionResult<Issue>> {
  return runAction(updateIssueSchema, input, async ({ id, ...changes }) => {
    const { supabase } = await requireUser();
    const response = await supabase
      .from("issues")
      .update(changes)
      .eq("id", id)
      .select(ISSUE_WITH_LABELS_COLUMNS)
      .overrideTypes<IssueWithLabelsRow[], { merge: false }>();
    return toIssueWithLabels(unwrapRow(response, READ_ONLY_MESSAGE));
  });
}

export async function deleteIssue(input: RecordIdInput): Promise<ActionResult> {
  return runAction(recordIdSchema, input, async ({ id }) => {
    const { supabase } = await requireUser();
    const response = await supabase
      .from("issues")
      .delete()
      .eq("id", id)
      .select("id");
    unwrapRow(response, READ_ONLY_MESSAGE);
    return null;
  });
}
