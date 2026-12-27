"use client";

import { ChevronDownIcon } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type ComponentProps,
  type FormEvent,
  type RefObject,
} from "react";
import { toast } from "sonner";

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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createIssue } from "@/lib/actions/issues";
import type { ActionFailure } from "@/lib/data/result";
import {
  DEFAULT_PRIORITY,
  DEFAULT_STATUS,
  issueIdentifier,
  type Issue,
} from "@/lib/domain/types";
import { createIssueSchema, getFieldErrors } from "@/lib/domain/validation";
import { cn } from "@/lib/utils";

import { LabelPicker } from "./label-picker";
import { useOverlay, useOverlays } from "./overlay-provider";
import { settleWrite } from "./project-dialog";
import { PriorityMenu, StatusMenu } from "./property-menus";
import { useWorkspace } from "./workspace-context";

type FormStatus = "clean" | "dirty" | "saving";

/** The new-issue form. Mount once, inside `OverlayProvider`. */
export function CreateIssueDialog() {
  const { open, overlay, close, onCloseAutoFocus } = useOverlay("create-issue");
  const { openIssue, openOverlay } = useOverlays();
  const { selectIssue } = useWorkspace();
  const statusRef = useRef<FormStatus>("clean");

  function requestClose() {
    // The outcome of a save must be seen before the form goes away.
    if (statusRef.current === "saving") return;
    if (statusRef.current === "clean") close();
    else openOverlay({ type: "discard-changes", onDiscard: close });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      <DialogContent
        onCloseAutoFocus={onCloseAutoFocus}
        onInteractOutside={keepOpenForToasts}
        // Phones give the form the whole screen.
        className="max-sm:inset-0 max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:translate-0 max-sm:content-start max-sm:rounded-none max-sm:border-0"
      >
        <DialogHeader>
          <DialogTitle>Create issue</DialogTitle>
          <DialogDescription>
            It stays in the project you create it in.
          </DialogDescription>
        </DialogHeader>
        <CreateIssueForm
          initialProjectId={overlay?.projectId}
          statusRef={statusRef}
          onCancel={requestClose}
          onCreated={(issue) => {
            close();
            selectIssue(issue.id);
            // Filters can hide the new issue, so always say that it exists.
            toast.success(`${issueIdentifier(issue)} created`, {
              action: {
                label: "Open",
                onClick: (event) => {
                  // Sonner now returns focus to where it was. If it did so
                  // later, it would take focus away from the open sheet.
                  event.currentTarget.blur();
                  openIssue(issue);
                },
              },
            });
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Using a message on top of a dialog must not close the dialog. */
export function keepOpenForToasts(event: Event) {
  const target = event.target;
  if (target instanceof Element && target.closest("[data-sonner-toaster]")) {
    event.preventDefault();
  }
}

function CreateIssueForm({
  initialProjectId,
  statusRef,
  onCancel,
  onCreated,
}: {
  initialProjectId?: string;
  statusRef: RefObject<FormStatus>;
  onCancel: () => void;
  onCreated: (issue: Issue) => void;
}) {
  const { activeProjects } = useWorkspace();
  const [projectId, setProjectId] = useState(
    initialProjectId ??
      (activeProjects.length === 1 ? activeProjects[0].id : ""),
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState(DEFAULT_STATUS);
  const [priority, setPriority] = useState(DEFAULT_PRIORITY);
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [failure, setFailure] = useState<Partial<ActionFailure> | null>(null);
  // The project's error goes away once another one is chosen.
  const [failedProjectId, setFailedProjectId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const projectRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  const isDirty = title !== "" || description !== "" || labelIds.length > 0;
  useEffect(() => {
    statusRef.current = pending ? "saving" : isDirty ? "dirty" : "clean";
    return () => {
      statusRef.current = "clean";
    };
  }, [statusRef, pending, isDirty]);

  const errors = failure?.fieldErrors;
  useEffect(() => {
    if (errors?.title) titleRef.current?.focus();
    else if (errors?.description) descriptionRef.current?.focus();
    else if (errors?.projectId) projectRef.current?.focus();
  }, [errors]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setFailedProjectId(projectId);
    const input = { projectId, title, description, status, priority, labelIds };
    const parsed = createIssueSchema.safeParse(input);
    if (!parsed.success) {
      setFailure({ fieldErrors: getFieldErrors(parsed.error) });
      return;
    }
    startTransition(async () => {
      const result = await settleWrite(createIssue(input));
      if (result.ok) onCreated(result.data);
      else setFailure(result);
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-label="Create issue"
      className="flex min-w-0 flex-col gap-4"
    >
      {failure?.message && (
        <FormMessage tone="error">{failure.message}</FormMessage>
      )}
      <FormField
        ref={titleRef}
        label="Title"
        name="title"
        autoComplete="off"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        error={errors?.title}
      />
      <DescriptionField
        ref={descriptionRef}
        className="max-h-[40dvh]"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        error={errors?.description}
      />
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-start gap-1">
          <ProjectMenu
            ref={projectRef}
            value={projectId}
            onChange={setProjectId}
            error={
              projectId === failedProjectId ? errors?.projectId : undefined
            }
          />
          <StatusMenu value={status} onChange={setStatus} />
          <PriorityMenu value={priority} onChange={setPriority} />
        </div>
        <LabelPicker
          selectedIds={labelIds}
          onToggle={(labelId, selected) =>
            setLabelIds((current) => {
              const others = current.filter((id) => id !== labelId);
              return selected ? [...others, labelId] : others;
            })
          }
        />
      </div>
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
          {pending ? "Creating…" : "Create issue"}
        </SubmitButton>
      </DialogFooter>
    </form>
  );
}

/** The issue's plain-text description, here and in the detail sheet. */
export function DescriptionField({
  error,
  className,
  ...props
}: ComponentProps<typeof Textarea> & { error?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Description</Label>
      <Textarea
        id={id}
        name="description"
        className={cn("min-h-28", className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...props}
      />
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function ProjectMenu({
  value,
  onChange,
  error,
  ref,
}: {
  value: string;
  onChange: (projectId: string) => void;
  error?: string;
  ref: RefObject<HTMLButtonElement | null>;
}) {
  const { activeProjects } = useWorkspace();
  const errorId = useId();
  const project = activeProjects.find(({ id }) => id === value);

  return (
    <div className="flex max-w-full min-w-0 flex-col gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={ref}
            type="button"
            variant="outline"
            size="sm"
            aria-label={`Project: ${project?.name ?? "none chosen"}`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className="max-w-full font-normal max-md:h-11"
          >
            <span className="truncate">
              {project?.name ?? "Choose a project"}
            </span>
            <ChevronDownIcon className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-w-72">
          <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
            {activeProjects.map(({ id, key, name }) => (
              <DropdownMenuRadioItem
                key={id}
                value={id}
                className="max-md:min-h-11"
              >
                <span className="font-mono text-xs text-muted-foreground">
                  {key}
                </span>
                <span className="truncate">{name}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && (
        <p id={errorId} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
