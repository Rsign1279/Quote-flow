"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addDays, daysBetween, isValidDate, dashboard, draftMessage, formatCents, formatDate, formatDateTime, mailLink, smsLink,
  todayIn, todayQueue, validateEstimate, type FormValues,
} from "@/lib/logic";
import type { Estimate, FollowUp, Method, Repo, Status } from "@/lib/types";

type View = { name: "today" } | { name: "estimates" } | { name: "add" } | { name: "detail"; id: string } | { name: "edit"; id: string };

function parseHash(hash: string): View {
  const h = hash.replace(/^#/, "");
  if (h === "estimates") return { name: "estimates" };
  if (h === "add") return { name: "add" };
  const m = /^(e|edit)\/([\w-]+)$/.exec(h);
  if (m) return m[1] === "e" ? { name: "detail", id: m[2] } : { name: "edit", id: m[2] };
  return { name: "today" };
}
function go(v: View) {
  const h = v.name === "detail" ? `#e/${v.id}` : v.name === "edit" ? `#edit/${v.id}` : `#${v.name}`;
  if (window.location.hash !== h) window.location.hash = h;
}

export default function QuoteApp({ repo, onSignOut, onResetDemo }: { repo: Repo; onSignOut?: () => void; onResetDemo?: () => void }) {
  const [view, setView] = useState<View>({ name: "today" });
  const [estimates, setEstimates] = useState<Estimate[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [today, setToday] = useState(() => todayIn(repo.timezone));

  useEffect(() => {
    const sync = () => setView(parseHash(window.location.hash));
    sync();
    window.addEventListener("hashchange", sync);
    const t = setInterval(() => setToday(todayIn(repo.timezone)), 60_000);
    return () => { window.removeEventListener("hashchange", sync); clearInterval(t); };
  }, [repo.timezone]);

  const refresh = useCallback(async () => {
    try {
      setEstimates(await repo.listEstimates());
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
      throw new Error("Saved, but couldn't reload. Pull to refresh or try again.");
    }
  }, [repo]);
  useEffect(() => { refresh().catch(() => {}); }, [refresh]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const notify = (msg: string) => setToast(msg);

  const tab = view.name === "estimates" || view.name === "detail" || view.name === "edit" ? "estimates" : view.name;

  return (
    <div className="shell">
      {repo.mode === "demo" && (
        <div className="demo-banner" role="note">
          <span><strong>Demo mode</strong> · fictional customers, saved only in this browser.</span>
          <span className="demo-actions">
            {onResetDemo && <button className="link" onClick={onResetDemo}>Reset</button>}
            <a className="link" href="/">Exit demo</a>
          </span>
        </div>
      )}
      <header className="topbar">
        <a href="#today" className="brand">QuoteFollow</a>
        <span className="biz" title={repo.businessName}>{repo.businessName}</span>
        {onSignOut && <button className="link" onClick={onSignOut}>Sign out</button>}
      </header>
      <nav className="tabs" aria-label="Main">
        <a href="#today" aria-current={tab === "today" ? "page" : undefined}>Today</a>
        <a href="#estimates" aria-current={tab === "estimates" ? "page" : undefined}>Estimates</a>
        <a href="#add" className="tab-add" aria-current={tab === "add" ? "page" : undefined}>+ Add estimate</a>
      </nav>
      <main className="content">
        {loadError && (
          <div className="alert error" role="alert">
            Couldn&apos;t load estimates: {loadError} <button className="link" onClick={() => refresh().catch(() => {})}>Try again</button>
          </div>
        )}
        {estimates === null && !loadError ? (
          <p className="muted" aria-busy="true">Loading…</p>
        ) : estimates === null ? null : view.name === "today" ? (
          <TodayView estimates={estimates} today={today} tz={repo.timezone} />
        ) : view.name === "estimates" ? (
          <EstimatesView estimates={estimates} today={today} tz={repo.timezone} />
        ) : view.name === "add" ? (
          <EstimateForm key="add" today={today} onCancel={() => go({ name: "today" })}
            onSave={async (input) => { const e = await repo.createEstimate(input); setEstimates((p) => [e, ...(p ?? [])]); notify("Estimate saved"); go({ name: "detail", id: e.id }); refresh().catch(() => {}); }} />
        ) : view.name === "edit" ? (
          (() => {
            const e = estimates.find((x) => x.id === view.id);
            if (!e) return <NotFound />;
            return <EstimateForm key={e.id} today={today} initial={e} onCancel={() => go({ name: "detail", id: e.id })}
              onSave={async (input) => { const u = await repo.updateEstimate(e.id, input); setEstimates((p) => (p ?? []).map((x) => (x.id === u.id ? u : x))); notify("Changes saved"); go({ name: "detail", id: e.id }); refresh().catch(() => {}); }} />;
          })()
        ) : (
          (() => {
            const e = estimates.find((x) => x.id === view.id);
            if (!e) return <NotFound />;
            return <Detail key={e.id} repo={repo} estimate={e} today={today} onChanged={refresh} notify={notify}
              onDelete={async () => {
                await repo.deleteEstimate(e.id);
                go({ name: "estimates" }); setView({ name: "estimates" });
                setEstimates((p) => (p ?? []).filter((x) => x.id !== e.id));
                notify("Estimate deleted"); refresh().catch(() => {});
              }} />;
          })()
        )}
      </main>
      <div className="toast" role="status" aria-live="polite">{toast}</div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="empty">
      <h2>Estimate not found</h2>
      <p>It may have been removed. <a href="#estimates">Back to estimates</a></p>
    </div>
  );
}

function dueLabel(due: string, today: string) {
  const d = daysBetween(due, today);
  if (d === 0) return { text: `Due today · ${formatDate(due)}`, cls: "due-today" };
  if (d > 0) return { text: `Due ${formatDate(due)} · ${d} day${d === 1 ? "" : "s"} overdue`, cls: "overdue" };
  return { text: `Due ${formatDate(due)}`, cls: "" };
}

function Stats({ estimates, today }: { estimates: Estimate[]; today: string }) {
  const s = dashboard(estimates, today);
  return (
    <section className="stats" aria-label="Totals">
      <div className="stat">
        <div className="stat-label">Open estimates</div>
        <div className="stat-value" data-testid="open-count">{s.openCount}</div>
        <div className="stat-sub" data-testid="open-total">{formatCents(s.openCents)} quoted</div>
      </div>
      <div className="stat">
        <div className="stat-label">Won after a logged follow-up</div>
        <div className="stat-value" data-testid="won-count">{s.wonAfterCount}</div>
        <div className="stat-sub" data-testid="won-total">{formatCents(s.wonAfterCents)} this month</div>
      </div>
    </section>
  );
}

function EstimateRow({ e, today, tz }: { e: Estimate; today: string; tz: string }) {
  const due = e.status === "open" && e.next_follow_up_on ? dueLabel(e.next_follow_up_on, today) : null;
  return (
    <li>
      <a className="row" href={`#e/${e.id}`}>
        <div className="row-main">
          <div className="row-title">{e.customer_name}</div>
          <div className="row-sub">{e.project_name}</div>
          <div className="row-meta">
            {e.status !== "open" ? (
              <span className={`pill ${e.status}`}>{e.status === "won" ? "Won" : "Lost"} {formatDate(e.closed_on)}</span>
            ) : due ? (
              <span className={`pill ${due.cls}`}>{due.text}</span>
            ) : (
              <span className="pill">No follow-up set</span>
            )}
            <span>Last contact: {e.last_contacted_at ? formatDateTime(e.last_contacted_at, tz) : "none"}</span>
          </div>
        </div>
        <div className="row-amount">{formatCents(e.amount_cents)}</div>
      </a>
    </li>
  );
}

function TodayView({ estimates, today, tz }: { estimates: Estimate[]; today: string; tz: string }) {
  const queue = todayQueue(estimates, today);
  return (
    <>
      <div className="page-head">
        <h1>Today</h1>
        <span className="muted">{formatDate(today)}</span>
      </div>
      <a href="#add" className="btn primary block big">+ Add estimate</a>
      <Stats estimates={estimates} today={today} />
      <h2 className="section-title">Needs a follow-up ({queue.length})</h2>
      {queue.length === 0 ? (
        <div className="empty">
          {estimates.length === 0 ? (
            <><h3>No estimates yet</h3><p>Add the estimates you&apos;ve sent and QuoteFollow will tell you who to check in with each day.</p></>
          ) : (
            <><h3>You&apos;re all caught up</h3><p>No open estimates are due for a follow-up today. <a href="#estimates">See all estimates</a></p></>
          )}
        </div>
      ) : (
        <ul className="list" data-testid="today-list">
          {queue.map((e) => <EstimateRow key={e.id} e={e} today={today} tz={tz} />)}
        </ul>
      )}
    </>
  );
}

function EstimatesView({ estimates, today, tz }: { estimates: Estimate[]; today: string; tz: string }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | Status>("open");
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return estimates.filter((e) => (filter === "all" || e.status === filter) &&
      (!needle || e.customer_name.toLowerCase().includes(needle) || e.project_name.toLowerCase().includes(needle)));
  }, [estimates, q, filter]);
  const counts = { all: estimates.length, open: 0, won: 0, lost: 0 } as Record<string, number>;
  estimates.forEach((e) => counts[e.status]++);
  return (
    <>
      <div className="page-head"><h1>Estimates</h1></div>
      <Stats estimates={estimates} today={today} />
      <label className="sr-only" htmlFor="search">Search by customer or project</label>
      <input id="search" type="search" className="input" placeholder="Search customer or project" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="segmented" role="group" aria-label="Filter by status">
        {(["open", "won", "lost", "all"] as const).map((f) => (
          <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === "all" ? "All" : f[0].toUpperCase() + f.slice(1)} <span className="count">{counts[f]}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <div className="empty">
          {estimates.length === 0 ? <><h3>No estimates yet</h3><p><a href="#add">Add your first estimate</a></p></> :
            <><h3>No matches</h3><p>Try a different search or filter.</p></>}
        </div>
      ) : (
        <ul className="list" data-testid="estimate-list">
          {shown.map((e) => <EstimateRow key={e.id} e={e} today={today} tz={tz} />)}
        </ul>
      )}
    </>
  );
}

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className={`field ${error ? "has-error" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && !error && <div className="hint" id={`${id}-hint`}>{hint}</div>}
      {error && <div className="field-error" id={`${id}-error`} role="alert">{error}</div>}
    </div>
  );
}

function EstimateForm({ today, initial, onSave, onCancel }: {
  today: string; initial?: Estimate; onSave: (input: ReturnType<typeof validateEstimate>["input"] & object) => Promise<void>; onCancel: () => void;
}) {
  const [v, setV] = useState<FormValues>(() => initial ? {
    customer_name: initial.customer_name, project_name: initial.project_name, amount: (initial.amount_cents / 100).toFixed(2),
    sent_on: initial.sent_on, customer_email: initial.customer_email ?? "", customer_phone: initial.customer_phone ?? "",
    notes: initial.notes ?? "", next_follow_up_on: initial.next_follow_up_on ?? "",
  } : {
    customer_name: "", project_name: "", amount: "", sent_on: today, customer_email: "", customer_phone: "", notes: "",
    next_follow_up_on: addDays(today, 3),
  });
  // While adding, keep follow-up = sent + 3 until the owner edits the follow-up date themselves.
  const [followTouched, setFollowTouched] = useState(!!initial);
  const [errors, setErrors] = useState<ReturnType<typeof validateEstimate>["errors"]>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [more, setMore] = useState(!!(initial && (initial.customer_email || initial.customer_phone || initial.notes)));

  const set = (k: keyof FormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const val = e.target.value;
    setV((p) => {
      const next = { ...p, [k]: val };
      if (k === "sent_on" && !followTouched && /^\d{4}-\d{2}-\d{2}$/.test(val)) next.next_follow_up_on = addDays(val, 3);
      return next;
    });
    if (k === "next_follow_up_on") setFollowTouched(true);
  };

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (saving) return;
    const r = validateEstimate(v);
    setErrors(r.errors);
    if (!r.input) {
      const first = Object.keys(r.errors)[0];
      if (first === "customer_email" || first === "customer_phone" || first === "notes") setMore(true);
      setTimeout(() => document.getElementById(`f-${first}`)?.focus(), 0);
      return;
    }
    setSaving(true); setSaveError(null);
    try { await onSave(r.input); } catch (e) { setSaveError((e as Error).message); setSaving(false); }
  }

  const aria = (k: keyof FormValues) => ({ id: `f-${k}`, "aria-invalid": errors[k] ? true : undefined, "aria-describedby": errors[k] ? `f-${k}-error` : undefined });

  return (
    <form className="card form" onSubmit={submit} noValidate>
      <h1>{initial ? "Edit estimate" : "Add estimate"}</h1>
      <Field id="f-customer_name" label="Customer name *" error={errors.customer_name}>
        <input className="input" autoComplete="off" autoCapitalize="words" value={v.customer_name} onChange={set("customer_name")} {...aria("customer_name")} />
      </Field>
      <Field id="f-project_name" label="Project *" error={errors.project_name} hint="e.g. cedar privacy fence">
        <input className="input" autoComplete="off" value={v.project_name} onChange={set("project_name")} {...aria("project_name")} />
      </Field>
      <div className="grid2">
        <Field id="f-amount" label="Amount (USD) *" error={errors.amount}>
          <div className="money"><span>$</span>
            <input className="input" inputMode="decimal" placeholder="0.00" value={v.amount} onChange={set("amount")} {...aria("amount")} />
          </div>
        </Field>
        <Field id="f-sent_on" label="Date sent *" error={errors.sent_on}>
          <input className="input" type="date" value={v.sent_on} onChange={set("sent_on")} {...aria("sent_on")} />
        </Field>
      </div>
      <Field id="f-next_follow_up_on" label="Next follow-up" error={errors.next_follow_up_on}
        hint={v.next_follow_up_on ? undefined : "No follow-up scheduled — this estimate won't appear in Today."}>
        <div className="inline">
          <input className="input" type="date" value={v.next_follow_up_on} onChange={set("next_follow_up_on")} {...aria("next_follow_up_on")} />
          {v.next_follow_up_on && <button type="button" className="btn ghost" onClick={() => { setFollowTouched(true); setV((p) => ({ ...p, next_follow_up_on: "" })); }}>Clear</button>}
        </div>
      </Field>
      {!more ? (
        <button type="button" className="btn ghost block" onClick={() => setMore(true)}>+ Email, phone, notes (optional)</button>
      ) : (
        <>
          <Field id="f-customer_email" label="Customer email" error={errors.customer_email}>
            <input className="input" type="email" inputMode="email" autoComplete="off" value={v.customer_email} onChange={set("customer_email")} {...aria("customer_email")} />
          </Field>
          <Field id="f-customer_phone" label="Phone" error={errors.customer_phone}>
            <input className="input" type="tel" inputMode="tel" autoComplete="off" value={v.customer_phone} onChange={set("customer_phone")} {...aria("customer_phone")} />
          </Field>
          <Field id="f-notes" label="Notes" error={errors.notes}>
            <textarea className="input" rows={3} maxLength={2000} value={v.notes} onChange={set("notes")} {...aria("notes")} />
          </Field>
        </>
      )}
      {saveError && <div className="alert error" role="alert">Not saved: {saveError}</div>}
      <div className="actions">
        <button type="button" className="btn" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="btn primary" disabled={saving}>{saving ? "Saving…" : initial ? "Save changes" : "Save estimate"}</button>
      </div>
    </form>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

function Detail({ repo, estimate: e, today, onChanged, notify, onDelete }: {
  repo: Repo; estimate: Estimate; today: string; onChanged: () => Promise<void>; notify: (m: string) => void; onDelete: () => Promise<void>;
}) {
  const [history, setHistory] = useState<FollowUp[] | null>(null);
  const [histError, setHistError] = useState<string | null>(null);
  const [draft, setDraft] = useState(() => draftMessage(e));
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [panel, setPanel] = useState<"none" | "log" | "won" | "lost">("none");
  const [logMethod, setLogMethod] = useState<Method | null>(null);

  const loadHistory = useCallback(async () => {
    try { setHistory(await repo.listFollowUps(e.id)); setHistError(null); } catch (err) { setHistError((err as Error).message); }
  }, [repo, e.id]);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  const due = e.status === "open" && e.next_follow_up_on ? dueLabel(e.next_follow_up_on, today) : null;
  // Opening the text/email app logs nothing; it just has the log form ready for when the owner comes back.
  const sending = (m: Method) => { setLogMethod(m); setPanel("log"); };

  return (
    <>
      <a href="#estimates" className="back">‹ All estimates</a>
      <section className="card">
        <div className="detail-head">
          <div>
            <h1>{e.customer_name}</h1>
            <div className="row-sub">{e.project_name}</div>
          </div>
          <div className="detail-amount">{formatCents(e.amount_cents)}</div>
        </div>
        <div className="row-meta">
          {e.status === "open" ? <span className="pill">Open</span> : <span className={`pill ${e.status}`}>{e.status === "won" ? "Won" : "Lost"} {formatDate(e.closed_on)}</span>}
          {due && <span className={`pill ${due.cls}`}>{due.text}</span>}
        </div>
        <dl className="facts">
          <div><dt>Sent</dt><dd>{formatDate(e.sent_on)}</dd></div>
          <div><dt>Next follow-up</dt><dd>{e.status === "open" ? (e.next_follow_up_on ? formatDate(e.next_follow_up_on) : "Not scheduled") : "—"}</dd></div>
          <div><dt>Last contact</dt><dd>{e.last_contacted_at ? formatDateTime(e.last_contacted_at, repo.timezone) : "None logged"}</dd></div>
          {e.customer_email && <div><dt>Email</dt><dd><a href={`mailto:${e.customer_email}`}>{e.customer_email}</a></dd></div>}
          {e.customer_phone && <div><dt>Phone</dt><dd><a href={`tel:${e.customer_phone.replace(/[^\d+]/g, "")}`}>{e.customer_phone}</a></dd></div>}
          {e.notes && <div className="wide"><dt>Notes</dt><dd className="pre">{e.notes}</dd></div>}
        </dl>
        <a className="btn ghost" href={`#edit/${e.id}`}>Edit details</a>
      </section>

      {e.status === "open" && (
        <section className="card">
          <h2>Follow-up message</h2>
          <label htmlFor="draft" className="sr-only">Message draft</label>
          <textarea id="draft" className="input" rows={4} value={draft} onChange={(ev) => { setDraft(ev.target.value); setCopyState("idle"); }} />
          {(e.customer_phone || e.customer_email) && (
            <div className="actions">
              {e.customer_phone && <a className="btn primary" href={smsLink(e.customer_phone, draft)} onClick={() => sending("text")}>Open in Texts</a>}
              {e.customer_email && <a className={`btn${e.customer_phone ? "" : " primary"}`} href={mailLink(e.customer_email, e.project_name, draft)} onClick={() => sending("email")}>Open in Email</a>}
            </div>
          )}
          <div className="actions">
            <button className="btn" onClick={() => { setDraft(draftMessage(e)); setCopyState("idle"); }}>Reset text</button>
            <button className={`btn${e.customer_phone || e.customer_email ? "" : " primary"}`} onClick={async () => setCopyState((await copyText(draft)) ? "copied" : "failed")}>
              {copyState === "copied" ? "✓ Copied" : "Copy message"}
            </button>
          </div>
          <p className="hint" role="status">
            {copyState === "copied" ? "Copied. Paste it into your email or text app — then log the follow-up below once you've sent it."
              : copyState === "failed" ? "Couldn't copy automatically. Select the text above and copy it manually."
              : e.customer_phone || e.customer_email ? "Nothing is logged until you save a follow-up below."
              : <>Copying doesn&apos;t log anything. <a href={`#edit/${e.id}`}>Add a phone or email</a> to open this message ready to send.</>}
          </p>
        </section>
      )}

      <section className="card">
        <h2>Actions</h2>
        {e.status === "open" ? (
          <div className="action-grid">
            <button className="btn primary big" aria-expanded={panel === "log"} onClick={() => { setLogMethod(null); setPanel(panel === "log" ? "none" : "log"); }}>Log follow-up</button>
            <button className="btn won big" aria-expanded={panel === "won"} onClick={() => setPanel(panel === "won" ? "none" : "won")}>Mark Won</button>
            <button className="btn lost big" aria-expanded={panel === "lost"} onClick={() => setPanel(panel === "lost" ? "none" : "lost")}>Mark Lost</button>
          </div>
        ) : (
          <ReopenButton onReopen={async () => { await repo.setOutcome(e.id, "open", today); await onChanged(); notify("Reopened · follow-up due today"); }} />
        )}
        {panel === "log" && e.status === "open" && (
          <LogForm key={logMethod ?? "none"} today={today} initialMethod={logMethod} onCancel={() => setPanel("none")} onSave={async (m, next, note) => {
            await repo.logFollowUp(e.id, m, next, note);
            await Promise.all([onChanged(), loadHistory()]);
            setPanel("none");
            setDraft(draftMessage({ ...e, follow_up_count: e.follow_up_count + 1 })); setCopyState("idle");
            notify(next ? `Follow-up logged · next on ${formatDate(next)}` : "Follow-up logged");
          }} />
        )}
        {(panel === "won" || panel === "lost") && e.status === "open" && (
          <CloseForm status={panel} today={today} minDate={[e.sent_on, e.last_contacted_at ? todayIn(repo.timezone, new Date(e.last_contacted_at)) : ""].sort().at(-1)!} onCancel={() => setPanel("none")} onSave={async (date) => {
            await repo.setOutcome(e.id, panel, date);
            await onChanged();
            setPanel("none");
            notify(panel === "won" ? "Marked Won 🎉" : "Marked Lost");
          }} />
        )}
      </section>

      <section className="card">
        <h2>Follow-up history</h2>
        {histError ? <div className="alert error" role="alert">Couldn&apos;t load history: {histError}</div>
          : history === null ? <p className="muted">Loading…</p>
          : history.length === 0 ? <p className="muted">No follow-ups logged yet.</p>
          : (
            <ol className="history" data-testid="history">
              {history.map((f) => (
                <li key={f.id}>
                  <div><strong>{f.method === "email" ? "Email" : f.method === "text" ? "Text" : "Call"}</strong> · {formatDateTime(f.contacted_at, repo.timezone)}</div>
                  <div className="muted">Next follow-up: {f.next_follow_up_on ? formatDate(f.next_follow_up_on) : "none"}</div>
                  {f.note && <div className="pre">{f.note}</div>}
                </li>
              ))}
            </ol>
          )}
      </section>

      <DeleteButton name={e.customer_name} onDelete={onDelete} />
    </>
  );
}

