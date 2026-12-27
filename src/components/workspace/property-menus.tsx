"use client";

import { Loader2Icon } from "lucide-react";
import { memo, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { updateIssue } from "@/lib/actions/issues";
import {
  issueIdentifier,
  PRIORITIES,
  PRIORITY_NAMES,
  STATUS_NAMES,
  STATUSES,
  type Issue,
  type Priority,
  type Status,
} from "@/lib/domain/types";
import { cn } from "@/lib/utils";

import { PriorityIcon, StatusIcon } from "./issue-icons";
import { settleWrite } from "./project-dialog";

const FAILURE_DURATION_MS = 10_000;

/**
 * The latest failure message for each issue's property. Every message has its
 * own ID, because Sonner can remove a new one that reuses a dismissed ID.
 */
const failureToasts = new Map<string, string | number>();

interface MenuProps<T> {
  value: T;
  onChange: (value: T) => void;
  /** Shows that a change is being saved and prevents another. */
  pending?: boolean;
  /** Leaves the name to assistive technology and the tooltip. */
  iconOnly?: boolean;
  /** Names the issue in the accessible name, where several are on screen. */
  of?: string;
  className?: string;
}

interface IssueMenuProps {
  issue: Issue;
  /** Shows the value without a menu, as for issues in archived projects. */
  readOnly?: boolean;
  iconOnly?: boolean;
  className?: string;
}

/** Chooses a status. The parent keeps the value. */
export function StatusMenu(props: MenuProps<Status>) {
  return (
    <PropertyMenu
      {...props}
      property="Status"
      options={STATUSES}
      names={STATUS_NAMES}
      renderIcon={(status) => <StatusIcon status={status} />}
    />
  );
}

/** Chooses a priority. The parent keeps the value. */
export function PriorityMenu(props: MenuProps<Priority>) {
  return (
    <PropertyMenu
      {...props}
      property="Priority"
      options={PRIORITIES}
      names={PRIORITY_NAMES}
      renderIcon={(priority) => <PriorityIcon priority={priority} />}
    />
  );
}

/** An issue's status. Choosing another saves it straight away. */
export const IssueStatusMenu = memo(function IssueStatusMenu({
  issue,
  readOnly,
  ...props
}: IssueMenuProps) {
  const [pending, save] = useSaveProperty(issue, "status");
  if (readOnly) {
    return (
      <PropertyValue
        {...props}
        property="Status"
        name={STATUS_NAMES[issue.status]}
        icon={<StatusIcon status={issue.status} />}
      />
    );
  }
  return (
    <StatusMenu
      {...props}
      of={issueIdentifier(issue)}
      value={issue.status}
      pending={pending}
      onChange={(status) => save({ status })}
    />
  );
});

/** An issue's priority. Choosing another saves it straight away. */
export const IssuePriorityMenu = memo(function IssuePriorityMenu({
  issue,
  readOnly,
  ...props
}: IssueMenuProps) {
  const [pending, save] = useSaveProperty(issue, "priority");
  if (readOnly) {
    return (
      <PropertyValue
        {...props}
        property="Priority"
        name={PRIORITY_NAMES[issue.priority]}
        icon={<PriorityIcon priority={issue.priority} />}
      />
    );
  }
  return (
    <PriorityMenu
      {...props}
      of={issueIdentifier(issue)}
      value={issue.priority}
      pending={pending}
      onChange={(priority) => save({ priority })}
    />
  );
});

/**
 * Saves one property. The menu keeps the old value until the refreshed data
 * arrives, so a failed save never looks saved.
 */
function useSaveProperty(issue: Issue, property: "status" | "priority") {
  const [pending, startTransition] = useTransition();
  const toastKey = `${property}-${issue.id}`;

  function save(changes: { status: Status } | { priority: Priority }) {
    // An old Retry button must not undo this newer choice.
    const previous = failureToasts.get(toastKey);
    if (previous !== undefined) {
      failureToasts.delete(toastKey);
      toast.dismiss(previous);
    }
    startTransition(async () => {
      const result = await settleWrite(
        updateIssue({ id: issue.id, ...changes }),
      );
      if (result.ok) return;
      const id = toast.error(
        `The ${property} of ${issueIdentifier(issue)} was not saved`,
        {
          description: result.message,
          duration: FAILURE_DURATION_MS,
          // Trying again cannot help when the issue is gone or read-only.
          action:
            result.code === "not_available"
              ? undefined
              : { label: "Retry", onClick: () => save(changes) },
        },
      );
      failureToasts.set(toastKey, id);
    });
  }

  return [pending, save] as const;
}

function PropertyMenu<T extends string>({
  property,
  options,
  names,
  renderIcon,
  value,
  onChange,
  pending = false,
  iconOnly = false,
  of,
  className,
}: MenuProps<T> & {
  property: string;
  options: readonly T[];
  names: Record<T, string>;
  renderIcon: (value: T) => ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => setOpen(next && !pending)}
    >
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size={iconOnly ? "icon-sm" : "sm"}
          data-property={property}
          aria-label={`${property}${of ? ` of ${of}` : ""}: ${names[value]}`}
          // Unlike `disabled`, this keeps focus on the button.
          aria-disabled={pending}
          aria-busy={pending}
          title={`${property}: ${names[value]}`}
          className={cn(
            "font-normal",
            iconOnly ? "max-md:size-11" : "justify-start max-md:h-11",
            className,
          )}
        >
          {pending ? (
            <Loader2Icon className="animate-spin text-muted-foreground motion-reduce:animate-none" />
          ) : (
            renderIcon(value)
          )}
          {!iconOnly && names[value]}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => {
            if (next !== value) onChange(next as T);
          }}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option}
              value={option}
              className="max-md:min-h-11"
            >
              {renderIcon(option)}
              {names[option]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The same layout as the menu's button, without the button. */
function PropertyValue({
  property,
  name,
  icon,
  iconOnly,
  className,
}: {
  property: string;
  name: string;
  icon: ReactNode;
  iconOnly?: boolean;
  className?: string;
}) {
  return (
    <span
      title={`${property}: ${name}`}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5",
        iconOnly
          ? "size-7 justify-center max-md:size-11"
          : "h-7 px-2 max-md:h-11",
        className,
      )}
    >
      {icon}
      <span className="sr-only">{property}: </span>
      <span className={cn(iconOnly && "sr-only")}>{name}</span>
    </span>
  );
}
