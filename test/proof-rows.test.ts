// Rows that were fixed without a test of their own (reports/PROOFROWS): each case fails when its fix is taken out.
import { existsSync, globSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluate, ROOT_SCOPE } from "@utopia/a2ui";
import { utopiaCatalogSpec } from "@utopia/runtime/package";
import restored from "./fixtures/restored-choices.json";
import sentences from "./fixtures/suiteb-words.json";

const json = (f: string) => JSON.parse(readFileSync(f, "utf8"));
const find = (o: unknown, hit: (v: Record<string, unknown>) => boolean): Record<string, unknown> | undefined => {
  if (!o || typeof o !== "object") return;
  if (!Array.isArray(o) && hit(o as Record<string, unknown>)) return o as Record<string, unknown>;
  for (const v of Object.values(o)) { const f = find(v, hit); if (f) return f; }
};

it("MYDAY-filter: To plan lists only what has no time and is not put off", () => {
  const view = find(json("apps/my-day.utopia.json"), (v) => v["@call"] === "view" && JSON.stringify(v).includes('"/view/open"') && JSON.stringify(v).includes('{"var":"time"}'));
  expect(view, "a view over /view/open filtered on time").toBeDefined();
  const tasks = [{ id: "a", time: "", someday: false }, { id: "b", someday: false }, { id: "c", time: "09:00", someday: false }, { id: "d", time: "", someday: true }];
  const out = evaluate(view, { data: { view: { open: tasks } } as never, scope: ROOT_SCOPE, functions: utopiaCatalogSpec.functions }) as { id: string }[];
  expect(out.map((t) => t.id)).toEqual(["a", "b"]);
});

// The families move (c0807633c, 0016f14b4) replaced these pickers of invented names by a typed name with a filter over the names entered.
const TYPED = ["aquarium-care.tank", "cat-care.cat"]; // a tank and a pet are typed, not picked from invented ones
const PEOPLE = ["bedtime-routine.kid", "family-wishlists.who", "kids-activities.kid", "list-share.by", "reward-chart.kid", "roommate-guests.host", "school-forms.kid", "school-run-list.kid", "school-supplies.kid", "screen-time.kid", "tooth-tracker.kid"];

it("CATALOG-choices: the fields that got their choices back are still pickers, in the spec and in the app", () => {
  const lost = Object.entries(restored as Record<string, string[]>).flatMap(([id, keys]) => {
    // an app that moved to a family template (59f0edbfd) keeps its fields in catalog/variants instead of a spec
    const spec = existsSync(`specs/apps/${id}.spec.json`) ? json(`specs/apps/${id}.spec.json`).variant : json(globSync(`catalog/variants/*/${id}.json`)[0]!);
    const fields = spec.fields as { key: string; type: string; options?: unknown[] }[], app = readFileSync(`apps/${id}.utopia.json`, "utf8");
    return keys.filter((k) => { const f = fields.find((x) => x.key === k); if (TYPED.includes(`${id}.${k}`)) return !(f?.type === "text" && app.includes(`"value":{"@path":"/draft/${k}"}`));
      return PEOPLE.includes(`${id}.${k}`) ? !(f?.type === "text" && app.includes('"/view/names"')) : !(f?.type === "choice" && f.options?.length && app.includes('"ChoicePicker"')); }).map((k) => `${id}.${k}`);
  });
  expect(lost).toEqual([]);
});

describe("docs say what the code does", () => {
  it("DOCS-macCal: the Mac reads and writes calendar repeat rules, and no page says it does not", () => {
    const docs = ["docs/guide/devices.md", "docs/guide/known-limits.md"].map((f) => readFileSync(f, "utf8"));
    expect(docs.filter((d) => /repeat rules are not read|Calendar events ignore repeat rules/.test(d))).toEqual([]);
    expect(docs[0]).toContain("repeat rules are read and written");
  });
  it("DOCS-firstclass: on the web, mail links open and there is no health data to read", async () => {
    // @ts-expect-error tsx-only script path
    const { build } = await import("../scripts/first-class.mts");
    const web = (id: string) => (build() as { rows: { kind: string; id: string; fine: { web: { cell: string } } }[] }).rows.find((r) => r.kind === "op" && r.id === id)?.fine.web.cell;
    expect([web("openUrl"), web("email"), web("health")]).toEqual(["web", "web", "n/a"]);
  });
});

it("SUITEB-words: the sentences added to the word lists are still there, in every language", () => {
  const dir = "src/shell/strings/words", en = json(`${dir}/en.json`) as string[];
  expect((sentences as string[]).filter((x) => !en.includes(x))).toEqual([]);
  const short = readdirSync(dir).filter((f) => f.endsWith(".json") && !["en.json", "more.json"].includes(f)).flatMap((f) => { const has = JSON.stringify(json(`${dir}/${f}`)); return (sentences as string[]).filter((x) => !has.includes(JSON.stringify(x))).map((x) => `${f}: ${x}`); });
  expect(short).toEqual([]);
});
