import { NextResponse } from "next/server";
import { supabaseConfigured } from "@/lib/supabase/config";
import { supabaseServer } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (supabaseConfigured) {
    const sb = await supabaseServer();
    await sb.auth.signOut();
  }
  return NextResponse.redirect(new URL("/", request.url), { status: 303 });
}
