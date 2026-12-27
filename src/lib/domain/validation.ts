import { z } from "zod";

import {
  DEFAULT_LABEL_COLOR,
  DEFAULT_PRIORITY,
  DEFAULT_STATUS,
  LABEL_COLORS,
  PRIORITIES,
  STATUSES,
} from "./types";

/** Maximum lengths in characters. They must match the migration. */
export const LIMITS = {
  projectName: 80,
  issueTitle: 200,
  issueDescription: 10_000,
  labelName: 40,
} as const;

export const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,4}$/;

/** Counts code points, as Postgres does, so an emoji is one character. */
function characterCount(value: string): number {
  return Array.from(value).length;
}

/** Postgres text cannot hold NUL or unpaired surrogates. */
function isStorable(value: string): boolean {
  return !value.includes("\0") && !/\p{Surrogate}/u.test(value);
}

function limited(schema: z.ZodString, name: string, max: number) {
  return schema
    .refine((value) => characterCount(value) <= max, {
      error: `${name} must be ${max.toLocaleString("en-US")} characters or fewer`,
    })
    .refine(isStorable, {
      error: `${name} contains a character that cannot be saved`,
    });
}

/** Trimmed, because the database rejects blank text but does not trim. */
function requiredText(name: string, max: number) {
  const error = `${name} is required`;
  return limited(z.string({ error }).trim().min(1, { error }), name, max);
}

const id = z.guid({ error: "Invalid ID" });
const title = requiredText("Title", LIMITS.issueTitle);
const description = limited(
  z.string(),
  "Description",
  LIMITS.issueDescription,
);
const status = z.enum(STATUSES, { error: "Choose a valid status" });
const priority = z.enum(PRIORITIES, { error: "Choose a valid priority" });
const projectName = requiredText("Name", LIMITS.projectName);

export const createProjectSchema = z.object({
  key: z
    .string({ error: "Key is required" })
    .trim()
    .min(1, { error: "Key is required", abort: true })
    .regex(PROJECT_KEY_PATTERN, {
      error:
        "Use 2-5 uppercase letters or digits, starting with a letter, such as KEY",
    }),
  name: projectName,
});

export const renameProjectSchema = z.object({ id, name: projectName });

/** For actions that need only a record's ID, such as archive and delete. */
export const recordIdSchema = z.object({ id });

export const createIssueSchema = z.object({
  projectId: z.guid({ error: "Choose a project" }),
  title,
  description: description.default(""),
  status: status.default(DEFAULT_STATUS),
  priority: priority.default(DEFAULT_PRIORITY),
  labelIds: z.array(id).default([]),
});

/** Omitted fields stay unchanged, so none of them may have a default. */
export const updateIssueSchema = z
  .object({
    id,
    title: title.optional(),
    description: description.optional(),
    status: status.optional(),
    priority: priority.optional(),
  })
  .refine(
    (input) =>
      [input.title, input.description, input.status, input.priority].some(
        (value) => value !== undefined,
      ),
    { error: "Nothing to update" },
  );

export const createLabelSchema = z.object({
  name: requiredText("Label name", LIMITS.labelName),
  color: z
    .enum(LABEL_COLORS, { error: "Choose a valid color" })
    .default(DEFAULT_LABEL_COLOR),
});

/** Identifies one label on one issue, to add or remove it. */
export const issueLabelSchema = z.object({ issueId: id, labelId: id });

export type CreateProjectInput = z.input<typeof createProjectSchema>;
export type RenameProjectInput = z.input<typeof renameProjectSchema>;
export type RecordIdInput = z.input<typeof recordIdSchema>;
export type CreateIssueInput = z.input<typeof createIssueSchema>;
export type UpdateIssueInput = z.input<typeof updateIssueSchema>;
export type CreateLabelInput = z.input<typeof createLabelSchema>;
export type IssueLabelInput = z.input<typeof issueLabelSchema>;

export type FieldErrors = Record<string, string>;

/** The first message for each top-level field, for display beside it. */
export function getFieldErrors(error: z.ZodError): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (field !== undefined) errors[String(field)] ??= issue.message;
  }
  return errors;
}
