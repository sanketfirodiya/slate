"use client";

import { useId } from "react";

import {
  STATUS_NAMES,
  STATUSES,
  type Issue,
  type Status,
} from "@/lib/domain/types";
import { groupByStatus } from "@/lib/domain/view-state";

import { StatusIcon } from "./issue-icons";
import {
  ArchivedBadge,
  IssueButton,
  IssueLabels,
  useIssueItem,
} from "./issue-list";
import { IssuePriorityMenu, IssueStatusMenu } from "./property-menus";
import { useWorkspace } from "./workspace-context";

/** The visible issues by status. Only the board itself scrolls sideways. */
export function IssueBoard() {
  const { visibleIssues } = useWorkspace();
  const groups = groupByStatus(visibleIssues);
  // `relative` keeps visually hidden text inside the scrolling area. Without
  // it, that text would widen the page.
  return (
    <div className="relative flex min-h-0 flex-1 gap-3 overflow-x-auto p-3 md:px-4">
      {STATUSES.map((status) => (
        <Column key={status} status={status} issues={groups[status]} />
      ))}
    </div>
  );
}

function Column({ status, issues }: { status: Status; issues: Issue[] }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex min-h-0 min-w-column flex-1 flex-col rounded-md bg-sidebar"
    >
      <h2
        id={id}
        className="flex h-row shrink-0 items-center gap-2 px-3 font-medium"
      >
        <StatusIcon status={status} />
        {STATUS_NAMES[status]}
        <span className="text-xs font-normal text-muted-foreground">
          {issues.length}
          <span className="sr-only">
            {issues.length === 1 ? " issue" : " issues"}
          </span>
        </span>
      </h2>
      {issues.length > 0 && (
        <ul
          aria-labelledby={id}
          className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2 pt-0"
        >
          {issues.map((issue) => (
            <IssueCard key={issue.id} issue={issue} />
          ))}
        </ul>
      )}
    </section>
  );
}

function IssueCard({ issue }: { issue: Issue }) {
  const { ref, itemProps, isArchived } = useIssueItem(issue);
  return (
    <li
      ref={ref}
      {...itemProps}
      className="relative isolate flex shrink-0 flex-col gap-1 rounded-md border bg-background p-2 hover:bg-accent"
    >
      <IssueButton
        issue={issue}
        className="flex-col gap-1 px-1 pt-1"
        titleClassName="line-clamp-3 break-words"
      />
      <div className="flex flex-wrap items-center gap-1">
        <IssuePriorityMenu
          issue={issue}
          readOnly={isArchived}
          iconOnly
          className="z-10"
        />
        <IssueStatusMenu
          issue={issue}
          readOnly={isArchived}
          iconOnly
          className="z-10"
        />
        {isArchived && <ArchivedBadge />}
        <IssueLabels issue={issue} />
      </div>
    </li>
  );
}
