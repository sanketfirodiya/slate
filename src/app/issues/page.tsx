import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import {
  Workspace,
  type WorkspaceData,
} from "@/components/workspace/workspace";
import { WorkspaceSkeleton } from "@/components/workspace/workspace-skeleton";
import { requireUser, SessionError } from "@/lib/auth/session";
import { loadSnapshot } from "@/lib/data/snapshot";

export const metadata: Metadata = { title: "Issues" };

export default function IssuesPage() {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <LoadedWorkspace />
    </Suspense>
  );
}

async function LoadedWorkspace() {
  // Checking the session reads the clock, which must not happen at build time.
  await connection();
  return <Workspace data={await load()} />;
}

/**
 * Redirects if signed out. Any other failure gives null instead of an error,
 * which would replace a workspace that is already on screen.
 */
async function load(): Promise<WorkspaceData | null> {
  try {
    const { user } = await requireUser();
    return { snapshot: await loadSnapshot(), userEmail: user.email };
  } catch (error) {
    if (error instanceof SessionError && error.code !== "unavailable") {
      // Sign-in also explains when Slate is not configured.
      redirect("/sign-in");
    }
    // Loader errors hold a code only, never the user's text.
    console.error(error);
    return null;
  }
}
