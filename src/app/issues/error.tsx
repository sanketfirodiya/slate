"use client";

import { useEffect, useRef, useTransition } from "react";

import { SubmitButton } from "@/components/auth/resend-form";

/** Shown when the workspace cannot be loaded or fails to render. */
export default function IssuesError({ retry }: { retry: () => void }) {
  const [pending, startTransition] = useTransition();
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Whatever had focus is gone, including this button after a failed retry.
  useEffect(() => buttonRef.current?.focus(), []);

  return (
    <main className="m-auto flex w-full max-w-sm flex-col items-center gap-3 p-6 text-center">
      <div role="alert" className="flex flex-col gap-3">
        <h1 className="text-base font-semibold">
          Your workspace could not be loaded
        </h1>
        <p className="text-muted-foreground">
          Issues that were already saved are not affected. Check your
          connection, then try again.
        </p>
      </div>
      <SubmitButton
        ref={buttonRef}
        type="button"
        pending={pending}
        onClick={() => {
          if (!pending) startTransition(retry);
        }}
      >
        {pending ? "Loading…" : "Try again"}
      </SubmitButton>
    </main>
  );
}
