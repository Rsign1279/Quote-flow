import { redirect } from "next/navigation";
import { supabaseConfigured } from "@/lib/supabase/config";
import { supabaseServer } from "@/lib/supabase/server";
import SignIn from "./SignIn";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (supabaseConfigured) {
    const sb = await supabaseServer();
    const { data: { user } } = await sb.auth.getUser();
    if (user) redirect("/app");
  }
  return (
    <main className="landing">
      <div className="landing-inner">
        <h1 className="logo">QuoteFollow</h1>
        <p className="tagline">Know who to call back today. Track which fence and deck estimates turn into jobs.</p>
        {supabaseConfigured && <><SignIn /><div className="divider"><span>or</span></div></>}
        <a href="/demo" className={`btn block big${supabaseConfigured ? "" : " primary"}`}>Try demo</a>
        <p className="hint center">The demo uses fictional customers and saves only in your browser.</p>
        {!supabaseConfigured && <p className="hint center">Owner sign-in isn&apos;t set up on this site yet.</p>}
      </div>
    </main>
  );
}
