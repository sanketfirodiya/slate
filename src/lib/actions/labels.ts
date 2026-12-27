"use server";

import { requireUser } from "@/lib/auth/session";
import {
  failure,
  runAction,
  unwrap,
  unwrapRow,
  type ActionResult,
} from "@/lib/data/result";
import { LABEL_COLUMNS, toLabel, type LabelRow } from "@/lib/data/snapshot";
import type { Label } from "@/lib/domain/types";
import {
  createLabelSchema,
  issueLabelSchema,
  type CreateLabelInput,
  type IssueLabelInput,
} from "@/lib/domain/validation";

const READ_ONLY_MESSAGE =
  "This issue's labels cannot be changed. The issue may have been deleted, or its project archived.";

export async function createLabel(
  input: CreateLabelInput,
): Promise<ActionResult<Label>> {
  return runAction(createLabelSchema, input, async ({ name, color }) => {
    const { supabase } = await requireUser();
    const response = await supabase
      .from("labels")
      .insert({ name, color })
      .select(LABEL_COLUMNS)
      .single<LabelRow>();
    const row = unwrap(response, {
      "23505": failure("conflict", "Choose a different name and try again.", {
        name: "A label with this name already exists",
      }),
    });
    return toLabel(row);
  });
}

export async function addIssueLabel(
  input: IssueLabelInput,
): Promise<ActionResult> {
  return runAction(issueLabelSchema, input, async ({ issueId, labelId }) => {
    const { supabase } = await requireUser();
    const response = await supabase
      .from("issue_labels")
      .insert({ issue_id: issueId, label_id: labelId })
      .select("label_id");
    // Already on the issue, which is what the user asked for.
    if (response.error?.code === "23505") return null;
    unwrap(response, {
      "42501": failure("not_available", READ_ONLY_MESSAGE),
      "23503": failure(
        "not_available",
        "This label is no longer available. Choose another one.",
      ),
    });
    return null;
  });
}

export async function removeIssueLabel(
  input: IssueLabelInput,
): Promise<ActionResult> {
  return runAction(issueLabelSchema, input, async ({ issueId, labelId }) => {
    const { supabase } = await requireUser();
    const response = await supabase
      .from("issue_labels")
      .delete()
      .eq("issue_id", issueId)
      .eq("label_id", labelId)
      .select("label_id");
    unwrapRow(
      response,
      "This label could not be removed. It may already be gone, or the project archived.",
    );
    return null;
  });
}
