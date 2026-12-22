import type { Estimate, EstimateInput } from "./types";

/** Today's calendar date (YYYY-MM-DD) in the given IANA timezone. */
export function todayIn(tz: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s < "1900-01-01" || s > "2999-12-31") return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Pure calendar arithmetic on YYYY-MM-DD strings (no timezone drift). */
export function addDays(date: string, days: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}

/** Parse a user-typed dollar amount into integer cents. Returns null if invalid. */
export function parseDollarsToCents(raw: string): number | null {
  let s = raw.trim().replace(/^\$\s*/, "");
  // Commas allowed only as thousands separators (e.g. 4,500 or 12,500.00).
  if (s.includes(",")) {
    if (!/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) return null;
    s = s.replace(/,/g, "");
  }
  if (/^\d+\.$/.test(s)) s = s.slice(0, -1);
  if (/^\.\d{1,2}$/.test(s)) s = "0" + s;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  if (whole.length > 9) return null;
  const cents = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  return cents > 0 ? cents : null;
}

export function formatCents(cents: number, opts: { whole?: boolean } = {}): string {
  const whole = opts.whole ?? cents % 100 === 0;
  return (cents / 100).toLocaleString("en-US", {
    style: "currency", currency: "USD",
    minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2,
  });
}

export function formatDate(date: string | null): string {
  if (!date) return "—";
  return new Date(date + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function formatDateTime(iso: string, tz: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz });
}

/** Trim, including zero-width and other invisible characters. */
export function clean(s: string): string {
  return s.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim();
}

export function firstName(full: string): string {
  return full.trim().split(/\s+/)[0] ?? "";
}

/** Default check-in text. The wording changes with each logged follow-up so a customer never gets the same message twice in a row. */
export function draftMessage(e: Pick<Estimate, "customer_name" | "project_name"> & { follow_up_count?: number }): string {
  const hi = `Hi ${firstName(e.customer_name)},`, project = e.project_name.trim(), n = e.follow_up_count ?? 0;
  if (n === 0) return `${hi} just checking in on the estimate for your ${project}. Happy to answer any questions or talk through the options. Are you still considering the project?`;
  if (n === 1) return `${hi} following up on the estimate for your ${project}. Is there anything you'd like me to explain or change? If the timing isn't right, just let me know.`;
  return `${hi} I don't want to keep nudging you about the estimate for your ${project}. Should I keep it open, or close it out for now? Either is fine, and you can always reach out later.`;
}

/** Opens the phone's text app with the message filled in. The "?&body=" form works on both iOS and Android. */
export function smsLink(phone: string, body: string): string {
  return `sms:${phone.replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(body)}`;
}

/** Opens the default email app with recipient, subject and message filled in. */
export function mailLink(email: string, projectName: string, body: string): string {
  const to = encodeURIComponent(email).replace(/%40/g, "@");
  return `mailto:${to}?subject=${encodeURIComponent(`Your ${projectName.trim()} estimate`)}&body=${encodeURIComponent(body.replace(/\r?\n/g, "\r\n"))}`;
}

/** Open estimates with a follow-up due today or earlier; oldest due first. */
export function todayQueue(list: Estimate[], today: string): Estimate[] {
  return list
    .filter((e) => e.status === "open" && e.next_follow_up_on !== null && e.next_follow_up_on <= today)
    .sort((a, b) => (a.next_follow_up_on! < b.next_follow_up_on! ? -1 : a.next_follow_up_on! > b.next_follow_up_on! ? 1 : a.sent_on.localeCompare(b.sent_on)));
}

export function dashboard(list: Estimate[], today: string) {
  const open = list.filter((e) => e.status === "open");
  const month = today.slice(0, 7);
  const wonAfter = list.filter((e) => e.status === "won" && e.closed_on?.slice(0, 7) === month && e.follow_up_count > 0);
  const sum = (xs: Estimate[]) => xs.reduce((s, e) => s + e.amount_cents, 0);
  return { openCount: open.length, openCents: sum(open), wonAfterCount: wonAfter.length, wonAfterCents: sum(wonAfter) };
}

export type FormValues = {
  customer_name: string; project_name: string; amount: string; sent_on: string;
  customer_email: string; customer_phone: string; notes: string; next_follow_up_on: string;
};

export function validateEstimate(v: FormValues): { errors: Partial<Record<keyof FormValues, string>>; input?: EstimateInput } {
  const errors: Partial<Record<keyof FormValues, string>> = {};
  const name = clean(v.customer_name), project = clean(v.project_name);
  if (!name) errors.customer_name = "Customer name is required.";
  else if ([...name].length > 120) errors.customer_name = "Keep it under 120 characters.";
  if (!project) errors.project_name = "Project name is required.";
  else if ([...project].length > 120) errors.project_name = "Keep it under 120 characters.";
  const cents = parseDollarsToCents(v.amount);
  if (!v.amount.trim()) errors.amount = "Amount is required.";
  else if (cents === null) errors.amount = "Enter a dollar amount like 4500 or 4,500.00.";
  if (!v.sent_on) errors.sent_on = "Date sent is required.";
  else if (!isValidDate(v.sent_on)) errors.sent_on = "Enter a valid date.";
  const email = v.customer_email.trim();
  if (email && (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) errors.customer_email = "That email doesn't look right.";
  const phone = v.customer_phone.trim();
  if (phone && (phone.length > 40 || !/^\+?[0-9().\-\s]*\d[0-9().\-\s]*$/.test(phone))) errors.customer_phone = "Use digits, spaces, ( ) - + only.";
  if (v.notes.length > 2000) errors.notes = "Notes are limited to 2000 characters.";
  if (v.next_follow_up_on && !isValidDate(v.next_follow_up_on)) errors.next_follow_up_on = "Enter a valid date or clear it.";
  else if (v.next_follow_up_on && isValidDate(v.sent_on) && v.next_follow_up_on < v.sent_on) errors.next_follow_up_on = "Follow-up can't be before the date sent.";
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    input: {
      customer_name: name, project_name: project, amount_cents: cents!, sent_on: v.sent_on,
      customer_email: email || null, customer_phone: phone || null, notes: v.notes.trim() || null,
      next_follow_up_on: v.next_follow_up_on || null,
    },
  };
}
