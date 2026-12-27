"use client";

import {
  ArchiveIcon,
  ChevronRightIcon,
  CircleHelpIcon,
  InboxIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
} from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Project } from "@/lib/domain/types";
import { ariaKeyShortcuts } from "@/lib/shortcuts/shortcuts";
import { useIsApplePlatform } from "@/lib/shortcuts/use-shortcuts";
import { cn } from "@/lib/utils";

import { useKeepFocus } from "./empty-states";
import { useOverlays } from "./overlay-provider";
import { ThemeMenu, UserMenu } from "./user-menu";
import { useWorkspace } from "./workspace-context";

/** Workspace navigation. `onNavigate` runs when the user picks a view. */
export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { projects, activeProjects, currentProject, userEmail, updateView } =
    useWorkspace();
  const { openOverlay } = useOverlays();
  const isApple = useIsApplePlatform();
  const id = useId();
  const archivedProjects = projects.filter((project) => project.archivedAt);

  // Until the user decides, show the archived list only when viewing one.
  const [showArchived, setShowArchived] = useState<boolean | null>(null);
  const archivedOpen = showArchived ?? Boolean(currentProject?.archivedAt);

  // Search and filters stay, because they combine with the project.
  const show = (project: string | null) => {
    updateView({ project, issue: null });
    onNavigate?.();
  };

  const projectLink = (project: Project) => (
    <NavButton
      isCurrent={project.id === currentProject?.id}
      onClick={() => show(project.key)}
      title={project.name}
    >
      <span className="w-11 shrink-0 font-mono text-xs text-muted-foreground">
        {project.key}
      </span>
      <span className="truncate">{project.name}</span>
    </NavButton>
  );

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-toolbar shrink-0 flex-col justify-center px-4 max-md:pr-12">
        <span className="font-semibold">Slate</span>
        {userEmail && (
          <span
            className="truncate text-xs text-muted-foreground"
            title={userEmail}
          >
            {userEmail}
          </span>
        )}
      </header>

      <nav
        aria-label="Workspace"
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-2"
      >
        <NavButton isCurrent={!currentProject} onClick={() => show(null)}>
          <InboxIcon className="size-4 shrink-0 text-muted-foreground" />
          All issues
        </NavButton>

        <section aria-labelledby={`${id}-projects`}>
          <div className="mb-1 flex items-center justify-between pl-2">
            <h2
              id={`${id}-projects`}
              className="text-xs font-medium text-muted-foreground"
            >
              Projects
            </h2>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Create project"
              title="Create project"
              className="text-muted-foreground max-md:size-11"
              onClick={() => openOverlay({ type: "create-project" })}
            >
              <PlusIcon />
            </Button>
          </div>
          {activeProjects.length > 0 ? (
            <ul>
              {activeProjects.map((project) => (
                <li key={project.id} className="flex items-center gap-0.5">
                  {projectLink(project)}
                  <ProjectMenu project={project} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2 py-1 text-xs text-muted-foreground">
              No active projects
            </p>
          )}
        </section>

        {archivedProjects.length > 0 && (
          <section>
            <h2>
              <button
                type="button"
                aria-expanded={archivedOpen}
                aria-controls={`${id}-archived`}
                onClick={() => setShowArchived(!archivedOpen)}
                className="flex h-7 w-full items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground -outline-offset-2 hover:bg-accent max-md:h-11"
              >
                <ChevronRightIcon
                  className={cn("size-3", archivedOpen && "rotate-90")}
                />
                Archived
              </button>
            </h2>
            <ul id={`${id}-archived`} hidden={!archivedOpen}>
              {archivedProjects.map((project) => (
                <li key={project.id} className="flex">
                  {projectLink(project)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </nav>

      <footer className="flex shrink-0 items-center gap-1 border-t p-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          aria-keyshortcuts={ariaKeyShortcuts("help", isApple)}
          className="max-md:size-11"
          onClick={() => openOverlay({ type: "shortcut-help" })}
        >
          <CircleHelpIcon />
        </Button>
        <ThemeMenu />
        <UserMenu />
      </footer>
    </div>
  );
}

function NavButton({
  isCurrent,
  onClick,
  title,
  children,
}: {
  isCurrent: boolean;
  onClick: () => void;
  title?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-current={isCurrent ? "page" : undefined}
      title={title}
      onClick={onClick}
      className="flex h-8 w-full min-w-0 shrink-0 items-center gap-2 rounded-md px-2 text-left -outline-offset-2 hover:bg-accent aria-[current=page]:bg-selected aria-[current=page]:font-medium max-md:h-11 [li>&]:shrink"
    >
      {children}
    </button>
  );
}

function ProjectMenu({ project }: { project: Project }) {
  const { openOverlay } = useOverlays();
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Archiving the project removes this menu, which has just had focus back.
  useKeepFocus(triggerRef);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={triggerRef}
          variant="ghost"
          size="icon-sm"
          aria-label={`Actions for ${project.name}`}
          className="text-muted-foreground max-md:size-11"
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onSelect={() =>
            openOverlay({ type: "rename-project", projectId: project.id })
          }
        >
          <PencilIcon />
          Rename…
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onSelect={() =>
            openOverlay({ type: "archive-project", projectId: project.id })
          }
        >
          <ArchiveIcon />
          Archive…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
