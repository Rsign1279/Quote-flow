import type { SupabaseClient } from "@supabase/supabase-js";
import type { Estimate, EstimateInput, FollowUp, Method, Repo, Status } from "./types";

const COLS = "id,customer_name,project_name,amount_cents,sent_on,customer_email,customer_phone,notes,next_follow_up_on,status,closed_on,last_contacted_at,follow_up_count,created_at";

function fail(error: { message: string } | null, fallback: string): never {
  throw new Error(error?.message || fallback);
}

export function liveRepo(sb: SupabaseClient, business: { id: string; name: string; timezone: string }): Repo {
  return {
    mode: "live",
    businessName: business.name,
    timezone: business.timezone,
    async listEstimates() {
      const { data, error } = await sb.from("estimates").select(COLS).eq("business_id", business.id).order("created_at", { ascending: false });
      if (error) fail(error, "Could not load estimates");
      return (data ?? []) as Estimate[];
    },
    async createEstimate(input: EstimateInput) {
      const { data, error } = await sb.from("estimates").insert({ ...input, business_id: business.id }).select(COLS).single();
      if (error || !data) fail(error, "Could not save estimate");
      return data as Estimate;
    },
    async updateEstimate(id: string, input: EstimateInput) {
      const { data, error } = await sb.from("estimates").update(input).eq("id", id).select(COLS).single();
      if (error || !data) fail(error, "Could not save changes");
      return data as Estimate;
    },
    async deleteEstimate(id: string) {
      // follow_ups rows go with it (on delete cascade). .single() turns "no row deleted" into an error.
      const { data, error } = await sb.from("estimates").delete().eq("id", id).select("id").single();
      if (error || !data) fail(error, "Could not delete estimate");
    },
    async listFollowUps(estimateId: string) {
      const { data, error } = await sb.from("follow_ups").select("id,estimate_id,method,note,next_follow_up_on,contacted_at")
        .eq("estimate_id", estimateId).order("contacted_at", { ascending: false });
      if (error) fail(error, "Could not load history");
      return (data ?? []) as FollowUp[];
    },
    async logFollowUp(estimateId: string, method: Method, next: string | null, note: string | null) {
      const { error } = await sb.rpc("log_follow_up", { p_estimate_id: estimateId, p_method: method, p_next_follow_up_on: next, p_note: note });
      if (error) fail(error, "Could not log follow-up");
    },
    async setOutcome(estimateId: string, status: Status, closedOn: string | null) {
      const patch = status === "open" ? { status, closed_on: null, next_follow_up_on: closedOn } : { status, closed_on: closedOn };
      const { data, error } = await sb.from("estimates").update(patch).eq("id", estimateId).select("id").single();
      if (error || !data) fail(error, "Could not update status");
    },
  };
}
