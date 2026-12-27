// An entry dated after today has not happened: it is not in today's total or balance. Every made app with a backward-looking date; the two whose dates look ahead on purpose count it.
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { open, shipped } from "./support/families";

type Props = Record<string, { format?: string }>;
type Raw = { computed?: Record<string, unknown>; shares?: string[]; schema?: { properties?: Record<string, { items?: { properties?: Props } }> } };
const made = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => f.slice(0, -12));
const TOTALS = ["/view/s/total", "/view/s/money"];

// Cash Flow is a forecast ("Upcoming money"); Payment Chaser's date is when to chase money that is already owed.
it("an entry dated tomorrow or later changes no total but a forecast's and a chase list's", () => {
  const off: string[] = []; let tried = 0;
  for (const id of made) {
    const data = (JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")).utopia.data ?? {}) as Raw;
    const keys = TOTALS.filter((k) => data.computed?.[k]), list = data.shares?.[0] ?? "", props = data.schema?.properties?.[list]?.items?.properties;
    const date = Object.entries(props ?? {}).find(([, f]) => f.format === "date")?.[0];
    if (!data.computed?.["/view/s/money"] || !data.computed?.["/view/trend"] || !props || !date) continue;
    const pkg = shipped(id), row = (i: string, day: string) => ({ ...Object.fromEntries(Object.keys(props).map((k) => [k, 7])), id: i, [date]: day });
    const totals = (rows: object[]) => { const a = open(pkg, { [list]: rows }); return JSON.stringify(keys.map((k) => a.at(k.slice(1)))); };
    tried++;
    if (totals([row("past", "2020-01-02"), row("later", "2099-01-02")]) !== totals([row("past", "2020-01-02")])) off.push(id);
  }
  expect(tried).toBeGreaterThan(30);
  expect({ n: off.length, off: off.join(" ") }).toEqual({ n: 2, off: "cash-flow invoice-payment-chaser" });
});
