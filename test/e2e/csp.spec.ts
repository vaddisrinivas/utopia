// ADR 0048: the production build's Content-Security-Policy has no 'unsafe-eval'; with it intact Home boots, an app opens and a record saves, and the browser logs no CSP violation
// (Ajv's runtime compile is `new Function`: the validators are precompiled, scripts/validators-build.mjs). Run against the built `dist/` (npm run build:web), never a dev server.
import { allowIfAsked, check, poll, sample, test, url } from "./fixtures";

test("the real CSP, no unsafe-eval: Home boots, an app opens, a record saves, no violation", async ({ person }) => {
  const { page } = await person({ viewport: { width: 1200, height: 900 } }), seen: string[] = [];
  const noteIf = (t: string) => /Content Security Policy|unsafe-eval|EvalError|Refused to evaluate/i.test(t) && seen.push(t.slice(0, 240));
  page.on("console", (m) => noteIf(m.text()));
  page.on("pageerror", (e) => noteIf(e.message));
  await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.error(`Content Security Policy violation: ${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}:${e.columnNumber} ${e.sample}`)));
  await page.goto(url, { waitUntil: "networkidle" });
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  check("the build carries its CSP", !!csp && /script-src[^;]*'self'/.test(csp));
  check("the CSP has no 'unsafe-eval' (never add it)", !!csp && !/'unsafe-eval'/.test(csp));
  check("Home boots", await page.getByText("Edit Home").first().waitFor({ timeout: 30000 }).then(() => true, () => false));
  await page.goto(`${url}/app/habits`, { waitUntil: "networkidle" });
  await allowIfAsked(page);
  await sample(page);
  check("an app opens", await page.getByText("tick a habit").first().waitFor({ timeout: 15000 }).then(() => true, () => false));
  const left = () => page.evaluate(() => JSON.parse(localStorage.getItem("utopia:data:habits") ?? "{\"habits\":[]}").habits.filter((h: { done: boolean }) => !h.done).length);
  const before = await left();
  await page.getByText("⬜️").first().click();
  check("a record is saved", await poll(async () => (await left()) === before - 1, 8000));
  check("the browser logged no CSP violation or eval error", seen.length === 0, seen.join(" | "));
});

test("the real CSP: a Notes body types and persists (the editor page is served, not the SPA 404)", async ({ person }) => {
  const { page } = await person({ viewport: { width: 1100, height: 900 } }), seen: string[] = [];
  page.on("console", (m) => /Content Security Policy|unsafe-eval|EvalError|Refused to evaluate/i.test(m.text()) && seen.push(m.text().slice(0, 240)));
  const res = await page.request.get(`${url}/editor/index.html`);
  check("/editor/index.html is the editor page (a deploy that skipped build:editor serves the app's 404 page)", res.ok() && !(await res.text()).includes('http-equiv="Content-Security-Policy"'));
  await page.goto(`${url}/app/notes`, { waitUntil: "networkidle" });
  await allowIfAsked(page, 12000);
  await page.getByRole("button", { name: "New note" }).first().click();
  await page.getByLabel("Title").fill("CSP note");
  const pm = page.frameLocator("iframe[title=Editor]").locator(".ProseMirror");
  await pm.click();
  await page.keyboard.type("body under csp");
  check("the body shows what was typed", await poll(async () => (await pm.innerText()).includes("body under csp"), 8000));
  await page.waitForTimeout(600);
  await page.reload({ waitUntil: "networkidle" });
  await allowIfAsked(page, 12000);
  if (!(await page.getByLabel("Title").isVisible().catch(() => false))) await page.getByRole("button", { name: "CSP note" }).first().click(); // the app may reopen on the page itself
  check("the body survives a reload", await poll(async () => (await page.frameLocator("iframe[title=Editor]").locator(".ProseMirror").innerText().catch(() => "")).includes("body under csp"), 15000));
  check("no CSP violation or eval error", seen.length === 0, seen.join(" | "));
});