function DeleteButton({ name, onDelete }: { name: string; onDelete: () => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!confirming) return <button className="btn ghost block" onClick={() => setConfirming(true)}>Delete estimate</button>;
  return (
    <section className="card" aria-label="Confirm delete">
      <h2>Delete the estimate for {name}?</h2>
      <p>This permanently removes it and its follow-up history. Use it for mistakes and duplicates. If the customer said no, mark it Lost instead so your records stay accurate.</p>
      {err && <div className="alert error" role="alert">Not deleted: {err}</div>}
      <div className="actions">
        <button className="btn" disabled={busy} onClick={() => { setConfirming(false); setErr(null); }}>Keep it</button>
        <button className="btn lost" disabled={busy} onClick={async () => { setBusy(true); setErr(null); try { await onDelete(); } catch (x) { setErr((x as Error).message); setBusy(false); } }}>
          {busy ? "Deleting…" : "Delete permanently"}
        </button>
      </div>
    </section>
  );
}

function ReopenButton({ onReopen }: { onReopen: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button className="btn" disabled={busy} onClick={async () => { setBusy(true); setErr(null); try { await onReopen(); } catch (x) { setErr((x as Error).message); } setBusy(false); }}>
        {busy ? "Reopening…" : "Reopen estimate"}
      </button>
      {err && <div className="alert error" role="alert">{err}</div>}
    </>
  );
}

