import type { Metadata } from "next";
import Link from "next/link";

import { AuthForm } from "@/components/auth/auth-form";

export const metadata: Metadata = { title: "Create an account" };

export default function SignUpPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">Create an account</h1>
      <AuthForm mode="sign-up" />
      <p className="text-muted-foreground">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-medium text-link underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
