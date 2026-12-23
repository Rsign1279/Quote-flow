// Run with: npm test  (uses Node's built-in TS type stripping)
import test from "node:test";
import assert from "node:assert/strict";
import { addDays, parseDollarsToCents, todayIn, todayQueue, dashboard, draftMessage, smsLink, mailLink, validateEstimate, isValidDate } from "../lib/logic.ts";

test("money parsing to integer cents", () => {
  assert.equal(parseDollarsToCents("4500"), 450000);
  assert.equal(parseDollarsToCents("$4,500.5"), 450050);
  assert.equal(parseDollarsToCents("0.1"), 10);
  assert.equal(parseDollarsToCents("19.99"), 1999);
  for (const bad of ["", "0", "-5", "1.234", "abc", "1e5", "1234567890"]) assert.equal(parseDollarsToCents(bad), null, bad);
});

test("calendar math and timezone", () => {
  assert.equal(addDays("2026-02-27", 3), "2026-03-02");
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  // 03:00 UTC on Dec 7 is still Dec 6 in Chicago
  assert.equal(todayIn("America/Chicago", new Date("2026-12-07T03:00:00Z")), "2026-12-06");
  assert.ok(isValidDate("2026-02-28") && !isValidDate("2026-02-30"));
});

test("today queue: open, due today or overdue, oldest first", () => {
  const base = { status: "open", sent_on: "2026-11-01", follow_up_count: 0 };
  const list = [
    { ...base, id: "a", next_follow_up_on: "2026-12-06" },
    { ...base, id: "b", next_follow_up_on: "2026-12-01" },
    { ...base, id: "c", next_follow_up_on: "2026-12-07" },
    { ...base, id: "d", next_follow_up_on: null },
    { ...base, id: "e", next_follow_up_on: "2026-11-01", status: "won" },
  ];
  assert.deepEqual(todayQueue(list, "2026-12-06").map((e) => e.id), ["b", "a"]);
});

test("dashboard metrics", () => {
  const list = [
    { status: "open", amount_cents: 1000, follow_up_count: 0 },
    { status: "won", amount_cents: 5000, closed_on: "2026-12-02", follow_up_count: 1 },
    { status: "won", amount_cents: 7000, closed_on: "2026-12-02", follow_up_count: 0 },
    { status: "won", amount_cents: 9000, closed_on: "2026-11-30", follow_up_count: 2 },
  ];
  assert.deepEqual(dashboard(list, "2026-12-06"), { openCount: 1, openCents: 1000, wonAfterCount: 1, wonAfterCents: 5000 });
});

test("draft message", () => {
  assert.equal(draftMessage({ customer_name: "  Dana  Whitfield", project_name: "cedar fence" }),
    "Hi Dana, just checking in on the estimate for your cedar fence. Happy to answer any questions or talk through the options. Are you still considering the project?");
});

test("draft wording changes with each logged follow-up", () => {
  const drafts = [0, 1, 2, 5].map((n) => draftMessage({ customer_name: "Dana Whitfield", project_name: "cedar fence", follow_up_count: n }));
  assert.equal(new Set(drafts.slice(0, 3)).size, 3);
  assert.equal(drafts[2], drafts[3]);
  for (const d of drafts) assert.ok(d.startsWith("Hi Dana,") && d.includes("your cedar fence"), d);
});

test("send links carry the exact message", () => {
  const body = "Hi Dana, 50% off & free #stain? Yes!\nThanks";
  const sms = smsLink("+1 (555) 010-2233", body);
  assert.ok(sms.startsWith("sms:+15550102233?&body="));
  assert.equal(decodeURIComponent(sms.split("body=")[1]), body);
  const mail = new URL(mailLink("dana+quotes@example.com", " deck & rail ", body));
  assert.equal(decodeURIComponent(mail.pathname), "dana+quotes@example.com");
  assert.equal(mail.searchParams.get("subject"), "Your deck & rail estimate");
  assert.equal(mail.searchParams.get("body"), body.replace("\n", "\r\n"));
  // An address can't smuggle in extra recipients or headers.
  assert.ok(!mailLink("a@b.co?bcc=x@y.co", "p", "b").includes("?bcc"));
});

test("form validation", () => {
  const ok = { customer_name: "A", project_name: "B", amount: "10", sent_on: "2026-12-01", customer_email: "", customer_phone: "", notes: "", next_follow_up_on: "" };
  assert.ok(validateEstimate(ok).input);
  assert.equal(validateEstimate(ok).input.next_follow_up_on, null);
  assert.ok(validateEstimate({ ...ok, customer_name: "  " }).errors.customer_name);
  assert.ok(validateEstimate({ ...ok, customer_email: "nope" }).errors.customer_email);
  assert.ok(validateEstimate({ ...ok, amount: "0" }).errors.amount);
});