function LogForm({ today, initialMethod, onSave, onCancel }: { today: string; initialMethod: Method | null; onSave: (m: Method, next: string | null, note: string | null) => Promise<void>; onCancel: () => void }) {
  const [method, setMethod] = useState<Method | null>(initialMethod);
  const [next, setNext] = useState(addDays(today, 7));
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const presets = [3, 7, 14];
  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (saving) return;
    if (!method) return setErr("Choose how you reached out.");
    if (next && !isValidDate(next)) return setErr("Enter a valid next follow-up date or clear it.");
    if (next && next < today) return setErr("Next follow-up can't be in the past.");
    if (note.length > 2000) return setErr("Note is limited to 2000 characters.");
    setSaving(true); setErr(null);
    try { await onSave(method, next || null, note.trim() || null); } catch (x) { setErr((x as Error).message); setSaving(false); }
  }
  return (
    <form className="subform" onSubmit={submit} noValidate>
      <fieldset>
        <legend>How did you reach out?</legend>
        <div className="segmented">
          {(["email", "text", "call"] as const).map((m) => (
            <button type="button" key={m} aria-pressed={method === m} onClick={() => { setMethod(m); setErr(null); }}>
              {m === "email" ? "Email" : m === "text" ? "Text" : "Call"}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Next follow-up</legend>
        <div className="chips">
          {presets.map((d) => (
            <button type="button" key={d} className="chip" aria-pressed={next === addDays(today, d)} onClick={() => setNext(addDays(today, d))}>In {d} days</button>
          ))}
          <button type="button" className="chip" aria-pressed={!next} onClick={() => setNext("")}>No follow-up</button>
        </div>
        <label htmlFor="log-next" className="sr-only">Next follow-up date</label>
        <input id="log-next" className="input" type="date" min={today} value={next} onChange={(e) => setNext(e.target.value)} />
      </fieldset>
      <label htmlFor="log-note">Note (optional)</label>
      <textarea id="log-note" className="input" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      {err && <div className="alert error" role="alert">{err}</div>}
      <div className="actions">
        <button type="button" className="btn" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="btn primary" disabled={saving}>{saving ? "Saving…" : "Save follow-up"}</button>
      </div>
    </form>
  );
}

function CloseForm({ status, today, minDate, onSave, onCancel }: { status: "won" | "lost"; today: string; minDate: string; onSave: (d: string) => Promise<void>; onCancel: () => void }) {
  const [date, setDate] = useState(minDate > today ? minDate : today);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (saving) return;
    if (!isValidDate(date)) return setErr("Enter the date it closed.");
    if (date > today && minDate <= today) return setErr("Closed date can't be in the future.");
    if (date < minDate) return setErr(`Closed date can't be before ${formatDate(minDate)} (date sent or last logged follow-up).`);
    setSaving(true); setErr(null);
    try { await onSave(date); } catch (x) { setErr((x as Error).message); setSaving(false); }
  }
  return (
    <form className="subform" onSubmit={submit} noValidate>
      <label htmlFor="close-date">Date closed</label>
      <input id="close-date" className="input" type="date" min={minDate} max={today} value={date} onChange={(e) => setDate(e.target.value)} />
      {err && <div className="alert error" role="alert">{err}</div>}
      <div className="actions">
        <button type="button" className="btn" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className={`btn ${status}`} disabled={saving}>{saving ? "Saving…" : status === "won" ? "Confirm Won" : "Confirm Lost"}</button>
      </div>
    </form>
  );
}
