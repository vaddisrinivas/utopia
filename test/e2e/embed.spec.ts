// ADR 0107: an Embed page's scripts run under the production CSP (dist/ from `npm run build:web`) and in dev: the frame is embed.html with its own policy, and window.utopia reaches the app's data.
// E2E_URL=<dev server> runs the same check against `npm run web`.
import { readFileSync } from "node:fs";
import { check, poll, test, url } from "./fixtures";

const file = JSON.parse(readFileSync("apps/workspace-simple.utopia.json", "utf8")), id = "embed-probe";
const surface = file.messages[0].createSurface;
const html = `<p id="o">waiting</p><script>utopia.get("/greeting").then(function(v){document.getElementById("o").textContent="got:"+v})</script>`;
const pkg = { ...file, name: "Embed probe", messages: [{ ...file.messages[0], createSurface: { ...surface, components: [{ id: "root", component: "Column", children: ["e"] }, { id: "e", component: "Embed", html, height: 120 }], dataModel: { greeting: "hello-from-utopia" } } }], utopia: { ...file.utopia, id, permissions: [], data: { schema: { type: "object", properties: { greeting: { type: "string" } } }, sample: ["greeting"] }, actions: {} } };

test("an Embed whose script calls utopia.get shows the app's value, with no CSP violation", async ({ person }) => {
  const { ctx, page } = await person({ viewport: { width: 900, height: 700 } }), seen: string[] = [];
  await ctx.addInitScript({ content: `try { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("utopia:pkg:${id}", ${JSON.stringify(JSON.stringify(pkg))}); localStorage.setItem("utopia:apps", ${JSON.stringify(JSON.stringify([id]))}); localStorage.setItem("utopia:granted:${id}", "1"); } } catch {}` });
  page.on("console", (m) => /Content Security Policy|Refused to/i.test(m.text()) && seen.push(m.text().slice(0, 240)));
  await page.goto(`${url}/app/${id}`, { waitUntil: "networkidle" });
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content").catch(() => null);
  check(csp ? "the page's policy has no 'unsafe-inline' for scripts (the real build)" : "dev server: no policy on the page", !csp || !/script-src[^;]*'unsafe-inline'/.test(csp));
  const out = page.frameLocator("iframe[src*='embed.html']").frameLocator("iframe").locator("#o");
  check("the frame's script ran and read the app's data", await poll(async () => (await out.textContent().catch(() => "")) === "got:hello-from-utopia", 20000), (await out.textContent().catch(() => "no frame")) ?? "");
  check("no CSP violation", seen.length === 0, seen.join(" | "));
});
