"use client";

import { CheckIcon, Loader2Icon, PlusIcon, TagIcon } from "lucide-react";
import { useState, useTransition } from "react";

import { FormMessage } from "@/components/auth/resend-form";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { createLabel } from "@/lib/actions/labels";
import type { ActionResult } from "@/lib/data/result";
import { LABEL_COLORS, type Label } from "@/lib/domain/types";
import { createLabelSchema, getFieldErrors } from "@/lib/domain/validation";
import { cn } from "@/lib/utils";

import { LabelBadge } from "./issue-icons";
import { settleWrite } from "./project-dialog";
import { useWorkspace } from "./workspace-context";

/**
 * Shows the chosen labels and a menu to change them or create a new one. The
 * parent keeps the choice; if it saves each change, it returns the result.
 */
export function LabelPicker({
  selectedIds,
  onToggle,
}: {
  selectedIds: string[];
  onToggle: (labelId: string, selected: boolean) => void | Promise<ActionResult>;
}) {
  const { labels } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  // Kept here, so that a save that fails after the menu closes is still seen.
  const [error, setError] = useState<string | null>(null);

  const name = search.trim();
  const matches = labels.filter((label) =>
    label.name.toLowerCase().includes(name.toLowerCase()),
  );
  const canCreate =
    name !== "" &&
    !labels.some((label) => label.name.toLowerCase() === name.toLowerCase());

  async function toggle(labelId: string, selected: boolean) {
    setError(null);
    const result = await onToggle(labelId, selected);
    if (result && !result.ok) setError(result.message);
  }

  async function create() {
    setError(null);
    const input = {
      name,
      // Takes the colors in turn, so that neighbouring labels differ.
      color: LABEL_COLORS[labels.length % LABEL_COLORS.length],
    };
    const parsed = createLabelSchema.safeParse(input);
    if (!parsed.success) {
      setError(getFieldErrors(parsed.error).name ?? "Choose a different name");
      return;
    }
    const result = await settleWrite(createLabel(input));
    if (!result.ok) {
      setError(result.fieldErrors?.name ?? result.message);
      return;
    }
    setSearch("");
    await toggle(result.data.id, true);
  }

  const message = error && <FormMessage tone="error">{error}</FormMessage>;

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <SelectedLabels labels={labels} selectedIds={selectedIds} />
        {/* Modal, or the list could not be scrolled inside a dialog. */}
        <Popover
          modal
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (next) setError(null);
            else if (!error) setSearch("");
          }}
        >
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="font-normal text-muted-foreground max-md:h-11"
            >
              <TagIcon />
              {selectedIds.length > 0 ? "Edit labels" : "Add labels"}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" aria-label="Labels" className="w-64 p-0">
            <Command shouldFilter={false} label="Labels">
              <CommandInput
                placeholder="Find or create a label"
                value={search}
                onValueChange={(value) => {
                  setSearch(value);
                  setError(null);
                }}
              />
              {message && <div className="p-2 pb-0">{message}</div>}
              <CommandList className="max-h-60" label="Labels">
                <CommandGroup>
                  {matches.map((label) => (
                    <LabelOption
                      key={label.id}
                      label={label}
                      selected={selectedIds.includes(label.id)}
                      onToggle={toggle}
                    />
                  ))}
                  {canCreate && <CreateOption name={name} onCreate={create} />}
                </CommandGroup>
                {labels.length === 0 && !canCreate && (
                  <p className="px-3 pb-3 text-muted-foreground">
                    No labels yet. Type a name to create one.
                  </p>
                )}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>
      {!open && message}
    </div>
  );
}

function SelectedLabels({
  labels,
  selectedIds,
}: {
  labels: Label[];
  selectedIds: string[];
}) {
  const selected = labels.filter((label) => selectedIds.includes(label.id));
  if (selected.length === 0) return null;
  return (
    <ul aria-label="Labels" className="contents">
      {selected.map((label) => (
        <li key={label.id} className="flex min-w-0">
          <LabelBadge label={label} />
        </li>
      ))}
    </ul>
  );
}

function LabelOption({
  label,
  selected,
  onToggle,
}: {
  label: Label;
  selected: boolean;
  onToggle: (labelId: string, selected: boolean) => Promise<void>;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <CommandItem
      value={label.id}
      // `aria-selected` marks the highlighted option, not the chosen ones.
      aria-checked={selected}
      aria-busy={pending}
      className="max-md:min-h-11"
      onSelect={() => {
        if (!pending) startTransition(() => onToggle(label.id, !selected));
      }}
    >
      {pending ? (
        <Spinner />
      ) : (
        <CheckIcon className={cn(!selected && "invisible")} />
      )}
      <LabelBadge label={label} />
    </CommandItem>
  );
}

function CreateOption({
  name,
  onCreate,
}: {
  name: string;
  onCreate: () => Promise<void>;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <CommandItem
      value="create"
      aria-busy={pending}
      className="max-md:min-h-11"
      onSelect={() => {
        if (!pending) startTransition(onCreate);
      }}
    >
      {pending ? <Spinner /> : <PlusIcon />}
      <span className="min-w-0 break-words">Create label “{name}”</span>
    </CommandItem>
  );
}

function Spinner() {
  return (
    <Loader2Icon className="animate-spin motion-reduce:animate-none" />
  );
}
