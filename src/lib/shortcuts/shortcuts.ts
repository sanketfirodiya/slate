// The only definition of Slate's keyboard shortcuts. The listener, menus,
// palette and help dialog all read from this map.

/**
 * Where a shortcut applies:
 * - `global`: everywhere, including text fields and open dialogs
 * - `workspace`: outside text fields, with no dialog or menu open
 * - `list`: as `workspace`, and only in the list view
 * - `overlay`: in an open dialog, menu or palette. Radix handles these keys,
 *   so the listener never dispatches them.
 */
export type ShortcutScope = "global" | "workspace" | "list" | "overlay";

export interface Shortcut {
  /** Compared with `event.key`, so symbols follow the keyboard layout. */
  key: string;
  /** Needs Cmd on Apple platforms and Ctrl elsewhere. */
  mod?: boolean;
  /** Keeps firing while the key is held down. */
  repeat?: boolean;
  label: string;
  scope: ShortcutScope;
}

export const SHORTCUTS = {
  palette: {
    key: "k",
    mod: true,
    label: "Open command palette",
    scope: "global",
  },
  create: { key: "c", label: "Create issue", scope: "workspace" },
  search: { key: "/", label: "Search issues", scope: "workspace" },
  help: { key: "?", label: "Show keyboard shortcuts", scope: "workspace" },
  next: { key: "j", repeat: true, label: "Select next issue", scope: "list" },
  previous: {
    key: "k",
    repeat: true,
    label: "Select previous issue",
    scope: "list",
  },
  open: { key: "Enter", label: "Open selected issue", scope: "list" },
  close: {
    key: "Escape",
    label: "Close the top dialog or menu",
    scope: "overlay",
  },
} as const satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;

export const SHORTCUT_IDS = Object.keys(SHORTCUTS) as ShortcutId[];

export function getShortcut(id: ShortcutId): Shortcut {
  return SHORTCUTS[id];
}

type KeyPress = Pick<
  KeyboardEvent,
  "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "repeat"
>;

/** The shortcut a key press stands for, whatever currently has focus. */
export function matchShortcut(
  event: KeyPress,
  isApple: boolean,
): ShortcutId | null {
  if (event.altKey) return null;
  const mod = isApple ? event.metaKey : event.ctrlKey;
  const otherMod = isApple ? event.ctrlKey : event.metaKey;
  if (otherMod) return null;

  // Lower-casing keeps letters working with Caps Lock on.
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  // Some layouts need Shift to type a symbol, but Shift+C is not C.
  const isSymbol = key.length === 1 && !/[a-z]/.test(key);
  if (event.shiftKey && !isSymbol) return null;

  const id = SHORTCUT_IDS.find((candidate) => {
    const shortcut = getShortcut(candidate);
    return (
      shortcut.scope !== "overlay" &&
      shortcut.key === key &&
      Boolean(shortcut.mod) === mod
    );
  });
  if (!id || (event.repeat && !getShortcut(id).repeat)) return null;
  return id;
}

const KEY_NAMES: Record<string, string> = { Escape: "Esc" };

/** The keys to show, one per key cap, such as `["⌘", "K"]`. */
export function shortcutKeys(id: ShortcutId, isApple: boolean): string[] {
  const { key, mod } = getShortcut(id);
  const name = KEY_NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key);
  return mod ? [isApple ? "⌘" : "Ctrl", name] : [name];
}

/** The value for `aria-keyshortcuts`, such as `Meta+K`. */
export function ariaKeyShortcuts(id: ShortcutId, isApple: boolean): string {
  const { key, mod } = getShortcut(id);
  const name = key.length === 1 ? key.toUpperCase() : key;
  return mod ? `${isApple ? "Meta" : "Control"}+${name}` : name;
}
