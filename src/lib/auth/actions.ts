"use server";

import type { AuthError, SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getFieldErrors, type FieldErrors } from "@/lib/domain/validation";
import { getSiteOrigin } from "@/lib/supabase/env";
import { createClient, isAuthUnavailable } from "@/lib/supabase/server";

export type AuthErrorCode =
  | "validation"
  | "invalid_credentials"
  | "email_not_confirmed"
  | "weak_password"
  | "email_not_allowed"
  | "signup_disabled"
  | "rate_limited"
  | "not_configured"
  | "unavailable"
  | "unexpected";

export type AuthFailure = {
  ok: false;
  code: AuthErrorCode;
  message: string;
  fieldErrors?: FieldErrors;
  /** What the user entered, to refill the form. Never the password. */
  email: string;
};

/** Sign-in and sign-up redirect on success, so they return only failures. */
export type AuthFormState = AuthFailure | null;

export type ResendState =
  | AuthFailure
  | { ok: true; message: string; email: string }
  | null;

export type SignOutResult = { ok: true } | { ok: false; message: string };

const MIN_PASSWORD_LENGTH = 8;
/** Supabase hashes with bcrypt, which uses only the first 72 bytes. */
const MAX_PASSWORD_BYTES = 72;

const emailField = z
  .string()
  .trim()
  .min(1, { error: "Email is required", abort: true })
  .pipe(z.email({ error: "Enter a valid email address" }));

const signInSchema = z.object({
  email: emailField,
  password: z.string().min(1, { error: "Password is required" }),
});

const signUpSchema = z.object({
  email: emailField,
  password: z
    .string()
    .min(1, { error: "Password is required", abort: true })
    .min(MIN_PASSWORD_LENGTH, {
      error: `Use at least ${MIN_PASSWORD_LENGTH} characters`,
    })
    .refine(
      (value) => new TextEncoder().encode(value).length <= MAX_PASSWORD_BYTES,
      { error: "Use a shorter password" },
    ),
});

const resendSchema = z.object({ email: emailField });

const MESSAGES: Record<AuthErrorCode, string> = {
  validation: "Check the highlighted fields and try again.",
  invalid_credentials:
    "That email and password do not match an account. Check both and try again, or create an account.",
  email_not_confirmed:
    "Confirm your email before signing in. Use the link we sent you, or request a new one.",
  weak_password: "Choose a stronger password and try again.",
  email_not_allowed:
    "Slate cannot send email to this address. Check it, use another address, or ask the site owner to allow it.",
  signup_disabled:
    "New accounts are turned off. Sign in with an existing account, or contact the site owner.",
  rate_limited: "Too many attempts. Wait a few minutes, then try again.",
  not_configured:
    "Slate is not configured, so accounts are unavailable. Contact the site owner.",
  unavailable:
    "Slate could not reach the account service. Check your connection and try again.",
  unexpected: "Something went wrong. Try again.",
};

function failure(
  code: AuthErrorCode,
  email: string,
  fieldErrors?: FieldErrors,
): AuthFailure {
  return {
    ok: false,
    code,
    message: MESSAGES[code],
    email,
    ...(fieldErrors && { fieldErrors }),
  };
}

function toErrorCode(error: AuthError): AuthErrorCode {
  switch (error.code) {
    case "invalid_credentials":
    case "user_banned":
      return "invalid_credentials";
    case "email_not_confirmed":
      return "email_not_confirmed";
    case "weak_password":
      return "weak_password";
    case "email_address_not_authorized":
    case "email_address_invalid":
      return "email_not_allowed";
    case "signup_disabled":
    case "email_provider_disabled":
      return "signup_disabled";
  }
  if (error.status === 429) return "rate_limited";
  return isAuthUnavailable(error) ? "unavailable" : "unexpected";
}

function fromAuthError(error: AuthError, email: string): AuthFailure {
  const code = toErrorCode(error);
  if (code === "weak_password") {
    return failure(code, email, { password: "Choose a stronger password" });
  }
  if (code === "email_not_allowed") {
    return failure(code, email, { email: "This address cannot be used" });
  }
  return failure(code, email);
}

function readText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** Validates the form and creates a client, or explains why it cannot. */
async function prepare<T>(
  schema: z.ZodType<T>,
  formData: FormData,
): Promise<
  | { failed: AuthFailure }
  | { failed: null; input: T; supabase: SupabaseClient }
> {
  const email = readText(formData, "email");
  const parsed = schema.safeParse({
    email,
    password: readText(formData, "password"),
  });
  if (!parsed.success) {
    return {
      failed: failure("validation", email, getFieldErrors(parsed.error)),
    };
  }
  const supabase = await createClient();
  if (!supabase) return { failed: failure("not_configured", email) };
  return { failed: null, input: parsed.data, supabase };
}

/**
 * Where the confirmation link returns to. Supabase accepts only addresses on
 * its list of allowed redirects, so a forged Origin header gains nothing.
 */
async function getConfirmUrl(): Promise<string | undefined> {
  const origin = getSiteOrigin() ?? (await headers()).get("origin");
  return origin && URL.canParse(origin)
    ? new URL("/auth/confirm", origin).href
    : undefined;
}

export async function signIn(
  _state: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const prepared = await prepare(signInSchema, formData);
  if (prepared.failed) return prepared.failed;
  const { input, supabase } = prepared;

  const { error } = await supabase.auth.signInWithPassword(input);
  if (error) return fromAuthError(error, input.email);
  redirect("/issues");
}

export async function signUp(
  _state: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const prepared = await prepare(signUpSchema, formData);
  if (prepared.failed) return prepared.failed;
  const { input, supabase } = prepared;

  const { data, error } = await supabase.auth.signUp({
    ...input,
    options: { emailRedirectTo: await getConfirmUrl() },
  });
  // Answer as for a new address, so sign-up does not reveal who has an account.
  const isRegistered =
    error?.code === "user_already_exists" || error?.code === "email_exists";
  if (error && !isRegistered) return fromAuthError(error, input.email);

  // There is a session only when the project does not require confirmation.
  redirect(data.session ? "/issues" : "/check-email");
}

export async function resendConfirmation(
  _state: ResendState,
  formData: FormData,
): Promise<ResendState> {
  const prepared = await prepare(resendSchema, formData);
  if (prepared.failed) return prepared.failed;
  const { input, supabase } = prepared;

  const { error } = await supabase.auth.resend({
    type: "signup",
    email: input.email,
    options: { emailRedirectTo: await getConfirmUrl() },
  });
  if (error) return fromAuthError(error, input.email);
  return {
    ok: true,
    message:
      "If that address is waiting for confirmation, a new link is on its way.",
    email: input.email,
  };
}

/**
 * Signs out this browser only. The caller must follow success with a full page
 * load of /sign-in, which clears workspace data from memory.
 */
export async function signOut(): Promise<SignOutResult> {
  const supabase = await createClient();
  if (!supabase) return { ok: true };
  try {
    // A local sign-out clears the cookies before it calls Supabase, so a
    // returned error means only that the old token could not be revoked.
    await supabase.auth.signOut({ scope: "local" });
    return { ok: true };
  } catch {
    return { ok: false, message: "Slate could not sign you out. Try again." };
  }
}
