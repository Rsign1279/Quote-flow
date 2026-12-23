import { addDays, todayIn } from "./logic";
import type { Estimate, EstimateInput, FollowUp, Method, Repo, Status } from "./types";

// Demo data lives only in this browser's localStorage under its own key.
// It never touches Supabase, so it can't mix with the owner's real records.
const KEY = "quotefollow-demo-v1";
const TZ = "America/Chicago";

interface DemoState { estimates: Estimate[]; followUps: FollowUp[] }

function uid() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
}

export function seedDemo(today = todayIn(TZ)): DemoState {
  const mk = (n: number, customer: string, project: string, dollars: number, sentAgo: number, nextIn: number | null,
    extra: Partial<Estimate> = {}): Estimate => ({
    id: `demo-${n}`, customer_name: customer, project_name: project, amount_cents: dollars * 100,
    sent_on: addDays(today, -sentAgo), customer_email: null, customer_phone: null, notes: null,
    next_follow_up_on: nextIn === null ? null : addDays(today, nextIn), status: "open", closed_on: null,
    last_contacted_at: null, follow_up_count: 0, created_at: new Date(Date.now() - sentAgo * 86400000).toISOString(), ...extra,
  });
  const contacted = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400000).toISOString();
  const estimates: Estimate[] = [
    mk(1, "Dana Whitfield", "cedar privacy fence", 6850, 12, -6, { customer_email: "dana@example.com", last_contacted_at: contacted(5), follow_up_count: 1, notes: "Wants to compare stain colors." }),
    mk(2, "Marcus Ortega", "backyard composite deck", 18400, 5, -2, { customer_phone: "(555) 010-2233" }),
    mk(3, "Priya Nair", "aluminum pool fence", 9200, 3, 0, { customer_email: "priya@example.com" }),
    mk(4, "Tom Becker", "deck stain and repair", 2150, 1, 2),
    mk(5, "Lena Kowalski", "front yard picket fence", 3900, 20, null, { status: "won", closed_on: addDays(today, -1), last_contacted_at: contacted(4), follow_up_count: 2 }),
    mk(6, "Sam Okafor", "pergola and deck", 14250, 30, null, { status: "lost", closed_on: addDays(today, -8) }),
  ];
  const followUps: FollowUp[] = [
    { id: uid(), estimate_id: "demo-1", method: "email", note: "Sent stain samples link.", next_follow_up_on: addDays(today, -6), contacted_at: contacted(5) },
    { id: uid(), estimate_id: "demo-5", method: "call", note: "Left voicemail.", next_follow_up_on: addDays(today, -3), contacted_at: contacted(6) },
    { id: uid(), estimate_id: "demo-5", method: "text", note: "Ready to go — booked for next week.", next_follow_up_on: null, contacted_at: contacted(4) },
  ];
  return { estimates, followUps };
}

function load(): DemoState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as DemoState;
  } catch { /* ignore */ }
  const s = seedDemo();
  save(s);
  return s;
}
function save(s: DemoState) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

export function resetDemo() {
  save(seedDemo());
}

export function demoRepo(): Repo {
  return {
    mode: "demo",
    businessName: "Demo Fence & Deck",
    timezone: TZ,
    async listEstimates() {
      return [...load().estimates].sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async createEstimate(input: EstimateInput) {
      const s = load();
      const e: Estimate = { ...input, id: uid(), status: "open", closed_on: null, last_contacted_at: null, follow_up_count: 0, created_at: new Date().toISOString() };
      s.estimates.push(e); save(s); return e;
    },
    async updateEstimate(id: string, input: EstimateInput) {
      const s = load();
      const e = s.estimates.find((x) => x.id === id);
      if (!e) throw new Error("Estimate not found");
      Object.assign(e, input); save(s); return e;
    },
    async deleteEstimate(id: string) {
      const s = load();
      if (!s.estimates.some((x) => x.id === id)) throw new Error("Estimate not found");
      s.estimates = s.estimates.filter((x) => x.id !== id);
      s.followUps = s.followUps.filter((f) => f.estimate_id !== id);
      save(s);
    },
    async listFollowUps(estimateId: string) {
      return load().followUps.filter((f) => f.estimate_id === estimateId).sort((a, b) => b.contacted_at.localeCompare(a.contacted_at));
    },
    async logFollowUp(estimateId: string, method: Method, next: string | null, note: string | null) {
      const s = load();
      const e = s.estimates.find((x) => x.id === estimateId);
      if (!e) throw new Error("Estimate not found");
      if (e.status !== "open") throw new Error("Only open estimates can get follow-ups");
      const f: FollowUp = { id: uid(), estimate_id: estimateId, method, note: note?.trim() || null, next_follow_up_on: next, contacted_at: new Date().toISOString() };
      s.followUps.push(f);
      e.next_follow_up_on = next; e.last_contacted_at = f.contacted_at; e.follow_up_count += 1;
      save(s);
    },
    async setOutcome(estimateId: string, status: Status, closedOn: string | null) {
      const s = load();
      const e = s.estimates.find((x) => x.id === estimateId);
      if (!e) throw new Error("Estimate not found");
      e.status = status;
      if (status === "open") { e.closed_on = null; e.next_follow_up_on = closedOn; } else e.closed_on = closedOn;
      save(s);
    },
  };
}
