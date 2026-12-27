import "server-only";

import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import {
  isAuthRetryableFetchError,
  type AuthError,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { cookies } from "next/headers";

import { getSupabaseEnv, type SupabaseEnv } from "./env";

export function createSupabaseClient(
  env: SupabaseEnv,
  cookieMethods: CookieMethodsServer,
): SupabaseClient {
  return createServerClient(env.url, env.key, {
    cookies: cookieMethods,
    // The browser never talks to Supabase, so scripts need no access.
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
  });
}

/**
 * A client for the current request, or null when Slate is not configured.
 * Create one per request and never share it.
 */
export async function createClient(): Promise<SupabaseClient | null> {
  // Read cookies first, so a build without configuration stops prerendering
  // here instead of taking the "not configured" path.
  const cookieStore = await cookies();
  const env = getSupabaseEnv();
  if (!env) return null;

  return createSupabaseClient(env, {
    getAll: () => cookieStore.getAll(),
    setAll(cookiesToSet) {
      try {
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, options);
        }
      } catch {
        // Server Components cannot set cookies. The proxy has already
        // refreshed the session for this request.
      }
    },
  });
}

/** Supabase could not answer, which says nothing about the user's session. */
export function isAuthUnavailable(error: AuthError): boolean {
  return (
    isAuthRetryableFetchError(error) ||
    error.status === 429 ||
    (error.status !== undefined && error.status >= 500)
  );
}

export type SessionUser = { id: string; email: string };

export type SessionState =
  | { status: "signed_in"; user: SessionUser }
  | { status: "signed_out" }
  | { status: "unavailable" };

/** Verifies the session, refreshing it first if it has expired. */
export async function readSession(
  supabase: SupabaseClient,
): Promise<SessionState> {
  const { data, error } = await supabase.auth.getClaims();
  if (error && isAuthUnavailable(error)) return { status: "unavailable" };
  if (error || !data) return { status: "signed_out" };
  const { sub, email } = data.claims;
  return { status: "signed_in", user: { id: sub, email: email ?? "" } };
}
