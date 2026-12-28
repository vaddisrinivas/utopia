// What a person must be able to rely on in every built app (analysis APPS2, RUN): no typed word is lost, Sort by sorts, a reminder can be switched on, a lock covers all.
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { utopiaFunctions as U } from "@utopia/runtime/functions";
import { preloadLibs } from "@utopia/util/lazyLib";
import { KEPT } from "../scripts/lib/catalog";

const apps = new Map<string, any>(), kept = () => [...apps].filter(([id]) => KEPT.has(id)); // a test that names an app takes any; a walk takes the kept ones
const comps = (p: any, id: string): any[] => p.messages.find((m: any) => m.createSurface?.surfaceId === id)?.createSurface.components ?? [];
const uses = (x: unknown, path: string) => JSON.stringify(x ?? null).includes(`"${path}"`);
const open = (id: string, saved: any, native: (kind: string) => unknown = () => undefined, save: (d: any) => void = () => undefined) => new AppRuntime(apps.get(id) as UtopiaPackage, saved, { save, native: async (k: string) => native(k) } as never, true);
const spec = (id: string) => { for (const f of [`specs/apps/${id}.spec.json`, ...readdirSync("catalog/variants").map((d) => `catalog/variants/${d}/${id}.json`)]) try { const s = JSON.parse(readFileSync(f, "utf8")); return s.variant ?? s; } catch { /* the next place */ } };
beforeAll(async () => { await preloadLibs(); for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json"))) apps.set(f.replace(".utopia.json", ""), parsePackage(JSON.parse(readFileSync(`apps/${f}`, "utf8")))); }, 120_000);
afterEach(() => vi.useRealTimers());
const at = (d: string) => vi.useFakeTimers({ now: new Date(`${d}T09:00`), toFake: ["Date"] });

it("quick add keeps every word typed, in a field or in the title", async () => {
  at("2026-12-14");
  let n = 0;
  for (const [id, p] of apps) {
    const add = p.utopia.actions?.quick?.[0]?.else?.[0]; if (!add?.add) continue;
    const rt = open(id, undefined);
    await rt.run([{ set: "/ui/quick", to: "coffee $4.50 tomorrow @Ann #home" }], {}); await rt.run(p.utopia.actions.quick, {});
    const row = JSON.stringify((rt.data as any)[add.add.slice(1)][0]);
    for (const w of [/coffee/, /4\.50?\b/, /tomorrow|2026-12-15/, /Ann/, /home/]) expect(row, id).toMatch(w);
    n++;
  }
  expect(n).toBeGreaterThan(350);
}, 120_000);

it("every Sort by chip puts the list in that order", async () => {
  const bad: string[] = []; let n = 0;
  for (const [id, p] of kept()) {
    const chips = comps(p, "home").find((c) => c.id === "sorts"); if (!chips) continue;
    const list = Object.entries(p.utopia.lists ?? {}).find(([, f]) => chips.options.some((o: any) => o.value in (f as object))) as [string, Record<string, string>], keys = Object.keys(list[1]);
    const val = (t: string, k: number) => (t === "number" ? k * 9 : t === "date" ? `2026-0${k}-01` : t === "bool" ? false : `v ${k * 9}`);
    const rows = [1, 2, 3].map((i) => ({ id: `r${i}`, ...Object.fromEntries(keys.map((k, j) => [k, val(list[1][k], ((i * (1 + (j % 2)) + j) % 3) + 1)])) }));
    const rt = open(id, { [list[0]]: rows });
    for (const { value: k } of chips.options) {
      if (k === "_manual") continue;
      await rt.run([{ set: "/ui/sort", to: [k] }], {});
      const got = ((rt.data as any).view.list ?? []).map((r: any) => r[k]), up = JSON.stringify(got) === JSON.stringify((U.sort.run({ list: rows, by: k, numeric: true, locale: "en" }, {} as never) as any[]).map((r) => r[k]));
      const down = JSON.stringify([...got].reverse()) === JSON.stringify((U.sort.run({ list: rows, by: k, numeric: true, locale: "en" }, {} as never) as any[]).map((r) => r[k]));
      if (!up && !down) bad.push(`${id}:${k} ${JSON.stringify(got)}`);
    }
    n++;
  }
  expect(bad).toEqual([]); expect(n).toBeGreaterThan(22);
}, 300_000);

it("a reminder an app can send can be switched on where a row is added and edited", () => {
  const off = kept().filter(([, p]) => uses(p.utopia.actions, "/draft/remind")).flatMap(([id, p]) => p.messages.map((m: any) => m.createSurface).filter((s: any) => s && uses(s.components, "save") && s.components.some((c: any) => c.value?.["@path"]?.startsWith("/draft/")) && !uses(s.components, "/draft/remind")).map((s: any) => `${id}:${s.surfaceId}`));
  expect(off).toEqual([]);
});

it("a locked app shows nothing of its rows, in no tab, form or widget, and asks at every opening", async () => {
  let n = 0;
  for (const [id, p] of kept()) {
    if (!comps(p, "home").some((c) => c.id === "lock_row")) continue;
    const saved = { settings: { lock: true }, ui: { open: true } }; let kept: any; // as 2.8.7 saved an opened lock
    const rt = open(id, saved, () => true, (d) => { kept = d; }), view = () => (rt.data as any).view;
    expect(view().locked, id).toBe(true); expect(view().list, id).toEqual([]);
    for (const w of [...(p.utopia.widget ?? []), ...(p.utopia.contributes?.home?.lines ?? [])]) expect(w.value.split("/").slice(2).reduce((o: any, k: string) => o?.[k], view()), `${id} ${w.value}`).toBe("");
    for (const s of ["home", "add", "edit"]) for (const k of comps(p, s).find((c) => c.id === "root").children) if (!["head", "title"].includes(k)) expect(uses(comps(p, s).find((c) => c.id === k).visible, "/view/locked"), `${id} ${s} ${k}`).toBe(true);
    await rt.run(p.utopia.actions.unlock, {});
    expect(view().locked, id).toBe(false);
    expect(open(id, structuredClone(kept)).data.view, id).toMatchObject({ locked: true });
    n++;
  }
  expect(n).toBeGreaterThanOrEqual(18);
}, 120_000);

it("adds up no readings or ratings, and fills a number only with what it measures", () => {
  const bad: string[] = [];
  for (const [id, p] of kept()) {
    const v = spec(id), flat = new Set((v?.fields ?? []).filter((f: any) => f.sum === false).map((f: any) => f.key)), a = p.utopia.actions ?? {}, num = v?.fields?.find((f: any) => f.type === "number");
    JSON.stringify(p.utopia.computed ?? {}, (_, x) => { if (x?.["@call"] === "sum" && flat.has(x.args.field)) bad.push(`${id} sums ${x.args.field}`); return x; });
    JSON.stringify(p.messages, (_, x) => { if (x?.total === "sum" && flat.has(x.field)) bad.push(`${id} table totals ${x.field}`); return x; });
    if (a.hd_read && !(uses(a.hd_read, "weight") && num.unit === "kg")) bad.push(`${id} health`);
    if (a.timer_toggle && !v.timed && !/^(h|min)$/.test(num.unit)) bad.push(`${id} timer`); // `timed`: its minutes go into the number whatever the unit, as 2.8.7 did
    const tile = comps(p, "home").find((c) => c.id === "money_total"); if (tile && (v.fields.find((f: any) => f.key === p.utopia.computed["/view/s/money"].args.field) ?? num).unit !== "$") bad.push(`${id} money`);
    if (flat.size && num && flat.has(num.key) && comps(p, "home").some((c) => c.id === "scale_pick")) bad.push(`${id} scale`);
  }
  expect(bad).toEqual([]);
});

it("a daily tick is gone the next day, a weekly one the next week, and an edit does not bring it back", async () => {
  for (const [id, list, days] of [["meds-reminder", "doses", 1], ["nutri-vitamin-intake", "", 1], ["school-run-list", "", 7]] as const) {
    at("2026-12-14");
    const p = apps.get(id), l = list || Object.keys(p.utopia.lists)[0], key = Object.keys(p.utopia.lists[l]).find((k) => p.utopia.lists[l][k] === "bool")!;
    const rt = open(id, { [l]: [{ id: "a", [Object.keys(p.utopia.lists[l])[0]]: "x", [key]: false }] }), done = (r = rt) => (r.data as any).view.s.done;
    await rt.run(p.utopia.actions.toggle, { id: "a", v: false }); expect(done(), id).toBe(1);
    at(days === 1 ? "2026-12-15" : "2026-12-22");
    const next = open(id, structuredClone(rt.data)); expect(done(next), id).toBe(0);
    await next.run(p.utopia.actions.edit, { id: "a" }); await next.run(p.utopia.actions.save, {}); expect(done(next), id).toBe(0);
    await next.run(p.utopia.actions.toggle, { id: "a", v: false }); expect(done(next), id).toBe(1);
  }
});

it("counts a streak past 30 days, and a done row is no longer coming up", async () => {
  at("2026-12-14");
  const day = (i: number) => U.addDays.run({ date: "2026-12-14", days: -i }, {} as never), run = (n: number, from = 0, more = {}) => Array.from({ length: n }, (_, i) => ({ id: `${i}`, date: day(i + from), ...more }));
  expect((open("breathwork", { sessions: run(31) }).data as any).view.streak).toBe(31);
  expect((open("streak-gym-days", { workouts: [], [Object.keys(apps.get("streak-gym-days").utopia.lists)[0]]: [...run(3, 1, { done: true }), { id: "z", date: day(5), done: true }] }).data as any).view.s.streak).toBe(3);
  const car = apps.get("car-renewals"), [l, f] = Object.entries(car.utopia.lists)[0] as [string, Record<string, string>], date = Object.keys(f).find((k) => f[k] === "date")!, done = Object.keys(f).find((k) => f[k] === "bool")!;
  const soon = (x: object) => (open("car-renewals", { [l]: [{ id: "a", [date]: "2026-12-15", ...x }] }).data as any).view.s.soon;
  expect([soon({}), soon({ [done]: false }), soon({ [done]: true })]).toEqual([1, 1, 0]);
});

it("pulls a calendar and health data twice without doubling, times in hours, and counts this month against the limit", async () => {
  at("2026-12-14");
  const list = (id: string) => Object.keys(apps.get(id).utopia.lists)[0], rows = (rt: AppRuntime, id: string) => (rt.data as any)[list(id)];
  for (const [id, action, native] of [["chore-wheel", "pull_events", [{ title: "Bins", start: "2026-12-15" }, { title: "Bins", start: "2026-12-22" }]], ["weight-trend", "hd_read", [{ date: "2026-12-13", value: 70 }, { date: "2026-12-14", value: 71 }]]] as const) {
    const rt = open(id, { [list(id)]: [] }, () => native), go = () => rt.run(apps.get(id).utopia.actions[action], {});
    await go(); await go(); expect(rows(rt, id), id).toHaveLength(2);
  }
  const hours = open("timetrack-weekly-hours", { [list("timetrack-weekly-hours")]: [], ui: { t0: new Date(Date.now() - 90 * 60_000).toISOString() } });
  await hours.run(apps.get("timetrack-weekly-hours").utopia.actions.timer_toggle, {});
  expect(rows(hours, "timetrack-weekly-hours")[0]).toMatchObject({ hours: 1.5, date: "2026-12-14" });
  const l = list("allowance-tracker"), money = open("allowance-tracker", { settings: { limit: 1000 }, [l]: [{ id: "a", amount: 600, date: "2026-11-30" }, { id: "b", amount: 600, date: "2026-12-01" }] });
  expect(Number((money.data as any).view.s.left)).toBe(400);
});
