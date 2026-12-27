import "server-only";

import type { PostgrestError } from "@supabase/supabase-js";
import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";

import { SessionError, type SessionErrorCode } from "@/lib/auth/session";
import { getFieldErrors, type FieldErrors } from "@/lib/domain/validation";

// Client Components may import the types from this file, but not its values.

export type ActionErrorCode =
  | SessionErrorCode
  | "validation"
  /** The value is already used, or the workspace is not in the needed state. */
  | "conflict"
  /** The record is missing, read-only or another account's. Never says which. */
  | "not_available"
  | "unexpected";

export type ActionFailure = {
  ok: false;
  code: ActionErrorCode;
  /** Safe to show to the user. */
  message: string;
  fieldErrors?: FieldErrors;
};

export type ActionResult<T = null> = { ok: true; data: T } | ActionFailure;

const VALIDATION_MESSAGE = "Check the highlighted fields and try again.";
const UNEXPECTED_MESSAGE = "Something went wrong. Try again.";
/** A lost response does not prove that the write failed, so do not claim it. */
const UNAVAILABLE_MESSAGE =
  "Slate could not reach the database, so your change may not have been saved. Check your connection and try again.";

export function failure(
  code: ActionErrorCode,
  message: string,
  fieldErrors?: FieldErrors,
): ActionFailure {
  return { ok: false, code, message, ...(fieldErrors && { fieldErrors }) };
}

/** Failures an action explains itself, by Postgres error code. */
export type KnownErrors = Partial<Record<string, ActionFailure>>;

/** Thrown inside `runAction` to end the action with a failure. */
class ActionError extends Error {
  constructor(readonly failure: ActionFailure) {
    super(failure.message);
    this.name = "ActionError";
  }
}

type DatabaseResponse<T> = {
  data: T;
  error: PostgrestError | null;
  status: number;
};

/** The database rejected the session, for example because it just expired. */
export function isSessionRejected(status: number): boolean {
  return status === 401;
}

function fromDatabaseError(
  error: PostgrestError,
  status: number,
  known: KnownErrors,
): ActionFailure {
  if (isSessionRejected(status)) {
    const { code, message } = new SessionError("unauthenticated");
    return failure(code, message);
  }
  const explained = known[error.code];
  if (explained) return explained;
  // The client reports status 0 when the request never got an answer.
  if (status === 0 || status === 429 || status >= 500) {
    return failure("unavailable", UNAVAILABLE_MESSAGE);
  }
  // Only the code: the message and details can contain the user's text.
  console.error(`Slate: database request failed (${error.code || status})`);
  return failure("unexpected", UNEXPECTED_MESSAGE);
}

/** The response's data, or the end of the action with a mapped failure. */
export function unwrap<T>(
  response: DatabaseResponse<T>,
  known: KnownErrors = {},
): NonNullable<T> {
  const { data, error, status } = response;
  if (error) throw new ActionError(fromDatabaseError(error, status, known));
  if (data === null || data === undefined) {
    throw new ActionError(failure("unexpected", UNEXPECTED_MESSAGE));
  }
  return data;
}

/**
 * The one row an update or delete touched. Row-level security makes a refused
 * write affect no rows without an error, so none is a failure.
 */
export function unwrapRow<T>(
  response: DatabaseResponse<T[] | null>,
  notAvailableMessage: string,
): T {
  const [row] = unwrap(response);
  if (row === undefined) {
    throw new ActionError(failure("not_available", notAvailableMessage));
  }
  return row;
}

/**
 * Runs the body of a Server Action: validates its untrusted input, turns every
 * error into a failure result, and refreshes the page's data on success.
 */
export async function runAction<Schema extends z.ZodType, T>(
  schema: Schema,
  input: unknown,
  write: (input: z.output<Schema>) => Promise<T>,
): Promise<ActionResult<T>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors = getFieldErrors(parsed.error);
    return Object.keys(fieldErrors).length > 0
      ? failure("validation", VALIDATION_MESSAGE, fieldErrors)
      : failure("validation", parsed.error.issues[0].message);
  }

  let data: T;
  try {
    data = await write(parsed.data);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ActionError) return error.failure;
    if (error instanceof SessionError) {
      return failure(error.code, error.message);
    }
    console.error(
      `Slate: action failed (${error instanceof Error ? error.name : "unknown"})`,
    );
    return failure("unexpected", UNEXPECTED_MESSAGE);
  }
  refresh();
  return { ok: true, data };
}
