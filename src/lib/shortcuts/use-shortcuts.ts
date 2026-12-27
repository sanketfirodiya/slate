"use client";

import { useEffect, useEffectEvent, useSyncExternalStore } from "react";

import {
  getShortcut,
  matchShortcut,
  SHORTCUTS,
  type ShortcutId,
} from "./shortcuts";

/** Return false when there is nothing to do, to keep the browser default. */
export type ShortcutHandler = () => void | false;

export type ShortcutHandlers = Partial<
  Record<
    {
      [Id in ShortcutId]: (typeof SHORTCUTS)[Id]["scope"] extends "overlay"
        ? never
        : Id;
    }[ShortcutId],
    ShortcutHandler
  >
>;

const EDITABLE =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"]';

/** Radix marks closing layers `closed` while they animate out. */
const OPEN_LAYER =
  ':is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"])[data-state="open"]';

const INTERACTIVE =
  'a[href], button, summary, [role="button"], [role="link"], [tabindex]:not([tabindex="-1"])';

export function isApplePlatform(): boolean {
  return /mac|iphone|ipad|ipod/i.test(navigator.platform);
}

const subscribeToNothing = () => () => {};

/** False during server rendering, then corrected after hydration. */
export function useIsApplePlatform(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    isApplePlatform,
    () => false,
  );
}

/**
 * Listens on the document and runs the matching handler. Mount it once: the
 * overlay provider does so for the workspace.
 */
export function useShortcuts(handlers: ShortcutHandlers): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    // Safari reports the key that ends a composition only as key code 229.
    if (event.isComposing || event.keyCode === 229) return;

    const id = matchShortcut(event, isApplePlatform());
    if (!id || id === "close") return;

    if (getShortcut(id).scope !== "global") {
      const target = event.composedPath()[0];
      if (target instanceof Element) {
        if (target.closest(EDITABLE)) return;
        // Enter belongs to whichever control has focus.
        if (id === "open" && target.closest(INTERACTIVE)) return;
      }
      if (document.querySelector(OPEN_LAYER)) return;
    }

    const handler = handlers[id];
    if (handler && handler() !== false) event.preventDefault();
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);
}
