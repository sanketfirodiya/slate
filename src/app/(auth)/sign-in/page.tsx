import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AuthForm } from "@/components/auth/auth-form";
import { FormMessage } from "@/components/auth/resend-form";

export const metadata: Metadata = { title: "Sign in" };

type SearchParams = PageProps<"/sign-in">["searchParams"];

/** Explains where the email link led. /auth/confirm sets these parameters. */
async function LinkResult({ searchParams }: { searchParams: SearchParams }) {
  const { error, notice } = await searchParams;

  if (error === "link_invalid") {
    return (
      <FormMessage tone="error">
        This confirmation link has expired or was already used. If you have
        confirmed your email, sign in below. Otherwise,{" "}
        <Link href="/check-email" className="font-medium underline">
          request a new link
        </Link>
        .
      </FormMessage>
    );
  }
  if (error === "unavailable") {
    return (
      <FormMessage tone="error">
        Slate could not check your confirmation link. Wait a moment, then open
        the link in your email again.
      </FormMessage>
    );
  }
  if (notice === "email_confirmed") {
    return (
      <FormMessage tone="info">
        Your email is confirmed. Sign in to continue.
      </FormMessage>
    );
  }
  return null;
}

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <>
      <h1 className="text-xl font-semibold">Sign in</h1>
      {/* Only the message waits for the URL, so the form is usable at once. */}
      <Suspense fallback={null}>
        <LinkResult searchParams={searchParams} />
      </Suspense>
      <AuthForm mode="sign-in" />
      <p className="text-muted-foreground">
        New to Slate?{" "}
        <Link href="/sign-up" className="font-medium text-link underline">
          Create an account
        </Link>
      </p>
    </>
  );
}
