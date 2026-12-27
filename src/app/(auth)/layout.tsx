import { isSupabaseConfigured } from "@/lib/supabase/env";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex flex-1 flex-col items-center bg-sidebar px-4 py-12 sm:justify-center">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <p className="text-center text-base font-semibold">Slate</p>
        <div className="flex flex-col gap-5 rounded-lg border bg-background p-6">
          {isSupabaseConfigured() ? (
            children
          ) : (
            <>
              <h1 className="text-xl font-semibold">Slate is not configured</h1>
              <p className="text-muted-foreground">
                Accounts are unavailable because this site is not connected to
                its database. If you run this site, add the Supabase settings
                listed in the README, then rebuild. Otherwise, contact the site
                owner.
              </p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
