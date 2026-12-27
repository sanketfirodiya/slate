"use client";

import * as React from "react";

import { signIn, signUp, type AuthFormState } from "@/lib/auth/actions";

import {
  FormField,
  FormMessage,
  ResendForm,
  settleAction,
  SubmitButton,
} from "./resend-form";

const MODES = {
  "sign-in": {
    action: signIn,
    label: "Sign in",
    submit: "Sign in",
    pending: "Signing in…",
    autoComplete: "current-password",
    hint: undefined,
  },
  "sign-up": {
    action: signUp,
    label: "Create an account",
    submit: "Create account",
    pending: "Creating account…",
    autoComplete: "new-password",
    hint: "Use at least 8 characters",
  },
} as const;

export function AuthForm({ mode }: { mode: keyof typeof MODES }) {
  const text = MODES[mode];
  const [state, formAction, pending] = React.useActionState(
    (previous: AuthFormState, formData: FormData) =>
      settleAction(text.action(previous, formData), formData),
    null,
  );
  const emailRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);

  // React clears the password after each attempt, so it needs typing again.
  React.useEffect(() => {
    if (!state) return;
    const field = state.fieldErrors?.email ? emailRef : passwordRef;
    field.current?.focus();
  }, [state]);

  return (
    <>
      <form
        action={formAction}
        noValidate
        aria-label={text.label}
        className="flex flex-col gap-4"
      >
        {state && <FormMessage tone="error">{state.message}</FormMessage>}
        <FormField
          ref={emailRef}
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={state?.email}
          error={state?.fieldErrors?.email}
        />
        <FormField
          ref={passwordRef}
          label="Password"
          name="password"
          type="password"
          autoComplete={text.autoComplete}
          hint={text.hint}
          error={state?.fieldErrors?.password}
        />
        <SubmitButton pending={pending}>
          {pending ? text.pending : text.submit}
        </SubmitButton>
      </form>
      {state?.code === "email_not_confirmed" && (
        <section className="flex flex-col gap-3 border-t pt-5">
          <h2 className="font-medium">Need a new link?</h2>
          <ResendForm key={state.email} email={state.email} />
        </section>
      )}
    </>
  );
}
