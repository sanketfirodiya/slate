import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  createClient,
  readSession,
  type SessionUser,
} from "@/lib/supabase/server";

export type { SessionUser };

export type SessionErrorCode =
  | "unauthenticated"
  | "not_configured"
  | "unavailable";

const SESSION_ERROR_MESSAGES: Record<SessionErrorCode, string> = {
  unauthenticated: "Your session has ended. Sign in again to continue.",
  not_configured: "Slate is not configured.",
  unavailable: "Slate could not check your session. Try again in a moment.",
};

/** Its message is safe to show to the user. */
export class SessionError extends Error {
  readonly code: SessionErrorCode;

  constructor(code: SessionErrorCode) {
    super(SESSION_ERROR_MESSAGES[code]);
    this.name = "SessionError";
    this.code = code;
  }
}

/**
 * The signed-in user and a client acting as them. Every loader and action must
 * call this. Throws a SessionError, which actions turn into a failure result
 * and pages turn into a redirect to sign-in or an error with a retry.
 */
export async function requireUser(): Promise<{
  supabase: SupabaseClient;
  user: SessionUser;
}> {
  const supabase = await createClient();
  if (!supabase) throw new SessionError("not_configured");

  const session = await readSession(supabase);
  if (session.status === "unavailable") throw new SessionError("unavailable");
  if (session.status === "signed_out") throw new SessionError("unauthenticated");
  return { supabase, user: session.user };
}
