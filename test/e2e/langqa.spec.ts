// Language QA (L45, docs/roadmap RELEASE-2.7 §6b): the shell in each of the 15 languages plus the two pseudo-locales (en-XA accented and ~40% longer, ar-XB forced right-to-left),
// at phone width: a screenshot per screen in ~/.cache/utopia-shots/L45/ and a findings file (report.json) of truncation, horizontal overflow, direction and English left in a translated screen.
// Findings are written, not failed: the layout ones belong to the renderer (frozen for this lane). Hard fails: the page errors, or the direction not flipping for an RTL language.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { LANGUAGES } from "../../src/shell/strings/tables";
import { pseudoPack } from "../pseudo";
import { check, test } from "./fixtures";

const out = process.env.LANGQA_OUT ?? join(homedir(), ".cache/utopia-shots/L45"); // LANGQA_OUT keeps a run's shots and report.json apart from the last one
mkdirSync(out, { recursive: true });
const SCREENS = [["home", "/"], ["settings", "/settings"], ["discover", "/discover"]] as const;
const CODES = [...Object.keys(LANGUAGES), "en-XA", "ar-XB"];
const RTL = ["ar", "ar-XB"];
const file = join(out, "report.json");
const findings: Record<string, unknown[]> = existsSync(file) && process.env.LANGQA_KEEP ? JSON.parse(readFileSync(file, "utf8")) : {}; // LANGQA_KEEP=1 adds to the last report (a partial rerun)

test.afterAll(() => writeFileSync(file, JSON.stringify(findings, null, 1)));

/** What is wrong on the page now: boxes past the right/left edge, clipped text, and (for a translated language) visible English words. */
const inspect = () => {
  const vw = document.documentElement.clientWidth, bad: Record<string, string[]> = { overflow: [], clipped: [], english: [] };
  const text = (e: Element) => (e.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 50);
  for (const e of document.querySelectorAll("body *")) {
    const r = e.getBoundingClientRect(), st = getComputedStyle(e);
    if (!r.width || st.visibility === "hidden" || st.display === "none") continue;
    if (e.children.length === 0 && text(e) && (r.right > vw + 1 || r.left < -1)) bad.overflow.push(text(e));
    if (e.children.length === 0 && text(e) && e instanceof HTMLElement && e.scrollWidth > e.clientWidth + 1 && st.overflowX !== "visible" && e.clientWidth > 0) bad.clipped.push(text(e));
    if (e.children.length === 0 && /^[A-Za-z][a-z]{3,}( [A-Za-z][a-z]+)*$/.test(text(e)) && !/[⟦]/.test(text(e))) bad.english.push(text(e));
  }
  return { dir: document.documentElement.dir || getComputedStyle(document.body).direction, scrolls: document.documentElement.scrollWidth - vw, ...Object.fromEntries(Object.entries(bad).map(([k, v]) => [k, [...new Set(v)].slice(0, 12)])) };
};

for (const code of CODES)
  test(`shell in ${code}`, async ({ person }) => {
    const pseudo = code.includes("-X");
    const { page: p } = await person({
      label: code, viewport: { width: 390, height: 844 }, locale: pseudo ? "en-US" : code, timezoneId: "UTC", reducedMotion: "reduce",
      init: `try { ${pseudo ? `localStorage.setItem("utopia:langPacks", ${JSON.stringify(JSON.stringify({ [code]: (({ name, strings, rtl }) => ({ name, strings, rtl }))(pseudoPack(code === "ar-XB") as never) }))}); localStorage.setItem("utopia:lang", "${code}");` : `localStorage.setItem("utopia:lang", "${code}");`} } catch {}`,
    });
    for (const [name, path] of SCREENS) {
      await p.goto(path);
      await p.waitForLoadState("load");
      await p.waitForTimeout(2500); // the language's common words arrive a moment after start
      await p.screenshot({ path: join(out, `${code}-${name}.png`), animations: "disabled", caret: "hide" });
      const f = await p.evaluate(inspect);
      (findings[`${code}/${name}`] ??= []).push(f);
      if (RTL.includes(code)) check(`${code} ${name} is right-to-left`, f.dir === "rtl", String(f.dir));
    }
  });
