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

const abs = (route: string) => (/^https?:/.test(route) ? route : `${url}${route}`);
const target = (p: Page, s: Extract<Step, { do: "tap" }>) => (s.role ? p.getByRole(s.role as "button", { name: s.text }) : p.getByText(s.text, { exact: false })).first();

async function run(p: Page, s: Step) {
  switch (s.do) {
    case "open":
    case "scan": // the code's URL is what a camera app hands the browser: open it, as a deep link
      await p.goto(abs(s.do === "open" ? s.route : s.url), { waitUntil: "networkidle" });
      return allowIfAsked(p, 1500);
    case "tap": return target(p, s).click();
    case "type": return p.getByLabel(s.label).fill(s.text);
    case "expect":
      if (s.url) await expect(p).toHaveURL(new RegExp(s.url));
      if (s.text) expect(await textHas(p, s.text), `page shows "${s.text}"`).toBe(true);
      return;
    case "assertNotice": return expect(await textHas(p, s.text), `notice "${s.text}"`).toBe(true);
  }
}

test.describe.configure({ mode: "parallel" });
test("journey files are found", () => expect(journeys.length, `no ${DIR}/*.json yet: the matrix has no journeys to run`).toBeGreaterThan(0));

for (const j of journeys)
  test(`journey ${j.id}`, async ({ person, device, browserName }) => {
    const cols = columnsOf(j);
    test.skip(!cols.includes("web") && !cols.includes(device), `${j.id} does not list ${device}`); // not a run on this column: no record, no cell
    const { page } = await person({ clip: true });
    let pass = false;
    try {
      for (const s of j.steps) await test.step(`${s.do} ${JSON.stringify(s)}`, () => run(page, s));
      pass = true;
    } finally {
      const base = { journey: j.id, commit, date: new Date().toISOString(), pass, "device-id": `${browserName}:${device}` };
      for (const column of [device, "web"]) record({ ...base, column });
    }
  });
