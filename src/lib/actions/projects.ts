"use server";

import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import {
  failure,
  runAction,
  unwrap,
  unwrapRow,
  type ActionResult,
} from "@/lib/data/result";
import {
  PROJECT_COLUMNS,
  toProject,
  type ProjectRow,
} from "@/lib/data/snapshot";
import type { Project } from "@/lib/domain/types";
import {
  createProjectSchema,
  recordIdSchema,
  renameProjectSchema,
  type CreateProjectInput,
  type RecordIdInput,
  type RenameProjectInput,
} from "@/lib/domain/validation";

const READ_ONLY_MESSAGE =
  "This project cannot be changed. It may already be archived.";

export async function createProject(
  input: CreateProjectInput,
): Promise<ActionResult<Project>> {
  return runAction(createProjectSchema, input, async ({ key, name }) => {
    const { supabase } = await requireUser();
    const response = await supabase
      .from("projects")
      .insert({ key, name })
      .select(PROJECT_COLUMNS)
      .single<ProjectRow>();
    const row = unwrap(response, {
      "23505": failure("conflict", "Choose a different key and try again.", {
        key: `${key} is already used by another project`,
      }),
    });
    return toProject(row);
  });
}

export async function renameProject(
  input: RenameProjectInput,
): Promise<ActionResult<Project>> {
  return runAction(renameProjectSchema, input, async ({ id, name }) => {
    const { supabase } = await requireUser();
    const response = await supabase
      .from("projects")
      .update({ name })
      .eq("id", id)
      .is("archived_at", null)
      .select(PROJECT_COLUMNS)
      .overrideTypes<ProjectRow[], { merge: false }>();
    return toProject(unwrapRow(response, READ_ONLY_MESSAGE));
  });
}

/** Permanent: the app has no way to restore a project. */
export async function archiveProject(
  input: RecordIdInput,
): Promise<ActionResult<Project>> {
  return runAction(recordIdSchema, input, async ({ id }) => {
    const { supabase } = await requireUser();
    const response = await supabase
      .from("projects")
      // The database replaces this with its own clock.
      .update({ archived_at: new Date().toISOString() })
      .eq("id", id)
      .is("archived_at", null)
      .select(PROJECT_COLUMNS)
      .overrideTypes<ProjectRow[], { merge: false }>();
    return toProject(unwrapRow(response, READ_ONLY_MESSAGE));
  });
}

/** Adds a sample project with labels and issues to an empty workspace. */
export async function addSampleData(): Promise<ActionResult<Project>> {
  return runAction(z.undefined(), undefined, async () => {
    const { supabase } = await requireUser();
    const notEmpty = failure(
      "conflict",
      "Sample data can only be added before you create a project.",
    );
    const response = await supabase
      .rpc("add_sample_data")
      .select(PROJECT_COLUMNS)
      .single<ProjectRow>();
    // The second code is two requests at once, both adding the same project.
    const row = unwrap(response, { P0001: notEmpty, "23505": notEmpty });
    return toProject(row);
  });
}
