"use client";

import { XIcon } from "lucide-react";
import { useRef } from "react";

import { Button } from "@/components/ui/button";
import { PRIORITY_NAMES, STATUS_NAMES } from "@/lib/domain/types";
import {
  clearFilters,
  hasActiveFilters,
  togglePriority,
  toggleStatus,
  type ViewState,
} from "@/lib/domain/view-state";

import { useKeepFocus } from "./empty-states";
import { useWorkspace } from "./workspace-context";

/** The search and filters in effect, each with a way to remove it. */
export function ActiveFilters() {
  const { viewState } = useWorkspace();
  return hasActiveFilters(viewState) ? <FilterBar /> : null;
}

function FilterBar() {
  const { viewState, updateView } = useWorkspace();
  const { q, statuses, priorities } = viewState;
  const ref = useRef<HTMLDivElement>(null);
  useKeepFocus(ref);

  const chips: {
    name: string;
    value: string;
    remove: (current: ViewState) => ViewState;
  }[] = [
    ...(q.trim()
      ? [
          {
            name: "Search",
            value: q.trim(),
            remove: (current: ViewState) => ({ ...current, q: "" }),
          },
        ]
      : []),
    ...statuses.map((status) => ({
      name: "Status",
      value: STATUS_NAMES[status],
      remove: (current: ViewState) => toggleStatus(current, status),
    })),
    ...priorities.map((priority) => ({
      name: "Priority",
      value: PRIORITY_NAMES[priority],
      remove: (current: ViewState) => togglePriority(current, priority),
    })),
  ];

  return (
    <div
      ref={ref}
      role="group"
      aria-label="Active filters"
      className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-4 py-1.5"
    >
      {chips.map(({ name, value, remove }) => (
        <Button
          key={`${name}:${name === "Search" ? "" : value}`}
          variant="secondary"
          size="xs"
          aria-label={`Remove filter ${name}: ${value}`}
          className="max-w-full max-md:h-11"
          onClick={(event) => {
            // This chip is about to go. The last one leaves it to the bar.
            const { nextElementSibling, previousElementSibling } =
              event.currentTarget;
            const neighbour =
              chips.length > 1 && (previousElementSibling ?? nextElementSibling);
            if (neighbour instanceof HTMLElement) neighbour.focus();
            updateView(remove);
          }}
        >
          <span className="text-muted-foreground">{name}:</span>
          <span className="max-w-60 truncate">{value}</span>
          <XIcon />
        </Button>
      ))}
      <Button
        variant="link"
        size="xs"
        className="max-md:h-11"
        onClick={() => updateView(clearFilters)}
      >
        Clear all
      </Button>
    </div>
  );
}
