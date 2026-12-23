/** False on a demo-only deployment (no Supabase env vars): the landing page and /demo still work, sign-in is hidden. */
export const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
