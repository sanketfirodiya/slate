"use client";

import {
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from "react";

import { Badge } from "@/components/ui/badge";
import { issueIdentifier, type Issue } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

import { LabelBadge } from "./issue-icons";
import { useOverlays } from "./overlay-provider";
import { IssuePriorityMenu, IssueStatusMenu } from "./property-menus";
import {
  focusIssueControl,
  useIssueControlProps,
  useWorkspace,
} from "./workspace-context";

const ROW_LABELS = 2;

/** The visible issues, newest first. J, K and Enter work here. */
export function IssueList() {
  const { visibleIssues } = useWorkspace();
  return (
    <ul aria-label="Issues" className="relative min-h-0 flex-1 overflow-y-auto">
      {visibleIssues.map((issue) => (
        <IssueRow key={issue.id} issue={issue} />
      ))}
    </ul>
  );
}

function IssueRow({ issue }: { issue: Issue }) {
  const { ref, itemProps, isArchived, isSelected } = useIssueItem(issue);

  // Clicking anywhere outside the menus opens the issue. Narrow screens show
  // the title on one line and everything else on the next.
  return (
    <li
      ref={ref}
      {...itemProps}
      data-selected={isSelected || undefined}
      className="relative isolate flex items-center gap-x-2 border-b px-2 hover:bg-accent data-selected:bg-selected max-md:flex-wrap md:h-row md:px-4"
    >
      <IssuePriorityMenu
        issue={issue}
        readOnly={isArchived}
        iconOnly
        className="z-10"
      />
      <IssueButton
        issue={issue}
        className="h-full min-w-0 flex-1 items-center gap-3 max-md:h-11 max-md:basis-1/2"
        titleClassName="truncate"
      />
      <div className="flex min-w-0 items-center gap-2 max-md:w-full max-md:pl-11">
        {isArchived && <ArchivedBadge />}
        <IssueLabels issue={issue} max={ROW_LABELS} />
        <IssueStatusMenu
          issue={issue}
          readOnly={isArchived}
          className="z-10 md:w-28"
        />
        <IssueDate date={issue.createdAt} />
      </div>
    </li>
  );
}

/** Opens the issue. Its click area and focus outline cover the whole item. */
export function IssueButton({
  issue,
  className,
  titleClassName,
}: {
  issue: Issue;
  className: string;
  titleClassName: string;
}) {
  const { openIssue } = useOverlays();
  return (
    <button
      type="button"
      {...useIssueControlProps(issue)}
      onClick={() => openIssue(issue)}
      className={`flex text-left outline-none after:absolute after:inset-0 after:rounded-[inherit] after:-outline-offset-2 after:outline-ring focus-visible:after:outline-2 ${className}`}
    >
      <span className="shrink-0 font-mono text-xs text-muted-foreground md:min-w-16">
        {issueIdentifier(issue)}
      </span>{" "}
      <span className={titleClassName} title={issue.title}>
        {issue.title}
      </span>
    </button>
  );
}

export function ArchivedBadge() {
  return (
    <Badge variant="secondary" className="text-muted-foreground">
      Archived
    </Badge>
  );
}

/** An issue's labels by name. With `max`, the rest become a count
 * and wide screens keep them on one line. */
export function IssueLabels({ issue, max }: { issue: Issue; max?: number }) {
  const { labels } = useWorkspace();
  const own = labels.filter((label) => issue.labelIds.includes(label.id));
  if (own.length === 0) return null;
  const shown = own.slice(0, max);
  const hidden = own.slice(shown.length).map((label) => label.name);

  return (
    <ul
      aria-label="Labels"
      className={cn(
        "flex min-w-0 flex-wrap gap-1 max-md:py-1",
        max && "md:flex-nowrap",
      )}
    >
      {shown.map((label) => (
        <li key={label.id} className="flex min-w-0">
          <LabelBadge label={label} />
        </li>
      ))}
      {hidden.length > 0 && (
        <li
          title={hidden.join(", ")}
          className="text-xs leading-5 text-muted-foreground"
        >
          <span aria-hidden="true">+{hidden.length}</span>
          <span className="sr-only">{hidden.join(", ")}</span>
        </li>
      )}
    </ul>
  );
}

const subscribeToNothing = () => () => {};

/** The creation date in the user's time zone, which the server cannot know. */
function IssueDate({ date }: { date: string }) {
  const text = useSyncExternalStore(
    subscribeToNothing,
    () => {
      const sameYear =
        new Date(date).getFullYear() === new Date().getFullYear();
      return formatDate(date, { year: sameYear ? undefined : "numeric" });
    },
    () => formatDate(date, { timeZone: "UTC" }),
  );
  return (
    <time
      dateTime={date}
      title="Created"
      className="shrink-0 text-right text-xs whitespace-nowrap text-muted-foreground max-md:ml-auto max-md:pr-2 md:w-20"
    >
      {text}
    </time>
  );
}

function formatDate(date: string, options: Intl.DateTimeFormatOptions) {
  return new Date(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...options,
  });
}

const ITEM = "data-issue-item";
const PROPERTY = "data-property";

/**
 * What a list row and a board card share: selecting the issue when anything
 * in it gets focus, and finding a new place for focus if it is removed.
 */
export function useIssueItem(issue: Issue) {
  const { projects, selectedIssue, selectIssue } = useWorkspace();
  const ref = useRef<HTMLLIElement>(null);
  useFollowIssue(ref);

  return {
    ref,
    itemProps: {
      [ITEM]: issue.id,
      onFocus: () => selectIssue(issue.id),
    },
    isSelected: selectedIssue?.id === issue.id,
    isArchived: projects.some(
      (project) => project.id === issue.projectId && project.archivedAt,
    ),
  };
}

/**
 * A new status moves a card to another column, and can take an issue out of
 * the filtered view. Focus follows the issue, or else goes to a neighbour and
 * finally to the view's heading.
 */
function useFollowIssue(ref: RefObject<HTMLElement | null>) {
  const { viewHeadingRef } = useWorkspace();
  useLayoutEffect(() => {
    const item = ref.current;
    if (!item) return;
    return () => {
      // Cleanup runs just before the item leaves the document.
      const control = focusedControl(item);
      if (!control) return;
      const id = item.getAttribute(ITEM);
      const property = control.getAttribute(PROPERTY);
      const neighbours = [
        item.nextElementSibling,
        item.previousElementSibling,
      ].map((sibling) => sibling?.getAttribute(ITEM));

      // By then React has put the new elements in place.
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return;
        const moved = Array.from(
          document.querySelectorAll<HTMLElement>(`[${ITEM}]`),
        ).find((element) => element.getAttribute(ITEM) === id);
        const sameControl =
          property &&
          moved?.querySelector<HTMLElement>(`[${PROPERTY}="${property}"]`);
        if (sameControl) return sameControl.focus();
        const found = [id, ...neighbours].some(
          (candidate) => candidate && focusIssueControl(candidate),
        );
        // The heading that is there now is the one to focus.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        if (!found) viewHeadingRef.current?.focus();
      });
    };
  }, [ref, viewHeadingRef]);
}

/** The item's focused control. A menu that is closing counts as its button. */
function focusedControl(item: HTMLElement): Element | null {
  const focused = document.activeElement;
  const trigger = focused
    ?.closest('[role="menu"]')
    ?.getAttribute("aria-labelledby");
  const control = trigger ? document.getElementById(trigger) : focused;
  return control && item.contains(control) ? control : null;
}
