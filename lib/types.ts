export type Status = "open" | "won" | "lost";
export type Method = "email" | "text" | "call";

export interface Estimate {
  id: string;
  customer_name: string;
  project_name: string;
  amount_cents: number;
  sent_on: string; // YYYY-MM-DD
  customer_email: string | null;
  customer_phone: string | null;
  notes: string | null;
  next_follow_up_on: string | null;
  status: Status;
  closed_on: string | null;
  last_contacted_at: string | null;
  follow_up_count: number;
  created_at: string;
}

export interface FollowUp {
  id: string;
  estimate_id: string;
  method: Method;
  note: string | null;
  next_follow_up_on: string | null;
  contacted_at: string;
}

export interface EstimateInput {
  customer_name: string;
  project_name: string;
  amount_cents: number;
  sent_on: string;
  customer_email: string | null;
  customer_phone: string | null;
  notes: string | null;
  next_follow_up_on: string | null;
}

export interface Repo {
  mode: "live" | "demo";
  businessName: string;
  timezone: string;
  listEstimates(): Promise<Estimate[]>;
  createEstimate(input: EstimateInput): Promise<Estimate>;
  updateEstimate(id: string, input: EstimateInput): Promise<Estimate>;
  listFollowUps(estimateId: string): Promise<FollowUp[]>;
  logFollowUp(estimateId: string, method: Method, next: string | null, note: string | null): Promise<void>;
  /** Permanently removes the estimate and its follow-up history. */
  deleteEstimate(id: string): Promise<void>;
  setOutcome(estimateId: string, status: Status, closedOn: string | null): Promise<void>;
}
