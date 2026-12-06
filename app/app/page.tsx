import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import LiveApp from "./LiveApp";

export const dynamic = "force-dynamic";

export default async function AppPage() {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/");
  const { data: m } = await sb.from("business_members").select("business_id, businesses(id,name,timezone)").eq("user_id", user.id).limit(1).maybeSingle();
  const biz = m?.businesses as unknown as { id: string; name: string; timezone: string } | null;
  if (!biz) {
    return (
      <main className="landing"><div className="landing-inner card">
        <h1>Account not set up</h1>
        <p>You&apos;re signed in as {user.email}, but this account isn&apos;t linked to a business yet. Run the setup step in the README.</p>
        <form action="/auth/signout" method="post"><button className="btn block">Sign out</button></form>
      </div></main>
    );
  }
  return <LiveApp business={biz} />;
}
