// Three devices of one person, one of which puts an app in another's place (ADR 0093) in the middle of random use (journeyWorld.ts): nothing typed is lost without a question, doubled or blank, and what was changed or deleted in the new app stays so.
// SEEDS=9005,9012 runs those; N and FROM a range; SAY=1 prints the count, and the lines deleted in the old app that the new one still has (a known, older fault, not red).
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { clock, cloud, device, dice, on, pass, rows, sync, type Dev } from "./support/journeyWorld";
import { parseV1 } from "./support/v1";

beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: clock.now }));
afterAll(() => void vi.useRealTimers());
const made = (id: string, meta: object = {}) => parseV1({ name: id, description: "d", utopia: { v: 1, id, ...meta }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const put = (d: Dev, app: string, items: object[]) => { on(d).save(app, { ...on(d).data(app), items } as never); pass(1000); };
type Fate = "live" | "dead" | "deleted in the old app";
async function life(seed: number) {
  const r = dice(seed), code = `rnd ${seed} apple river stone`, devs: Dev[] = [], log: string[] = [], fate = new Map<string, Fate>(), was = new Map<string, string[]>(); // `was`: each line's texts so far
  const type = (id: string, t: string) => { fate.set(t, "live"); was.set(id, [...(was.get(id) ?? []), t]); };
  const all = async (times: number) => { for (let i = 0; i < times; i++) for (const d of devs) await sync(d); };
  cloud.files.clear();
  for (const x of ["a", "b", "c"]) { const d = await device(x, code); d.disk.store.clear(); d.disk.keys.clear(); on(d).setSync({ relay: "folder-only", code }); devs.push(d); }
  on(devs[0]!).install(made("old")); put(devs[0]!, "old", ["s1", "s2"].map((id) => ({ id, text: id }))); type("s1", "s1"); type("s2", "s2"); await all(2);
  let v = 0, replaced = false;
  for (let i = 0; i < 26; i++) {
    const d = devs[Math.floor(r() * 3)]!, app = on(d).get("new") ? "new" : "old", x = r(), list = rows(d, app), me = d.disk.name; pass(1000 + Math.floor(r() * 60_000));
    if (!on(d).get(app)) { await sync(d); continue; }
    if (x < 0.35) { log.push(`${me} syncs`); await sync(d); }
    else if (x < 0.45 && !replaced && i > 3) { replaced = true; log.push(`${me} replaces`); on(d).install(made("new", { replaces: ["old"] }), undefined, true); }
    else if (x < 0.7) { const t = `v${++v}`; log.push(`${me} ${app} adds i${v}=${t}`); type(`i${v}`, t); put(d, app, [...list, { id: `i${v}`, text: t }]); }
    else if (x < 0.85 && list.length) {
      const o = list[Math.floor(r() * list.length)]!, t = `v${++v}`; log.push(`${me} ${app} ${o.id} ${o.text}->${t}`);
      fate.set(o.text, "dead"); type(o.id, t); put(d, app, list.map((y) => (y === o ? { ...y, text: t } : y)));
    } else if (list.length) {
      const o = list[Math.floor(r() * list.length)]!; log.push(`${me} ${app} deletes ${o.id}=${o.text}`); fate.set(o.text, "dead");
      if (app === "old") for (const t of was.get(o.id) ?? []) if (fate.get(t) === "dead") fate.set(t, "deleted in the old app");
      put(d, app, list.filter((y) => y !== o));
    }
  }
  if (!replaced) return { end: [] as string[], known: 0, log, ran: false };
  await all(5);
  const seen = devs.map((d) => JSON.stringify(rows(d, "new").map((y) => `${y.id}=${y.text}`).sort())), asked = JSON.stringify(devs.map((d) => on(d).allConflicts())), here = rows(devs[0]!, "new").map((y) => y.text), end: string[] = [];
  const isAsked = (t: string) => asked.includes(`"${t}"`) || asked.includes(`\\"${t}\\"`);
  if (new Set(seen).size > 1) end.push(`apart ${seen.join(" ")}`);
  if (here.some((t) => t === undefined)) end.push("a blank line");
  if (new Set(here).size < here.length) end.push("a line twice");
  let known = 0;
  for (const [t, is] of fate) if (!isAsked(t)) {
    if (is === "live" && !here.includes(t)) end.push(`${t} is lost`);
    if (is === "dead" && here.includes(t)) end.push(`${t} is back`);
    if (is === "deleted in the old app" && here.includes(t)) known++;
  }
  return { end, known, log, ran: true };
}
const seeds = process.env.SEEDS?.split(",").map(Number) ?? Array.from({ length: Number(process.env.N ?? 15) }, (_, i) => Number(process.env.FROM ?? 9000) + i);
it("an app is replaced on one of three devices in the middle of random use", async () => {
  const red: string[] = []; let ran = 0, known = 0;
  for (const s of seeds) { const x = await life(s); if (x.ran) ran++; known += x.known; if (x.end.length) red.push(`seed ${s}: ${x.end.join("; ")}\n   ${x.log.join("\n   ")}`); }
  if (process.env.SAY) process.stderr.write(`${seeds.length} lives, ${ran} with a replacement, ${known} lines deleted in the old app still in the new one, ${red.length} red: ${red.map((x) => x.split("\n")[0]).join("\n")}\n`);
  expect(ran).toBeGreaterThan(0);
  expect(red.slice(0, 3).join("\n\n")).toBe("");
}, 600_000);
