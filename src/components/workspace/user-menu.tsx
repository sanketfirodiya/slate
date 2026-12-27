"use client";

import { LogOutIcon, SearchIcon, SunMoonIcon, UserIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useRef } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOut } from "@/lib/auth/actions";
import { ariaKeyShortcuts } from "@/lib/shortcuts/shortcuts";
import { useIsApplePlatform } from "@/lib/shortcuts/use-shortcuts";

import { useOverlays } from "./overlay-provider";
import { ShortcutHint } from "./shortcut-hint";
import { useWorkspace } from "./workspace-context";

const THEMES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

export function ThemeMenu() {
  const { theme, setTheme } = useTheme();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Theme"
          title="Theme"
          className="max-md:size-11"
        >
          <SunMoonIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          {THEMES.map(({ value, label }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function UserMenu() {
  const { userEmail } = useWorkspace();
  const { openOverlay } = useOverlays();
  const isApple = useIsApplePlatform();
  const isSigningOut = useRef(false);

  async function handleSignOut() {
    if (isSigningOut.current) return;
    isSigningOut.current = true;
    const result = await signOut().catch(() => ({
      ok: false as const,
      message:
        "Slate could not be reached, so you may still be signed in. Check your connection and try again.",
    }));
    if (result.ok) {
      // A full page load clears workspace data from memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/sign-in");
      return;
    }
    isSigningOut.current = false;
    toast.error(result.message);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Account"
          title="Account"
          className="max-md:size-11"
        >
          <UserIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {userEmail && (
          <DropdownMenuLabel className="truncate">{userEmail}</DropdownMenuLabel>
        )}
        <DropdownMenuItem
          aria-keyshortcuts={ariaKeyShortcuts("palette", isApple)}
          onSelect={() => openOverlay({ type: "command-palette" })}
        >
          <SearchIcon />
          Command palette
          <ShortcutHint id="palette" />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={handleSignOut}>
          <LogOutIcon />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
