import { Skeleton } from "@/components/ui/skeleton";

const rows = (count: number) => Array.from({ length: count }, (_, i) => i);

/** The workspace's outline, shown while its data loads. */
export function WorkspaceSkeleton() {
  return (
    <div role="status" className="flex h-dvh overflow-hidden">
      <span className="sr-only">Loading your workspace…</span>
      <div
        aria-hidden="true"
        className="hidden w-sidebar shrink-0 flex-col gap-3 border-r bg-sidebar p-4 md:flex"
      >
        <Skeleton className="mb-4 h-4 w-20" />
        {rows(5).map((row) => (
          <Skeleton key={row} className="h-4" />
        ))}
      </div>
      <div aria-hidden="true" className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-toolbar shrink-0 items-center justify-between gap-4 border-b px-4">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-7 w-40" />
        </div>
        {rows(8).map((row) => (
          <div
            key={row}
            className="flex h-row-touch shrink-0 items-center gap-4 border-b px-4 md:h-row"
          >
            <Skeleton className="h-4 w-14" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
