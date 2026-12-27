"use client";

import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type RefObject,
} from "react";

import {
  FormField,
  FormMessage,
  SubmitButton,
} from "@/components/auth/resend-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { createProject, renameProject } from "@/lib/actions/projects";
import type { ActionFailure, ActionResult } from "@/lib/data/result";
import type { Project } from "@/lib/domain/types";
import {
  createProjectSchema,
  getFieldErrors,
  renameProjectSchema,
} from "@/lib/domain/validation";

import { useOverlay, useOverlays } from "./overlay-provider";
import { useWorkspace } from "./workspace-context";

/**
 * Waits for a workspace action. The call itself rejects when the browser is
 * offline; returning a failure keeps the form and its text on screen.
 */
export async function settleWrite<T>(
  request: Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  try {
    return await request;
  } catch {
    return {
      ok: false,
      code: "unavailable",
      message:
        "Slate could not be reached, so your change may not have been saved. Check your connection and try again.",
    };
  }
}

/** The create and rename dialogs. Mount once, inside `OverlayProvider`. */
export function ProjectDialog() {
  return (
    <>
      <CreateProjectDialog />
      <RenameProjectDialog />
    </>
  );
}

function CreateProjectDialog() {
  const { overlay, close, dialogProps, contentProps, formProps } =
    useProjectForm("create-project");
  const { updateView } = useWorkspace();

  return (
    <Dialog {...dialogProps}>
      <DialogContent {...contentProps}>
        <DialogHeader>
          <DialogTitle>Create project</DialogTitle>
          <DialogDescription>
            {overlay?.forIssue
              ? "Every issue belongs to a project, so create an active project first."
              : "Projects group issues and give them their identifiers."}
          </DialogDescription>
        </DialogHeader>
        <ProjectForm
          {...formProps}
          onSaved={(project) => {
            close();
            updateView({ project: project.key, issue: null });
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function RenameProjectDialog() {
  const { overlay, close, dialogProps, contentProps, formProps } =
    useProjectForm("rename-project");
  const { projects } = useWorkspace();
  const project = projects.find(({ id }) => id === overlay?.projectId);
  if (!project) return null;

  return (
    <Dialog {...dialogProps}>
      <DialogContent {...contentProps}>
        <DialogHeader>
          <DialogTitle>Rename project</DialogTitle>
          <DialogDescription>
            The key {project.key} and its issue identifiers stay the same.
          </DialogDescription>
        </DialogHeader>
        <ProjectForm {...formProps} project={project} onSaved={close} />
      </DialogContent>
    </Dialog>
  );
}

type FormStatus = "clean" | "dirty" | "saving";

/** Connects a dialog to its form, so closing never loses text silently. */
function useProjectForm<T extends "create-project" | "rename-project">(
  type: T,
) {
  const { open, overlay, close, onCloseAutoFocus } = useOverlay(type);
  const { openOverlay } = useOverlays();
  const statusRef = useRef<FormStatus>("clean");

  const requestClose = () => {
    // The outcome of a save must be seen before the form goes away.
    if (statusRef.current === "saving") return;
    if (statusRef.current === "clean") close();
    else openOverlay({ type: "discard-changes", onDiscard: close });
  };

  return {
    overlay,
    close,
    dialogProps: {
      open,
      onOpenChange: (next: boolean) => {
        if (!next) requestClose();
      },
    },
    contentProps: { onCloseAutoFocus },
    formProps: { statusRef, onCancel: requestClose },
  };
}

function ProjectForm({
  project,
  statusRef,
  onCancel,
  onSaved,
}: {
  /** The project to rename, or none to create one. */
  project?: Project;
  statusRef: RefObject<FormStatus>;
  onCancel: () => void;
  onSaved: (project: Project) => void;
}) {
  const savedName = project?.name ?? "";
  const [name, setName] = useState(savedName);
  const [key, setKey] = useState("");
  const [failure, setFailure] = useState<Partial<ActionFailure> | null>(null);
  const [pending, startTransition] = useTransition();
  const nameRef = useRef<HTMLInputElement>(null);
  const keyRef = useRef<HTMLInputElement>(null);

  const isDirty = name !== savedName || key !== "";
  useEffect(() => {
    statusRef.current = pending ? "saving" : isDirty ? "dirty" : "clean";
    return () => {
      statusRef.current = "clean";
    };
  }, [statusRef, pending, isDirty]);

  const nameError = failure?.fieldErrors?.name;
  const keyError = failure?.fieldErrors?.key;
  useEffect(() => {
    if (failure?.fieldErrors?.name) nameRef.current?.focus();
    else if (failure?.fieldErrors?.key) keyRef.current?.focus();
  }, [failure]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (project && name.trim() === project.name) {
      onSaved(project);
      return;
    }

    // The field shows capitals through CSS, which keeps the caret in place.
    const created = { name, key: key.toUpperCase() };
    const parsed = project
      ? renameProjectSchema.safeParse({ id: project.id, name })
      : createProjectSchema.safeParse(created);
    if (!parsed.success) {
      setFailure({ fieldErrors: getFieldErrors(parsed.error) });
      return;
    }

    startTransition(async () => {
      const result = await settleWrite(
        project
          ? renameProject({ id: project.id, name })
          : createProject(created),
      );
      if (result.ok) onSaved(result.data);
      else setFailure(result);
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-label={project ? "Rename project" : "Create project"}
      className="flex flex-col gap-4"
    >
      {failure?.message && (
        <FormMessage tone="error">{failure.message}</FormMessage>
      )}
      <FormField
        ref={nameRef}
        label="Name"
        name="name"
        autoComplete="off"
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={nameError}
      />
      {!project && (
        <FormField
          ref={keyRef}
          label="Key"
          name="key"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="uppercase max-md:h-11"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          error={keyError}
          hint="2-5 letters or digits, starting with a letter. Issues are numbered from it, such as KEY&#8209;1. It cannot be changed later."
        />
      )}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          aria-disabled={pending}
          className="aria-disabled:opacity-50 max-md:h-11"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <SubmitButton pending={pending}>
          {project
            ? pending
              ? "Saving…"
              : "Save"
            : pending
              ? "Creating…"
              : "Create project"}
        </SubmitButton>
      </DialogFooter>
    </form>
  );
}
