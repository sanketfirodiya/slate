import "server-only";

export type SupabaseEnv = { url: string; key: string };

function parseHttpUrl(value: string | undefined): URL | null {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === "https:" || url.protocol === "http:" ? url : null;
}

/**
 * The public Supabase settings, or null when Slate is not configured. Only the
 * public key is ever read: row-level security depends on it.
 *
 * Next.js replaces NEXT_PUBLIC_ variables at build time only when they are
 * written out in full, so do not look them up dynamically.
 */
export function getSupabaseEnv(): SupabaseEnv | null {
  const url = parseHttpUrl(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim());
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  return url && key ? { url: url.origin, key } : null;
}

/** For the "Slate is not configured" notice. */
export function isSupabaseConfigured(): boolean {
  return getSupabaseEnv() !== null;
}

/** The app's public origin, when set. Used only for links in emails. */
export function getSiteOrigin(): string | null {
  return parseHttpUrl(process.env.NEXT_PUBLIC_SITE_URL?.trim())?.origin ?? null;
}
