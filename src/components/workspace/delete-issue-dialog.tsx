"use client";

import { useState, useTransition } from "react";

import { FormMessage, SubmitButton } from "@/components/auth/resend-form";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { deleteIssue } from "@/lib/actions/issues";
import { issueIdentifier, type Issue } from "@/lib/domain/types";

import { useOverlay, useOverlays } from "./overlay-provider";
import { settleWrite } from "./project-dialog";
import { useWorkspace } from "./workspace-context";

/** Confirms deleting an issue. Mount once, inside `OverlayProvider`. */
export function DeleteIssueDialog() {
  const { open, overlay, close, onCloseAutoFocus } = useOverlay("delete-issue");
  const { closeIssue } = useOverlays();
  const { issues, openedIssue } = useWorkspace();
  const [pending, startTransition] = useTransition();

  // Kept when refreshed data no longer has it, until the dialog has closed.
  const found = issues.find(({ id }) => id === overlay?.issueId);
  const [latest, setLatest] = useState(found);
  if (found && found !== latest) setLatest(found);
  const issue = found ?? latest;
  if (!issue || issue.id !== overlay?.issueId) return null;

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) close();
      }}
    >
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DeleteForm
          issue={issue}
          pending={pending}
          startTransition={startTransition}
          onDeleted={() => {
            close();
            // There is nothing left to save, so skip the unsaved-text prompt.
            if (openedIssue?.id === issue.id) closeIssue({ force: true });
          }}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Separate, so that an error is gone when the dialog is opened again. */
function DeleteForm({
  issue,
  pending,
  startTransition,
  onDeleted,
}: {
  issue: Issue;
  pending: boolean;
  startTransition: React.TransitionStartFunction;
  onDeleted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);

  function remove() {
    startTransition(async () => {
      const result = await settleWrite(deleteIssue({ id: issue.id }));
      if (result.ok) onDeleted();
      else setError(result.message);
    });
  }

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete {issueIdentifier(issue)}?</AlertDialogTitle>
        <AlertDialogDescription className="max-w-full break-words">
          “{issue.title}” will be deleted permanently. This cannot be undone, and
          its identifier will not be used again.
        </AlertDialogDescription>
      </AlertDialogHeader>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <AlertDialogFooter>
        <AlertDialogCancel
          aria-disabled={pending}
          className="aria-disabled:opacity-50 max-md:h-11"
        >
          Cancel
        </AlertDialogCancel>
        <SubmitButton
          type="button"
          variant="destructive"
          pending={pending}
          onClick={() => {
            if (!pending) remove();
          }}
        >
          {pending ? "Deleting…" : "Delete issue"}
        </SubmitButton>
      </AlertDialogFooter>
    </>
  );
}
