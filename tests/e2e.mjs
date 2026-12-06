import { createRequire } from 'module';
import { execSync } from 'child_process';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const { chromium, devices } = pw;

const BASE = 'http://localhost:3000';
const SHOTS = '/tmp/claude-0/s/232707766426/scratchpad/shots';
const SB = 'http://127.0.0.1:54321';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const chicagoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const cents = (s) => Math.round(parseFloat(s.replace(/[^0-9.]/g, '')) * 100);

const results = [];
function rec(vp, item, ok, detail = '') { results.push({ vp, item, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} [${vp}] ${item} ${detail}`); }
async function check(vp, item, fn) {
  try { const r = await fn(); if (r === true || r === undefined) rec(vp, item, true); else rec(vp, item, false, String(r)); }
  catch (e) { rec(vp, item, false, 'EXC ' + e.message.split('\n')[0]); }
}

async function stats(page) {
  const t = (id) => page.locator(`[data-testid="${id}"]`).first().innerText();
  return { oc: parseInt(await t('open-count')), ot: cents(await t('open-total')), wc: parseInt(await t('won-count')), wt: cents(await t('won-total')) };
}
const overflow = (page) => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));

async function login(page) {
  await page.goto(BASE + '/');
  await page.fill('#email', 'owner@example.com');
  await page.fill('#password', 'pilot-pass-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/app**');
  await page.waitForSelector('text=Needs a follow-up');
}

async function runViewport(browser, vp, ctxOpts) {
  const ctx = await browser.newContext({ ...ctxOpts, permissions: ['clipboard-read', 'clipboard-write'], timezoneId: 'UTC' });
  const page = await ctx.newPage();
  const mobile = vp === 'mobile';
  const stamp = Date.now().toString(36) + (mobile ? 'm' : 'd');
  const first = 'Zed' + stamp, customer = `${first} Testerson`, project = `cedar fence ${stamp}`;
  const amount = mobile ? '1234.56' : '2345.67';
  const amtCents = cents(amount);
  const today = chicagoToday();
  const shot = (n) => page.screenshot({ path: `${SHOTS}/${vp}-${n}.png`, fullPage: true });
  const todayList = () => page.locator('[data-testid="today-list"]');
  const gotoHash = async (h) => { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(300); };
  let before, id;

  await check(vp, '0 login', async () => { await login(page); before = await stats(page); });

  // 1
  await check(vp, '1 add estimate + follow-up today, in Today list', async () => {
    await page.getByRole('link', { name: '+ Add estimate' }).first().click();
    await page.waitForSelector('#f-customer_name');
    await page.fill('#f-customer_name', customer);
    await page.fill('#f-project_name', project);
    await page.fill('#f-amount', amount);
    await page.fill('#f-sent_on', addDays(today, -3));
    await page.fill('#f-next_follow_up_on', today);
    await shot('add-filled');
    await page.getByRole('button', { name: 'Save estimate' }).click();
    await page.waitForURL(/#e\//);
    id = page.url().split('#e/')[1];
    await page.waitForSelector(`h1:has-text("${customer}")`);
    await shot('detail');
    await gotoHash('today');
    await page.waitForSelector('[data-testid="today-list"]');
    const txt = await todayList().innerText();
    if (!txt.includes(customer)) return 'not in today list: ' + txt.slice(0, 200);
    if (!/Due today/.test(await todayList().locator('li', { hasText: customer }).innerText())) return 'no "Due today" pill';
    await shot('today');
  });

  // 2
  await check(vp, '2 persists after reload', async () => {
    await page.reload();
    await page.waitForSelector('text=Needs a follow-up');
    if (!(await todayList().innerText()).includes(customer)) return 'missing after reload (today)';
    await gotoHash('estimates');
    await page.waitForSelector('[data-testid="estimate-list"]');
    if (!(await page.locator('[data-testid="estimate-list"]').innerText()).includes(project)) return 'missing in estimates';
    await shot('estimates');
  });

  // 3
  await check(vp, '3 copy message draft, no history, still in Today', async () => {
    await gotoHash('e/' + id);
    await page.waitForSelector('#draft');
    await page.getByRole('button', { name: 'Copy message' }).click();
    await page.waitForSelector('text=✓ Copied');
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    const draft = await page.inputValue('#draft');
    if (clip !== draft) return `clipboard != draft: ${clip}`;
    if (!draft.startsWith(`Hi ${first},`)) return 'draft not first name: ' + draft;
    if (draft.includes('Testerson')) return 'draft includes last name';
    if (!draft.includes(`your ${project}`)) return 'draft lacks project: ' + draft;
    const hist = await page.locator('section:has(h2:text-is("Follow-up history"))').innerText();
    if (!/No follow-ups logged yet/.test(hist)) return 'history not empty: ' + hist;
    await shot('copied');
    await gotoHash('today');
    await page.waitForSelector('[data-testid="today-list"]');
    if (!(await todayList().innerText()).includes(customer)) return 'left Today after copy';
  });

  // 4
  await check(vp, '4 log follow-up Text +7d; history, persists, leaves Today', async () => {
    await gotoHash('e/' + id);
    await page.getByRole('button', { name: 'Log follow-up' }).click();
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await page.getByRole('button', { name: 'In 7 days' }).click();
    const nd = await page.inputValue('#log-next');
    if (nd !== addDays(today, 7)) return `next date ${nd} != ${addDays(today, 7)}`;
    await shot('logform');
    await page.getByRole('button', { name: 'Save follow-up' }).click();
    await page.waitForSelector('[data-testid="history"] li');
    const h = await page.locator('[data-testid="history"]').innerText();
    if (!/Text/.test(h)) return 'no Text in history: ' + h;
    if (!h.includes('Next follow-up: ' + new Date(addDays(today, 7) + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }))) return 'next date wrong in history: ' + h;
    await page.reload();
    await page.waitForSelector('[data-testid="history"] li');
    if (!/Text/.test(await page.locator('[data-testid="history"]').innerText())) return 'history lost after reload';
    await gotoHash('today');
    await page.waitForSelector('text=Needs a follow-up');
    if ((await page.locator('main').innerText()).includes(customer)) return 'still in Today';
  });

  // 5
  await check(vp, '5 mark Won; status, history, dashboard deltas', async () => {
    const mid = await stats(page);
    await gotoHash('e/' + id);
    await page.getByRole('button', { name: 'Mark Won' }).click();
    if ((await page.inputValue('#close-date')) !== today) return 'close date default ' + (await page.inputValue('#close-date')) + ' != ' + today;
    await page.getByRole('button', { name: 'Confirm Won' }).click();
    await page.waitForSelector('.pill.won');
    const t = await page.locator('main').innerText();
    if (!/Won/.test(t)) return 'no Won';
    if (!/Text/.test(await page.locator('[data-testid="history"]').innerText())) return 'history lost';
    await shot('won');
    await gotoHash('today');
    await page.waitForSelector('[data-testid="open-count"]');
    const after = await stats(page);
    const errs = [];
    if (mid.oc - after.oc !== 1) errs.push(`open-count ${mid.oc}->${after.oc}`);
    if (mid.ot - after.ot !== amtCents) errs.push(`open-total delta ${mid.ot - after.ot} != ${amtCents}`);
    if (after.wc - mid.wc !== 1) errs.push(`won-count ${mid.wc}->${after.wc}`);
    if (after.wt - mid.wt !== amtCents) errs.push(`won-total delta ${after.wt - mid.wt} != ${amtCents}`);
    // Also vs. baseline before creation: open should be net unchanged, since it was added then closed
    if (after.oc !== before.oc) errs.push(`open-count vs baseline ${before.oc}->${after.oc}`);
    return errs.length ? errs.join('; ') : true;
  });

  // 7 validation
  await check(vp, '7a empty add form shows errors', async () => {
    await gotoHash('add');
    await page.waitForSelector('#f-customer_name');
    await page.getByRole('button', { name: 'Save estimate' }).click();
    const errs = await page.locator('.field-error').allInnerTexts();
    if (errs.length < 3) return 'errors: ' + JSON.stringify(errs);
    if (!errs.some((e) => /Customer name/.test(e)) || !errs.some((e) => /Project/.test(e)) || !errs.some((e) => /Amount/.test(e))) return JSON.stringify(errs);
    if (!page.url().endsWith('#add')) return 'navigated away';
  });
  await check(vp, '7b amount "abc" rejected', async () => {
    await page.fill('#f-customer_name', 'Val Test'); await page.fill('#f-project_name', 'x'); await page.fill('#f-amount', 'abc');
    await page.getByRole('button', { name: 'Save estimate' }).click();
    const e = await page.locator('#f-amount-error').innerText();
    if (!/dollar amount/.test(e)) return e;
    if (!page.url().endsWith('#add')) return 'saved anyway';
    await shot('validation');
  });

  // 8 mobile layout
  if (mobile) {
    await check(vp, '8 no horizontal overflow (today, estimates, add, detail)', async () => {
      const bad = [];
      for (const h of ['today', 'estimates', 'add', 'e/' + id]) {
        await gotoHash(h); await page.waitForTimeout(400);
        const o = await overflow(page);
        if (o.sw > o.iw) bad.push(`${h}: scrollWidth ${o.sw} > ${o.iw}`);
        await shot('layout-' + h.replace('/', '-'));
      }
      // open-estimate detail with draft/actions
      return bad.length ? bad.join('; ') : true;
    });
    await check(vp, '8 tap targets >= 44px', async () => {
      const bad = [];
      const measure = async (label, loc) => {
        const n = await loc.count();
        for (let i = 0; i < n; i++) {
          const el = loc.nth(i); if (!(await el.isVisible())) continue;
          const b = await el.boundingBox();
          if (b && b.height < 43.5) bad.push(`${label}[${i}] ${Math.round(b.width)}x${Math.round(b.height)}`);
        }
      };
      await gotoHash('today'); await page.waitForTimeout(300);
      await measure('today nav tabs', page.locator('nav.tabs a'));
      await measure('today add btn', page.locator('a.btn.primary.big'));
      await gotoHash('add'); await page.waitForTimeout(300);
      await measure('add form buttons', page.locator('form .actions button'));
      await measure('add form inputs', page.locator('form input.input'));
      // Need an open estimate for detail buttons: create one via form
      await page.fill('#f-customer_name', 'Tap Target ' + stamp); await page.fill('#f-project_name', 'tap'); await page.fill('#f-amount', '10');
      await page.getByRole('button', { name: 'Save estimate' }).click();
      await page.waitForURL(/#e\//); await page.waitForSelector('#draft');
      await measure('detail actions', page.locator('.action-grid button'));
      await measure('detail copy/reset', page.locator('.card .actions button'));
      await measure('detail edit link', page.locator('a.btn.ghost'));
      await page.getByRole('button', { name: 'Log follow-up' }).click();
      await measure('log method/chips', page.locator('.subform .segmented button, .subform .chip'));
      await measure('log save/cancel', page.locator('.subform .actions button'));
      await shot('detail-open-logform');
      const o = await overflow(page);
      if (o.sw > o.iw) bad.push(`open detail overflow ${o.sw}>${o.iw}`);
      await gotoHash('estimates'); await page.waitForTimeout(300);
      await measure('estimates filter', page.locator('.segmented button'));
      await measure('estimate rows', page.locator('a.row'));
      return bad.length ? bad.join('; ') : true;
    });
  }

  // 6 owner side: no demo customers
  await check(vp, '6a owner app shows no demo customers', async () => {
    await gotoHash('estimates');
    await page.getByRole('button', { name: 'All' }).click();
    await page.waitForTimeout(300);
    const t = await page.locator('main').innerText();
    return t.includes('Dana Whitfield') ? 'Dana Whitfield visible in owner app' : true;
  });

  // 6 signed out
  const ctx2 = await browser.newContext({ ...ctxOpts });
  const p2 = await ctx2.newPage();
  await check(vp, '6b signed-out /app redirects to /', async () => {
    await p2.goto(BASE + '/app');
    await p2.waitForLoadState('networkidle');
    const u = new URL(p2.url());
    if (u.pathname !== '/') return 'ended at ' + p2.url();
    if (!(await p2.locator('#email').count())) return 'no sign-in form';
  });
  await check(vp, '6c anonymous REST returns no estimate rows', async () => {
    const r = await fetch(`${SB}/rest/v1/estimates?select=*`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
    const body = await r.text();
    let j; try { j = JSON.parse(body); } catch { j = null; }
    if (r.status < 400 && Array.isArray(j) && j.length === 0) return true;
    if (r.status >= 400 && !body.includes(customer)) return true;
    return `status ${r.status} body ${body.slice(0, 200)}`;
  });
  await check(vp, '6d anon follow_ups + rpc blocked', async () => {
    const r = await fetch(`${SB}/rest/v1/follow_ups?select=*`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
    const t = await r.text();
    if (r.status < 400 && t !== '[]') return `follow_ups leaked: ${t.slice(0, 200)}`;
    const w = await fetch(`${SB}/rest/v1/estimates`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_name: 'x' }) });
    if (w.status < 400) return 'anonymous insert allowed: ' + w.status;
  });
  await check(vp, '6e demo shows fictional customers, none of owner data', async () => {
    await p2.goto(BASE + '/');
    await p2.getByRole('link', { name: /Try demo/i }).or(p2.getByRole('button', { name: /Try demo/i })).first().click();
    await p2.waitForURL('**/demo**');
    await p2.waitForSelector('text=Needs a follow-up');
    await p2.getByRole('link', { name: 'Estimates', exact: true }).click();
    await p2.getByRole('button', { name: 'All' }).click();
    const t = await p2.locator('main').innerText();
    await p2.screenshot({ path: `${SHOTS}/${vp}-demo.png`, fullPage: true });
    if (!t.includes('Dana Whitfield')) return 'no Dana Whitfield';
    if (t.includes(customer) || t.includes('Testerson')) return 'owner data in demo';
    if (!(await p2.locator('.demo-banner').count())) return 'no demo banner';
  });
  await ctx2.close();
  await ctx.close();
}

const browser = await chromium.launch();
const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
await runViewport(browser, 'desktop', { viewport: { width: 1280, height: 800 } });
await runViewport(browser, 'mobile', iphone);
await browser.close();
const fails = results.filter((r) => !r.ok);
console.log(`\n${results.length - fails.length}/${results.length} passed`);
process.exit(fails.length ? 1 : 0);
