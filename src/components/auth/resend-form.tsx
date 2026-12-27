"use client";

import { unstable_rethrow } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  resendConfirmation,
  type AuthFailure,
  type ResendState,
} from "@/lib/auth/actions";
import { cn } from "@/lib/utils";

/**
 * Waits for an account action. If the request itself fails, for example when
 * offline, this returns a failure so the form stays on screen to retry.
 */
export async function settleAction<T>(
  result: Promise<T>,
  formData: FormData,
): Promise<T | AuthFailure> {
  try {
    return await result;
  } catch (error) {
    // Next.js delivers redirects as errors.
    unstable_rethrow(error);
    return {
      ok: false,
      code: "unavailable",
      message:
        "Slate could not be reached. Check your connection and try again.",
      email: String(formData.get("email") ?? ""),
    };
  }
}

export function FormMessage({
  tone,
  children,
}: {
  tone: "error" | "info";
  children: React.ReactNode;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-md border px-3 py-2",
        tone === "error" && "border-destructive text-destructive",
      )}
    >
      {children}
    </div>
  );
}

export function FormField({
  label,
  error,
  hint,
  ...props
}: React.ComponentProps<typeof Input> & {
  label: string;
  error?: string;
  hint?: string;
}) {
  const id = React.useId();
  const note = error ?? hint;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        className="max-md:h-11"
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        {...props}
      />
      {note && (
        <p
          id={`${id}-note`}
          className={cn(
            "text-xs",
            error ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {note}
        </p>
      )}
    </div>
  );
}

/** Stays focusable while pending, so keyboard users keep their place. */
export function SubmitButton({
  pending,
  ...props
}: React.ComponentProps<typeof Button> & { pending: boolean }) {
  return (
    <Button
      type="submit"
      aria-disabled={pending}
      className="aria-disabled:opacity-50 max-md:h-11"
      onClick={(event) => {
        if (pending) event.preventDefault();
      }}
      {...props}
    />
  );
}

export function ResendForm({ email = "" }: { email?: string }) {
  const [state, formAction, pending] = React.useActionState(
    (previous: ResendState, formData: FormData) =>
      settleAction(resendConfirmation(previous, formData), formData),
    null,
  );
  const emailRef = React.useRef<HTMLInputElement>(null);
  const emailError = state?.ok === false ? state.fieldErrors?.email : undefined;

  React.useEffect(() => {
    if (emailError) emailRef.current?.focus();
  }, [state, emailError]);

  return (
    <form
      action={formAction}
      noValidate
      aria-label="Resend confirmation email"
      className="flex flex-col gap-3"
    >
      {state && (
        <FormMessage tone={state.ok ? "info" : "error"}>
          {state.message}
        </FormMessage>
      )}
      <FormField
        ref={emailRef}
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={state?.email ?? email}
        error={emailError}
      />
      <SubmitButton pending={pending} variant="outline">
        {pending ? "Sending…" : "Send a new link"}
      </SubmitButton>
    </form>
  );
}
