import "server-only";

import type { CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getSupabaseEnv } from "./env";
import {
  createSupabaseClient,
  readSession,
  type SessionState,
} from "./server";

const NO_STORE = "private, no-cache, no-store, must-revalidate, max-age=0";

function isUnder(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

function redirectTo(request: NextRequest, pathname: string, search = "") {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = search;
  return NextResponse.redirect(url);
}

/**
 * Refreshes the session and sends signed-out visitors to sign-in. This is a
 * convenience, not the security boundary: loaders and actions check the user
 * themselves, and row-level security has the final word.
 */
export async function updateSession(
  request: NextRequest,
): Promise<NextResponse> {
  const { pathname, search, searchParams } = request.nextUrl;

  // Supabase falls back to the site's root address when the confirmation
  // address is missing from its list of allowed redirects.
  if (
    pathname === "/" &&
    (searchParams.has("code") || searchParams.has("error_code"))
  ) {
    return redirectTo(request, "/auth/confirm", search);
  }

  const cookiesToSet: {
    name: string;
    value: string;
    options: CookieOptions;
  }[] = [];
  const headersToSet: Record<string, string> = {};
  let session: SessionState = { status: "signed_out" };

  const env = getSupabaseEnv();
  if (env) {
    const supabase = createSupabaseClient(env, {
      getAll: () => request.cookies.getAll(),
      setAll(cookies, headers) {
        for (const cookie of cookies) {
          // Update the request too, so the page sees the refreshed session.
          request.cookies.set(cookie.name, cookie.value);
          cookiesToSet.push(cookie);
        }
        Object.assign(headersToSet, headers);
      },
    });
    session = await readSession(supabase);
  }

  // Redirecting a Server Action would discard what the user typed. The action
  // reports the missing session itself.
  const isServerAction =
    request.method === "POST" && request.headers.has("next-action");
  const mustSignIn =
    isUnder(pathname, "/issues") &&
    session.status === "signed_out" &&
    !isServerAction;

  const response = mustSignIn
    ? redirectTo(request, "/sign-in")
    : NextResponse.next({ request });

  // Clearing a response cookie makes Next.js re-render a Server Action's
  // page, which redirects to sign-in and loses the open form's draft. The
  // request cookies above are still cleared so the action rejects the save.
  // A later page navigation clears the browser cookie in the usual way.
  if (!(isServerAction && session.status === "signed_out")) {
    for (const { name, value, options } of cookiesToSet) {
      response.cookies.set(name, value, options);
    }
  }
  for (const [name, value] of Object.entries(headersToSet)) {
    response.headers.set(name, value);
  }
  if (isUnder(pathname, "/issues") || isUnder(pathname, "/auth")) {
    response.headers.set("Cache-Control", NO_STORE);
  }
  return response;
}
