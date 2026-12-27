import {
  isAuthPKCECodeVerifierMissingError,
  type AuthError,
} from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { createClient, isAuthUnavailable } from "@/lib/supabase/server";

/** The link was opened in a different browser from the one that signed up. */
function isOtherBrowser(error: AuthError): boolean {
  return (
    isAuthPKCECodeVerifierMissingError(error) ||
    error.code === "bad_code_verifier"
  );
}

function getFailurePath(error: AuthError): string {
  return isAuthUnavailable(error)
    ? "/sign-in?error=unavailable"
    : "/sign-in?error=link_invalid";
}

/**
 * The link in the confirmation email. It carries `token_hash` and `type` with
 * Slate's email template, or `code` with Supabase's default one.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  const code = params.get("code");

  const supabase = await createClient();
  // The sign-in page shows the "not configured" notice.
  if (!supabase) redirect("/sign-in");

  if (tokenHash && (type === "signup" || type === "email")) {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (error) redirect(getFailurePath(error));
    redirect(data.session ? "/issues" : "/sign-in?notice=email_confirmed");
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) redirect("/issues");
    // Supabase issues a code only after confirming the address, so the user
    // can sign in even though this browser cannot use the code.
    if (isOtherBrowser(error)) redirect("/sign-in?notice=email_confirmed");
    redirect(getFailurePath(error));
  }

  redirect("/sign-in?error=link_invalid");
}

/** Without this, Next.js would run GET, and a link checker would use the link. */
export function HEAD() {
  return new Response(null);
}
