"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getShortcut,
  SHORTCUT_IDS,
  shortcutKeys,
  type ShortcutId,
} from "@/lib/shortcuts/shortcuts";
import { useIsApplePlatform } from "@/lib/shortcuts/use-shortcuts";

import { useOverlay } from "./overlay-provider";
import { ShortcutHint } from "./shortcut-hint";

const isListOnly = (id: ShortcutId) => getShortcut(id).scope === "list";

const SECTIONS = [
  { title: "General", ids: SHORTCUT_IDS.filter((id) => !isListOnly(id)) },
  { title: "List view", ids: SHORTCUT_IDS.filter(isListOnly) },
];

export function ShortcutHelp() {
  const { open, onOpenChange, onCloseAutoFocus } = useOverlay("shortcut-help");
  const isApple = useIsApplePlatform();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Single-key shortcuts are off while you type or have a dialog or
            menu open.
          </DialogDescription>
        </DialogHeader>
        {SECTIONS.map(({ title, ids }) => (
          <section key={title}>
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">
              {title}
            </h3>
            <dl>
              {ids.map((id) => (
                <div key={id} className="flex items-center gap-4 py-1 text-sm">
                  <dt>{getShortcut(id).label}</dt>
                  <dd className="ml-auto">
                    <span className="sr-only">
                      {shortcutKeys(id, isApple).join(" ").replace("⌘", "Command")}
                    </span>
                    <ShortcutHint id={id} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </DialogContent>
    </Dialog>
  );
}
