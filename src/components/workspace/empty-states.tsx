"use client";

import { FolderPlusIcon, InboxIcon, SearchXIcon } from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
  type RefObject,
} from "react";

import { FormMessage, SubmitButton } from "@/components/auth/resend-form";
import { Button } from "@/components/ui/button";
import { addSampleData } from "@/lib/actions/projects";
import { clearFilters, hasActiveFilters } from "@/lib/domain/view-state";
import { ariaKeyShortcuts } from "@/lib/shortcuts/shortcuts";
import { useIsApplePlatform } from "@/lib/shortcuts/use-shortcuts";

import { useOverlays } from "./overlay-provider";
import { settleWrite } from "./project-dialog";
import { ShortcutHint } from "./shortcut-hint";
import { useWorkspace } from "./workspace-context";

/**
 * When an element that contains focus is removed, moves focus to the dialog
 * around it or else to the view's heading. Otherwise it would be lost.
 */
export function useKeepFocus(ref: RefObject<HTMLElement | null>): void {
  const { viewHeadingRef } = useWorkspace();
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      // Cleanup runs just before the element leaves the document.
      if (!element?.contains(document.activeElement)) return;
      const target =
        element.closest<HTMLElement>('[role="dialog"]') ??
        // The heading that is there now is the one to focus.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        viewHeadingRef.current;
      target?.focus();
    };
  }, [ref, viewHeadingRef]);
}

/** Explains why no issues are visible. Render it when none are. */
export function EmptyState() {
  const { projects, currentProject, viewState } = useWorkspace();
  if (projects.length === 0) return <NoProjects />;
  if (hasActiveFilters(viewState)) return <NoResults />;
  if (currentProject?.archivedAt) return <NoArchivedIssues />;
  return <NoIssues />;
}

function NoProjects() {
  const { openOverlay } = useOverlays();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function addSamples() {
    startTransition(async () => {
      const result = await settleWrite(addSampleData());
      setError(result.ok ? null : result.message);
    });
  }

  return (
    <Message
      icon={<FolderPlusIcon />}
      title="Create your first project"
      error={error}
      actions={
        <>
          <Button
            className="max-md:h-11"
            onClick={() => openOverlay({ type: "create-project" })}
          >
            Create project
          </Button>
          <SubmitButton
            type="button"
            variant="outline"
            pending={pending}
            onClick={() => {
              if (!pending) addSamples();
            }}
          >
            {pending ? "Adding…" : "Add sample data"}
          </SubmitButton>
        </>
      }
    >
      Projects hold your issues. To look around first, add a sample project with
      a few issues.
    </Message>
  );
}

function NoIssues() {
  const { createIssue } = useOverlays();
  const isApple = useIsApplePlatform();
  return (
    <Message
      icon={<InboxIcon />}
      title="No issues yet"
      actions={
        <Button
          className="max-md:h-11"
          aria-keyshortcuts={ariaKeyShortcuts("create", isApple)}
          onClick={createIssue}
        >
          Create issue
          <ShortcutHint id="create" className="max-md:hidden" />
        </Button>
      }
    >
      Create an issue to start tracking work here.
    </Message>
  );
}

function NoArchivedIssues() {
  const { updateView } = useWorkspace();
  return (
    <Message
      icon={<InboxIcon />}
      title="No issues in this project"
      actions={
        <Button
          variant="outline"
          className="max-md:h-11"
          onClick={() => updateView({ project: null })}
        >
          View all issues
        </Button>
      }
    >
      This project is archived, so new issues cannot be added.
    </Message>
  );
}

function NoResults() {
  const { updateView } = useWorkspace();
  return (
    <Message
      icon={<SearchXIcon />}
      title="No matching issues"
      actions={
        <Button
          variant="outline"
          className="max-md:h-11"
          onClick={() => updateView(clearFilters)}
        >
          Clear search and filters
        </Button>
      }
    >
      No issue here matches your search and filters.
    </Message>
  );
}

function Message({
  icon,
  title,
  children,
  error,
  actions,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  error?: string | null;
  actions: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useKeepFocus(ref);

  return (
    <section
      ref={ref}
      className="m-auto flex w-full max-w-sm flex-col items-center gap-3 p-6 text-center"
    >
      <span
        aria-hidden="true"
        className="text-muted-foreground [&_svg]:size-6"
      >
        {icon}
      </span>
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="text-muted-foreground">{children}</p>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <div className="mt-1 flex flex-wrap justify-center gap-2">{actions}</div>
    </section>
  );
}
