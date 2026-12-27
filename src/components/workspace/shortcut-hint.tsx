"use client";

import { shortcutKeys, type ShortcutId } from "@/lib/shortcuts/shortcuts";
import { useIsApplePlatform } from "@/lib/shortcuts/use-shortcuts";
import { cn } from "@/lib/utils";

/**
 * A shortcut's keys for the user's platform. Hidden from assistive technology
 * so it does not become part of a button's or menu item's name; put
 * `ariaKeyShortcuts()` on the control instead.
 */
export function ShortcutHint({
  id,
  className,
}: {
  id: ShortcutId;
  className?: string;
}) {
  const keys = shortcutKeys(id, useIsApplePlatform());

  return (
    <span
      aria-hidden="true"
      data-slot="shortcut-hint"
      className={cn("ml-auto inline-flex shrink-0 gap-0.5", className)}
    >
      {keys.map((key) => (
        <kbd
          key={key}
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-sm border bg-background px-1 font-sans text-xs text-muted-foreground"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}
