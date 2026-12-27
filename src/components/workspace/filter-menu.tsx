"use client";

import { ListFilterIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  PRIORITIES,
  PRIORITY_NAMES,
  STATUS_NAMES,
  STATUSES,
} from "@/lib/domain/types";
import { togglePriority, toggleStatus } from "@/lib/domain/view-state";

import { PriorityIcon, StatusIcon } from "./issue-icons";
import { useWorkspace } from "./workspace-context";

/** Status and priority filters. The menu stays open to choose several. */
export function FilterMenu({ className }: { className?: string }) {
  const { viewState, updateView } = useWorkspace();
  const { statuses, priorities } = viewState;
  const count = statuses.length + priorities.length;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          aria-label={count > 0 ? `Filter, ${count} active` : "Filter"}
          className={className}
        >
          <ListFilterIcon />
          Filter
          {count > 0 && (
            <span className="min-w-5 rounded-sm bg-primary px-1 text-xs leading-5 text-primary-foreground">
              {count}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuGroup aria-label="Status">
          <DropdownMenuLabel>Status</DropdownMenuLabel>
          {STATUSES.map((status) => (
            <DropdownMenuCheckboxItem
              key={status}
              className="max-md:min-h-11"
              checked={statuses.includes(status)}
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={() =>
                updateView((current) => toggleStatus(current, status))
              }
            >
              <StatusIcon status={status} />
              {STATUS_NAMES[status]}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup aria-label="Priority">
          <DropdownMenuLabel>Priority</DropdownMenuLabel>
          {PRIORITIES.map((priority) => (
            <DropdownMenuCheckboxItem
              key={priority}
              className="max-md:min-h-11"
              checked={priorities.includes(priority)}
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={() =>
                updateView((current) => togglePriority(current, priority))
              }
            >
              <PriorityIcon priority={priority} />
              {PRIORITY_NAMES[priority]}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
