// Demo-mode browser checks; needs no database. Run against a server started WITHOUT Supabase env vars:
//   npm run build && npm start      then: node tests/demo.e2e.mjs   (BASE_URL overrides http://localhost:3000)
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
let pw;
try { pw = require("playwright"); } catch { pw = require(execSync("npm root -g").toString().trim() + "/playwright"); }
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR;

const browser = await pw.chromium.launch();
const { defaultBrowserType: _, ...iphone } = pw.devices["iPhone 13"];
for (const [name, opts] of [["mobile", iphone], ["desktop", { viewport: { width: 1280, height: 800 } }]]) {
  const page = await (await browser.newContext(opts)).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (n) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}-${n}.png`, fullPage: true });
  const step = async (label, fn) => { await fn(); console.log(`PASS [${name}] ${label}`); };
  // Follow the link's click handler without leaving for an external app.
  const tapSend = (link) => link.evaluate((a) => { a.addEventListener("click", (ev) => ev.preventDefault(), { once: true }); a.click(); });

  await step("landing and /app work with no backend", async () => {
    assert.equal((await page.goto(BASE + "/app")).status(), 200);
    assert.equal(new URL(page.url()).pathname, "/");
    assert.equal(await page.locator("#email").count(), 0);
    await shot("landing");
    await page.getByRole("link", { name: "Try demo" }).click();
    await page.getByTestId("today-list").waitFor();
  });
  await step("text link carries the edited draft; tapping logs nothing", async () => {
    await page.getByRole("link", { name: /Marcus Ortega/ }).click();
    await page.fill("#draft", "Hi Marcus, 2 & 2 = 4?");
    const link = page.getByRole("link", { name: "Open in Texts" });
    assert.equal(await link.getAttribute("href"), "sms:5550102233?&body=" + encodeURIComponent("Hi Marcus, 2 & 2 = 4?"));
    assert.equal(await page.getByRole("link", { name: "Open in Email" }).count(), 0);
    await tapSend(link);
    assert.equal(await page.getByRole("button", { name: "Text", exact: true }).getAttribute("aria-pressed"), "true");
    await page.getByText("No follow-ups logged yet.").waitFor();
    await shot("send");
  });
  await step("saving logs the text and moves to the second message", async () => {
    await page.getByRole("button", { name: "Save follow-up" }).click();
    await page.getByTestId("history").getByText("Text").waitFor();
    assert.match(await page.inputValue("#draft"), /^Hi Marcus, following up/);
  });
  await step("email link works, and no contact details means copy only", async () => {
    await page.goto(BASE + "/demo#e/demo-3");
    const mail = page.getByRole("link", { name: "Open in Email" });
    assert.match(await mail.getAttribute("href"), /^mailto:priya@example\.com\?subject=Your%20aluminum%20pool%20fence%20estimate&body=Hi%20Priya/);
    await tapSend(mail);
    assert.equal(await page.getByRole("button", { name: "Email", exact: true }).getAttribute("aria-pressed"), "true");
    await page.evaluate(() => { location.hash = "#e/demo-4"; });
    await page.getByRole("heading", { name: "Tom Becker" }).waitFor();
    assert.equal(await page.getByRole("link", { name: /^Open in/ }).count(), 0);
    await page.getByRole("link", { name: "Add a phone or email" }).waitFor();
  });
  await step("delete asks first, then removes only that estimate for good", async () => {
    await page.getByRole("button", { name: "Delete estimate" }).click();
    await shot("delete");
    await page.getByRole("button", { name: "Keep it" }).click();
    await page.getByRole("heading", { name: "Tom Becker", exact: true }).waitFor();
    const before = parseInt(await (async () => { await page.goto(BASE + "/demo#estimates"); return page.getByTestId("open-count").innerText(); })());
    await page.getByRole("link", { name: /Tom Becker/ }).click();
    await page.getByRole("button", { name: "Delete estimate" }).click();
    await page.getByRole("button", { name: "Delete permanently" }).click();
    await page.getByTestId("estimate-list").waitFor();
    await page.reload();
    await page.getByTestId("estimate-list").waitFor();
    assert.equal(parseInt(await page.getByTestId("open-count").innerText()), before - 1);
    assert.equal(await page.getByRole("link", { name: /Tom Becker/ }).count(), 0);
    assert.equal(await page.getByRole("link", { name: /Marcus Ortega/ }).count(), 1);
  });
  await step("no sideways scroll, no page errors", async () => {
    await page.goto(BASE + "/demo#e/demo-1");
    await page.locator("#draft").waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
  });
}
await browser.close();
