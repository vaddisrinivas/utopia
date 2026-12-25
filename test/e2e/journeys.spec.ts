// The shared journey interpreter for the web columns (docs/contributor/testing.md, Matrix): loads test/journeys/*.json and runs each journey on the
// web viewport this project stands for (web-phone / web-tablet / web-desktop, set by `device` in playwright.config.ts). Every run appends one record to
// test-results/matrix/<column>.jsonl, under the split column and under `web`, pass or fail. A failed step fails the test; nothing is skipped.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { Journey, RunRecord, Step } from "../journeys/journey";
import { allowIfAsked, expect, test, textHas, url } from "./fixtures";

const DIR = "test/journeys";
const journeys: Journey[] = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json")).flatMap((f) => [JSON.parse(readFileSync(`${DIR}/${f}`, "utf8")) as Journey | Journey[]].flat()).filter((j) => Array.isArray(j?.steps)) : [];
const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
const columnsOf = (j: Journey) => (Array.isArray(j.columns) ? j.columns : Object.keys(j.columns));

const record = (r: RunRecord) => {
  mkdirSync("test-results/matrix", { recursive: true });
  appendFileSync(`test-results/matrix/${r.column}.jsonl`, `${JSON.stringify(r)}\n`);
};

const DOMAIN = (JSON.parse(readFileSync("brand.json", "utf8")) as { domain: string }).domain;
const SECTIONS = (JSON.parse(readFileSync("src/shell/settings/map.json", "utf8")) as { sections: { title: string; debug?: string }[] }).sections.filter((s) => !s.debug).map((s) => s.title);
/** Where a journey's deep link opens in a browser: `utopia://home` is `/`, `utopia://app/notes` is `/app/notes`, and an address on the public web base is this test's own server. */
const abs = (link: string) => {
  const own = /^utopia:\/\/(.*)$/.exec(link)?.[1];
  if (own !== undefined) return `${url}/${own === "home" ? "" : own}`;
  if (link.startsWith(`https://${DOMAIN}/`)) return link.replace(`https://${DOMAIN}`, url);
  throw new Error(`not a link into the app: "${link.slice(0, 60)}"`);
};
const starts = (label: string) => new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`); // a row's name goes on with its own line: "Club Dues Track who has paid… Get"
const control = (p: Page, label: string) => (["button", "link", "tab", "menuitem"] as const).map((role) => p.getByRole(role, { name: starts(label) })).reduce((a, b) => a.or(b)).filter({ visible: true }).first();
const need = (s: Step, k: "target" | "text") => { if (!s[k]) throw new Error(`a "${s.do}" step needs ${k}`); return s[k]; };

async function run(p: Page, s: Step) {
  switch (s.do) {
    case "open":
    case "scan": // the code's URL is what a camera app hands the browser: open it, as a deep link
      await p.goto(abs(need(s, "target")), { waitUntil: "networkidle" });
      return /\/(app\/|open)/.test(p.url()) ? allowIfAsked(p, 5000) : undefined; // only an app asks; waiting for it on every Settings page took most of a run
    case "tap": return control(p, need(s, "target")).click();
    case "type": return p.getByLabel(need(s, "target"), { exact: true }).fill(need(s, "text"));
    case "expect": return expect(await textHas(p, need(s, "text")), `page shows "${s.text}"`).toBe(true);
    case "assertNotice": return expect(await textHas(p, need(s, "text")), `notice "${s.text}"`).toBe(true);
  }
}
/** The steps with their `{{…}}` filled in: once per Settings section where one is named. */
const passes = (steps: Step[]): Step[][] => {
  const name = "{{section-title}}", has = JSON.stringify(steps).includes(name);
  return has ? SECTIONS.map((title) => steps.map((s) => ({ ...s, ...(s.target && { target: s.target.replace(name, title) }), ...(s.text && { text: s.text.replace(name, title) }) }))) : [steps];
};

test.describe.configure({ mode: "parallel" });
test("journey files are found", () => expect(journeys.length, `no ${DIR}/*.json yet: the matrix has no journeys to run`).toBeGreaterThan(0));

for (const j of journeys)
  test(`journey ${j.id}`, async ({ person, device, browserName }) => {
    const cols = columnsOf(j);
    test.skip(!cols.includes("web") && !cols.includes(device), `${j.id} does not list ${device}`); // not a run on this column: no record, no cell
    let { page } = await person({ clip: true }), pass = false;
    try {
      for (const steps of passes(j.steps)) for (let s of steps) await test.step(JSON.stringify(s), async () => {
        if (s.target === "{{shared-url}}") { // what the share put on the clipboard, opened by the other person
          s = { ...s, target: await page.evaluate(() => (window as unknown as { __clip?: string }).__clip ?? "") };
          expect(s.target, "the share is a real https address").toMatch(new RegExp(`^https://${DOMAIN.replaceAll(".", "\\.")}/open#.`));
          if (j.twoDevice) ({ page } = await person({ label: "the other person", clip: true }));
        }
        await run(page, s);
      });
      pass = true;
    } finally {
      const base = { journey: j.id, commit, date: new Date().toISOString(), pass, "device-id": `${browserName}:${device}` };
      for (const column of [device, "web"]) record({ ...base, column });
    }
  });
