"use client";

import { MenuIcon } from "lucide-react";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

import { Sidebar } from "./sidebar";
import { useWorkspace } from "./workspace-context";

const DESKTOP = "(min-width: 48rem)";

/**
 * The sidebar beside the current view. On narrow screens the sidebar is a
 * sheet instead, opened by a `SidebarTrigger` anywhere in `children`.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { viewState } = useWorkspace();
  const [open, setOpen] = useState(false);

  // Creating a project from the sheet also navigates.
  const [lastProject, setLastProject] = useState(viewState.project);
  if (viewState.project !== lastProject) {
    setLastProject(viewState.project);
    setOpen(false);
  }

  // The trigger is hidden on wide screens, so do not strand an open sheet.
  useEffect(() => {
    if (!open) return;
    const query = window.matchMedia(DESKTOP);
    const onChange = () => {
      if (query.matches) setOpen(false);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [open]);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <div className="flex h-dvh overflow-hidden">
        <aside className="hidden w-sidebar shrink-0 border-r bg-sidebar md:block">
          <Sidebar />
        </aside>
        <main className="flex min-w-0 flex-1 flex-col">{children}</main>
      </div>
      <SheetContent side="left" size="sidebar" aria-describedby={undefined}>
        <SheetTitle className="sr-only">Navigation</SheetTitle>
        <Sidebar onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}

/** Opens the sidebar on narrow screens. Use inside `AppShell`. */
export function SidebarTrigger({
  className = "md:hidden",
  ...props
}: ComponentProps<typeof Button>) {
  return (
    <SheetTrigger asChild>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Open navigation"
        className={`max-md:size-11 ${className}`}
        {...props}
      >
        <MenuIcon />
      </Button>
    </SheetTrigger>
  );
}
