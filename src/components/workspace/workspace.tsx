"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/components/ui/sonner";
import type { WorkspaceSnapshot } from "@/lib/domain/types";

import { AppShell } from "./app-shell";
import { ArchiveProjectDialog } from "./archive-project-dialog";
import { CommandPalette } from "./command-palette";
import { CreateIssueDialog } from "./create-issue-dialog";
import { DeleteIssueDialog } from "./delete-issue-dialog";
import { DiscardDialog } from "./discard-dialog";
import { EmptyState } from "./empty-states";
import { IssueBoard } from "./issue-board";
import { IssueDetailSheet } from "./issue-detail-sheet";
import { IssueList } from "./issue-list";
import { OverlayProvider } from "./overlay-provider";
import { ProjectDialog } from "./project-dialog";
import { ShortcutHelp } from "./shortcut-help";
import { Toolbar } from "./toolbar";
import { useWorkspace, WorkspaceProvider } from "./workspace-context";

export interface WorkspaceData {
  snapshot: WorkspaceSnapshot;
  userEmail: string;
}

/**
 * The whole signed-in app. Render it inside a Suspense boundary.
 *
 * `data` is null when loading failed. Every save reloads the data, so if that
 * fails the last data stays, along with any text the user has not saved yet.
 * With nothing to show, this throws and the route's error screen appears.
 */
export function Workspace({ data }: { data: WorkspaceData | null }) {
  const [latest, setLatest] = useState(data);
  if (data && data !== latest) setLatest(data);
  useReloadMessage(data === null && latest !== null);

  const shown = data ?? latest;
  if (!shown) throw new Error("The workspace could not be loaded");

  return (
    <WorkspaceProvider snapshot={shown.snapshot} userEmail={shown.userEmail}>
      <OverlayProvider>
        <AppShell>
          <Toolbar />
          <IssueView />
        </AppShell>
        <IssueDetailSheet />
        <CreateIssueDialog />
        <DeleteIssueDialog />
        <ProjectDialog />
        <ArchiveProjectDialog />
        <DiscardDialog />
        <ShortcutHelp />
        <CommandPalette />
        {/* An open dialog turns off pointer events on the rest of the page,
            but its messages must stay clickable. */}
        <Toaster className="pointer-events-auto" />
      </OverlayProvider>
    </WorkspaceProvider>
  );
}

/** Says that the data is out of date, until a reload succeeds. */
function useReloadMessage(isStale: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!isStale) return;
    const id = toast.error(
      "Slate could not reload your workspace, so recent changes may not be shown.",
      {
        duration: Infinity,
        action: {
          label: "Retry",
          onClick: (event) => {
            // Keeps the message until the data arrives.
            event.preventDefault();
            router.refresh();
          },
        },
      },
    );
    return () => {
      toast.dismiss(id);
    };
  }, [isStale, router]);
}

function IssueView() {
  const { viewState, visibleIssues } = useWorkspace();
  if (visibleIssues.length === 0) return <EmptyState />;
  return viewState.view === "board" ? <IssueBoard /> : <IssueList />;
}
