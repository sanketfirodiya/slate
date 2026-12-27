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
import { archiveProject } from "@/lib/actions/projects";
import type { Project } from "@/lib/domain/types";

import { useOverlay } from "./overlay-provider";
import { settleWrite } from "./project-dialog";
import { useWorkspace } from "./workspace-context";

/** Confirms archiving, which the app cannot undo. */
export function ArchiveProjectDialog() {
  const { open, overlay, close, onCloseAutoFocus } =
    useOverlay("archive-project");
  const { projects } = useWorkspace();
  const [pending, startTransition] = useTransition();
  const project = projects.find(({ id }) => id === overlay?.projectId);
  if (!project) return null;

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) close();
      }}
    >
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus(event);
          // The menu that opened this is gone once the project is archived. If
          // it was in the navigation sheet, stay there, not behind the sheet.
          const sheet = document.querySelector<HTMLElement>(
            '[role="dialog"][data-state="open"]',
          );
          if (!sheet?.contains(document.activeElement)) sheet?.focus();
        }}
      >
        <ArchiveForm
          project={project}
          pending={pending}
          startTransition={startTransition}
          onArchived={close}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Separate, so that an error is gone when the dialog is opened again. */
function ArchiveForm({
  project,
  pending,
  startTransition,
  onArchived,
}: {
  project: Project;
  pending: boolean;
  startTransition: React.TransitionStartFunction;
  onArchived: () => void;
}) {
  const [error, setError] = useState<string | null>(null);

  function archive() {
    startTransition(async () => {
      const result = await settleWrite(archiveProject({ id: project.id }));
      if (result.ok) onArchived();
      else setError(result.message);
    });
  }

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle className="max-w-full break-words">
          Archive “{project.name}”?
        </AlertDialogTitle>
        <AlertDialogDescription>
          Its issues stay readable, but you can no longer add, edit or delete any.
          Slate cannot restore an archived project, so this cannot be undone.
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
            if (!pending) archive();
          }}
        >
          {pending ? "Archiving…" : "Archive project"}
        </SubmitButton>
      </AlertDialogFooter>
    </>
  );
}
