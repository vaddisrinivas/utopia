// One of something is not "1 things", "1 notes" or "on 1 days".
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { basicFunctions, evaluate, ROOT_SCOPE } from "@utopia/a2ui";
import { utopiaFunctions } from "@utopia/runtime/functions";

type C = { id: string; text?: unknown };
const line = (file: string, find: string) => (JSON.parse(readFileSync(file, "utf8")).messages as { createSurface?: { components: C[] } }[]).flatMap((m) => m.createSurface?.components ?? []).find((c) => JSON.stringify(c.text ?? "").includes(find))!.text;
const say = (text: unknown, data: object) => String(evaluate(text as never, { data, scope: ROOT_SCOPE, functions: { ...basicFunctions, ...utopiaFunctions } } as never));

it("Home says 1 thing today", () => {
  const text = line("apps/system/start.utopia.json", "things today"), at = (today: number) => say(text, { $sys: { feed: { today, news: 2 } } });
  expect([at(1), at(3)]).toEqual(["1 thing today · 2 new", "3 things today · 2 new"]);
});

it("Notes says 1 note", () => {
  const text = line("apps/notes.utopia.json", "edited this week"), at = (count: number) => say(text, { view: { s: { count, pinned: 0, week: 1 } } });
  expect([at(1), at(2)]).toEqual(["1 note · 0 pinned · 1 edited this week", "2 notes · 0 pinned · 1 edited this week"]);
});

it("an app's settings say on 1 day", () => {
  expect(readFileSync("src/shell/sys/appsettings.ts", "utf8")).toContain('"Opened {n} times on 1 day"');
});

it("Sleep Log says its night count is of the last 7 days", () => {
  const text = line("apps/sleep-log.utopia.json", "${/view/n7}");
  expect(say(text, { view: { score7: 80, n7: 6 }, cfg: { goal: 8 } })).toContain("6 nights logged in the last 7 days");
});
