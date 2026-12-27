"use client";

import { Trash2Icon } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";

import {
  FormField,
  FormMessage,
  SubmitButton,
} from "@/components/auth/resend-form";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { updateIssue } from "@/lib/actions/issues";
import { addIssueLabel, removeIssueLabel } from "@/lib/actions/labels";
import type { ActionFailure } from "@/lib/data/result";
import { issueIdentifier, type Issue, type Project } from "@/lib/domain/types";
import { getFieldErrors, updateIssueSchema } from "@/lib/domain/validation";

import { DescriptionField, keepOpenForToasts } from "./create-issue-dialog";
import { useKeepFocus } from "./empty-states";
import { IssueLabels } from "./issue-list";
import { LabelPicker } from "./label-picker";
import { useOverlays } from "./overlay-provider";
import { settleWrite } from "./project-dialog";
import { IssuePriorityMenu, IssueStatusMenu } from "./property-menus";
import { useLeaveGuard, useWorkspace } from "./workspace-context";

/**
 * The issue named in the URL. Closing it changes only that part of the URL.
 * Mount once, inside `OverlayProvider`.
 */
export function IssueDetailSheet() {
  const { projects, viewState, openedIssue } = useWorkspace();
  const { closeIssue, returnIssueFocus } = useOverlays();
  const contentRef = useRef<HTMLDivElement>(null);
  const identifier = viewState.issue;

  // Kept after closing, so the closing animation can still show it.
  const [latest, setLatest] = useState({ identifier, issue: openedIssue });
  if (
    identifier !== null &&
    (identifier !== latest.identifier || openedIssue !== latest.issue)
  ) {
    setLatest({ identifier, issue: openedIssue });
  }
  const { issue } = latest;
  const project = projects.find(({ id }) => id === issue?.projectId);

  return (
    <Sheet
      open={identifier !== null}
      onOpenChange={(next) => {
        if (!next) closeIssue();
      }}
    >
      <SheetContent
        ref={contentRef}
        onOpenAutoFocus={(event) => {
          // Focusing the title would select it, so that a stray key replaces
          // it, and would open the keyboard on phones.
          event.preventDefault();
          contentRef.current?.focus();
        }}
        onCloseAutoFocus={returnIssueFocus}
        onInteractOutside={keepOpenForToasts}
      >
        {issue && project ? (
          <IssueDetail key={issue.id} issue={issue} project={project} />
        ) : (
          <IssueNotFound identifier={latest.identifier} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function IssueNotFound({ identifier }: { identifier: string | null }) {
  const { closeIssue } = useOverlays();
  return (
    <>
      <SheetHeader>
        <SheetTitle>Issue not found</SheetTitle>
        <SheetDescription>
          There is no issue {identifier} in your workspace. It may have been
          deleted.
        </SheetDescription>
      </SheetHeader>
      <div className="px-4">
        <Button
          variant="outline"
          className="max-md:h-11"
          onClick={() => closeIssue()}
        >
          Back to issues
        </Button>
      </div>
    </>
  );
}

function IssueDetail({ issue, project }: { issue: Issue; project: Project }) {
  const { openOverlay } = useOverlays();
  const isArchived = project.archivedAt !== null;

  return (
    <>
      <SheetHeader className="border-b">
        <SheetTitle className="font-mono">{issueIdentifier(issue)}</SheetTitle>
        <SheetDescription className="truncate">{project.name}</SheetDescription>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
        {isArchived ? (
          <ReadOnlyText issue={issue} />
        ) : (
          <IssueTextForm issue={issue} />
        )}
        <dl className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1 border-t pt-4">
          <Property name="Status">
            <IssueStatusMenu issue={issue} readOnly={isArchived} />
          </Property>
          <Property name="Priority">
            <IssuePriorityMenu issue={issue} readOnly={isArchived} />
          </Property>
          <Property name="Labels">
            {!isArchived ? (
              <LabelPicker
                selectedIds={issue.labelIds}
                onToggle={(labelId, selected) => {
                  const save = selected ? addIssueLabel : removeIssueLabel;
                  return settleWrite(save({ issueId: issue.id, labelId }));
                }}
              />
            ) : issue.labelIds.length > 0 ? (
              <IssueLabels issue={issue} />
            ) : (
              <span className="px-2 text-muted-foreground">None</span>
            )}
          </Property>
          <Property name="Created">
            <Timestamp date={issue.createdAt} />
          </Property>
          <Property name="Updated">
            <Timestamp date={issue.updatedAt} />
          </Property>
        </dl>
        {!isArchived && (
          <Button
            variant="outline"
            className="mt-auto self-start text-destructive hover:text-destructive max-md:h-11"
            onClick={() =>
              openOverlay({ type: "delete-issue", issueId: issue.id })
            }
          >
            <Trash2Icon />
            Delete issue
          </Button>
        )}
      </div>
    </>
  );
}

function ReadOnlyText({ issue }: { issue: Issue }) {
  return (
    <>
      <FormMessage tone="info">
        This project is archived, so its issues are read-only.
      </FormMessage>
      <h3 className="text-base font-semibold break-words">{issue.title}</h3>
      {issue.description ? (
        <p className="break-words whitespace-pre-wrap">{issue.description}</p>
      ) : (
        <p className="text-muted-foreground">No description</p>
      )}
    </>
  );
}

interface Draft {
  title?: string;
  description?: string;
}

/** What differs from the saved issue. */
function changesIn(draft: Draft, issue: Issue): Draft {
  const changes: Draft = {};
  if (draft.title !== undefined && draft.title !== issue.title) {
    changes.title = draft.title;
  }
  if (
    draft.description !== undefined &&
    draft.description !== issue.description
  ) {
    changes.description = draft.description;
  }
  return changes;
}

function IssueTextForm({ issue }: { issue: Issue }) {
  const { openOverlay } = useOverlays();
  // Only edited fields, so refreshed data shows in the others and never
  // replaces what the user has typed.
  const [draft, setDraft] = useState<Draft>({});
  const [failure, setFailure] = useState<Partial<ActionFailure> | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  useKeepFocus(formRef);

  const changes = changesIn(draft, issue);
  const isDirty = Object.keys(changes).length > 0;

  useLeaveGuard(
    pending
      ? // The outcome of a save must be seen before the form goes away.
        () => {}
      : isDirty
        ? (proceed) =>
            openOverlay({ type: "discard-changes", onDiscard: proceed })
        : null,
  );

  const errors = failure?.fieldErrors;
  useEffect(() => {
    if (errors?.title) titleRef.current?.focus();
    else if (errors?.description) descriptionRef.current?.focus();
  }, [errors]);

  function edit(change: Draft) {
    setDraft((current) => ({ ...current, ...change }));
    setIsSaved(false);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (pending || !isDirty) return;
    const input = { id: issue.id, ...changes };
    const parsed = updateIssueSchema.safeParse(input);
    if (!parsed.success) {
      setFailure({ fieldErrors: getFieldErrors(parsed.error) });
      return;
    }
    startTransition(async () => {
      const result = await settleWrite(updateIssue(input));
      // A transition, so the old text does not flash before the new data.
      startTransition(() => {
        if (!result.ok) {
          setFailure(result);
          return;
        }
        setFailure(null);
        setIsSaved(true);
        // Keeps anything typed while saving.
        setDraft((current) => ({
          title: current.title === changes.title ? undefined : current.title,
          description:
            current.description === changes.description
              ? undefined
              : current.description,
        }));
      });
    });
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      aria-label="Edit issue"
      className="flex flex-col gap-4"
    >
      {failure?.message && (
        <FormMessage tone="error">{failure.message}</FormMessage>
      )}
      <FormField
        ref={titleRef}
        label="Title"
        name="title"
        autoComplete="off"
        value={draft.title ?? issue.title}
        onChange={(event) => edit({ title: event.target.value })}
        error={errors?.title}
      />
      <DescriptionField
        ref={descriptionRef}
        value={draft.description ?? issue.description}
        onChange={(event) => edit({ description: event.target.value })}
        error={errors?.description}
      />
      <div className="flex items-center gap-3">
        <SubmitButton pending={pending || !isDirty}>
          {pending ? "Saving…" : "Save"}
        </SubmitButton>
        <span role="status" className="text-xs text-muted-foreground">
          {isDirty ? "Unsaved changes" : isSaved ? "Saved" : ""}
        </span>
      </div>
    </form>
  );
}

function Property({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

/** In the user's time zone. The sheet is never rendered on the server. */
function Timestamp({ date }: { date: string }) {
  return (
    <time dateTime={date} className="px-2">
      {new Date(date).toLocaleString("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
      })}
    </time>
  );
}
