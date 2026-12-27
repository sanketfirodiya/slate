import type { Metadata } from "next";
import Link from "next/link";

import { ResendForm } from "@/components/auth/resend-form";

export const metadata: Metadata = { title: "Check your email" };

export default function CheckEmailPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">Check your email</h1>
      {/* Sign-up answers the same way for a registered address, so cover both. */}
      <p className="text-muted-foreground">
        If your address is new to Slate, we sent it a confirmation link. Open
        the link to finish creating your account. If you already have an
        account,{" "}
        <Link href="/sign-in" className="font-medium text-link underline">
          sign in
        </Link>{" "}
        instead.
      </p>
      <section className="flex flex-col gap-3 border-t pt-5">
        <h2 className="font-medium">Need a new link?</h2>
        <p className="text-muted-foreground">
          Check your spam folder first. If the link is missing or has expired,
          enter your email to get another.
        </p>
        <ResendForm />
      </section>
    </>
  );
}
