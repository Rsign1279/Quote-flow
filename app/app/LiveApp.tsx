"use client";
import { useMemo } from "react";
import QuoteApp from "@/components/QuoteApp";
import { liveRepo } from "@/lib/liveRepo";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function LiveApp({ business }: { business: { id: string; name: string; timezone: string } }) {
  const sb = useMemo(() => supabaseBrowser(), []);
  const repo = useMemo(() => liveRepo(sb, business), [sb, business]);
  return <QuoteApp repo={repo} onSignOut={async () => { await sb.auth.signOut(); window.location.assign("/"); }} />;
}
