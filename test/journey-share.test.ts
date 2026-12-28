// An app two people share, left and shared again, removed and put back, in random order (journeyWorld.ts): what somebody typed is on their own device in the end, in an app or a question, and while both are in the share both have it.
// a and c are one person's devices (their own folder), b is another person. SEEDS=3,8 runs those; N and FROM a range.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { clock, cloud, device, dice, Ledger, on, pass, rows, sync, type Dev } from "./support/journeyWorld";
import { parseV1 } from "./support/v1";

const made = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const APP = "notes";
let relay = "", server: { close(): void };
beforeAll(async () => {
  Object.assign(process.env, { RELAY_DIR: mkdtempSync(join(tmpdir(), "relay-journey-")), RELAY_RATE: "1000000" });
  const { relay: r } = await import("../scripts/relay.mts" as string); await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
  vi.useFakeTimers({ toFake: ["Date"], now: clock.now });
});
afterAll(() => { vi.useRealTimers(); server.close(); });
async function life(seed: number, removes: boolean) {
  const r = dice(seed), pick = <T,>(l: readonly T[]) => l[Math.floor(r() * l.length)]!, log: string[] = [], led = new Ledger(), by = new Map<string, string>();
  cloud.files.clear();
  const a = await device("a", `share ${seed} apple river stone`), b = await device("b", `share ${seed} other person stone`), c = await device("c", `share ${seed} apple river stone`), two = r() < 0.5, devs = two ? [a, b, c] : [a, b];
  const { shareText } = await import("@utopia/runtime/session/shared");
  const own = async (d: Dev) => { if (two && d !== b) await sync(d); }, theirs = async (d: Dev) => { pass(1000); if (on(d).shareOf(APP)) await on(d).syncShared(APP); pass(1000); }, inIt = (d: Dev) => { const s = on(d).shareOf(APP); return s?.code ? s.owner : undefined; };
  const together = () => !!inIt(a) && inIt(a) === inIt(b) && !!on(a).get(APP) && !!on(b).get(APP);
  const all = async (n: number) => { for (let i = 0; i < n; i++) for (const d of devs) { await theirs(d); await own(d); await theirs(d); } };
  const start = async () => { // a person's own app is kept as a copy when they join (sys/open.ts); "merge" is the games' own
    await on(a).share(APP, relay, "Asha"); const link = shareText(on(a).shareOf(APP)!); if (on(b).shareOf(APP)) await on(b).leave(APP);
    await on(b).join(link, "Ben", on(b).get(APP) ? "aside" : undefined); const me = on(b).shareOf(APP)!.me; await theirs(a); await on(a).admit(APP, me, "editor"); await theirs(b); await theirs(b);
  };
  on(a).install(made(APP)); on(a).save(APP, { items: [1, 2].map((i) => { const t = led.fresh(APP); by.set(t, "a"); return { id: `s${i}`, text: t }; }) } as never); await own(a); await own(c); await start(); await all(1);
  let row = 0;
  for (let i = 0; i < 18; i++) {
    const d = pick(devs), l = on(d), x = r(), me = d.disk.name, list = rows(d, APP), here = !!l.get(APP); pass(1000 + Math.floor(r() * 60_000));
    const save = (items: object[]) => on(d).save(APP, { ...on(d).data(APP), items } as never), typed = () => { const t = led.fresh(APP); by.set(t, me); return t; };
    if (x < 0.3) { log.push(`${me} syncs the share`); await theirs(d); } else if (x < 0.4) { log.push(`${me} syncs`); await own(d); }
    else if (!here) { const t = l.trash().find((y) => y.id === APP); if (t) { log.push(`${me} puts it back`); for (const y of (t.data as { items?: { text: string }[] })?.items ?? []) led.set(APP, [y.text], "free"); l.untrash(t.at); } }
    else if (x < 0.6 || !list.length) { const t = typed(), id = `n${++row}`; log.push(`${me} adds ${id}=${t}`); save([...list, { id, text: t }]); }
    else if (x < 0.75) { const i0 = pick(list), t = typed(); log.push(`${me} ${i0.id} ${i0.text}->${t}`); led.set(APP, [i0.text], "free"); save(list.map((y) => (y === i0 ? { ...y, text: t } : y))); }
    else if (x < 0.82) { const i0 = pick(list); log.push(`${me} deletes ${i0.id}=${i0.text}`); led.set(APP, [i0.text], "free"); save(list.filter((y) => y !== i0)); }
    else if (x < 0.9 && removes) { log.push(`${me} removes it`); led.set(APP, list.map((y) => y.text), "free"); l.remove(APP); }
    else if (d !== c && l.shareOf(APP)) { log.push(`${me} leaves`); await l.leave(APP); }
    else if (d === a && !l.shareOf(APP)) { log.push("a shares it again, b joins"); await start(); }
  }
  await all(3);
  const everywhere = (d: Dev) => JSON.stringify([on(d).ids().map((id) => on(d).data(id)), on(d).allConflicts(), on(d).trash().map((t) => t.data)]), end: string[] = [];
  for (const [t, f] of led.fate) if (f.is === "live") for (const d of devs) if (d.disk.name === by.get(t) || (d !== b && two && by.get(t) !== "b")) { const e = everywhere(d); if (!e.includes(`"${t}"`) && !e.includes(`\\"${t}\\"`)) end.push(`${t} of ${by.get(t)} is lost on ${d.disk.name}`); }
  if (together()) { const s = [a, b].map((d) => JSON.stringify(rows(d, APP).map((x) => `${x.id}=${x.text}`).sort())); if (s[0] !== s[1]) end.push(`apart: ${s.join(" ")}`); }
  if (two && on(a).get(APP) && on(c).get(APP)) { const s = [a, c].map((d) => JSON.stringify(rows(d, APP).map((x) => `${x.id}=${x.text}`).sort())); if (s[0] !== s[1]) end.push(`own apart: ${s.join(" ")}`); }
  return { end, log: [two ? "with a tablet" : "", ...log, `in the end ${together() ? "together" : "not together"}`], asked: devs.reduce((n, d) => n + on(d).conflicts().length, 0) };
}
const seeds = process.env.SEEDS?.split(",").map(Number) ?? Array.from({ length: Number(process.env.N ?? 6) }, (_, i) => Number(process.env.FROM ?? 1) + i);
const run = async (removes: boolean) => {
  const red: string[] = []; let asked = 0;
  for (const s of seeds) { const x = await life(s, removes).catch((e: Error) => ({ end: [`threw ${e.stack?.split("\n").slice(0, 6).join("\n")}`], log: [] as string[], asked: 0 })); asked += x.asked; if (x.end.length) red.push(`seed ${s}: ${x.end.join("; ")}\n   ${x.log.join("\n   ")}`); }
  if (process.env.SAY) process.stderr.write(`${seeds.length} lives, ${asked} questions, ${red.length} red: ${red.map((x) => x.split("\n")[0]).join("\n")}\n`);
  expect(red.slice(0, 4).join("\n\n")).toBe("");
};
it("shared, left and shared again", () => run(false), 300_000);
it("with the app removed and put back", () => run(true), 300_000);
it("a late entry of a replaced app is asked about where others are in the new one, and reaches them only by a yes", async () => {
  cloud.files.clear(); const a = await device("a", "late apple river stone"), b = await device("b", "late other person stone"), c = await device("c", "late apple river stone"), { shareText } = await import("@utopia/runtime/session/shared"), next = { ...made("new"), utopia: { v: 1, id: "new", replaces: [APP] } } as never;
  const texts = (d: Dev, app: string) => rows(d, app).map((r) => r.text).sort(), theirs = async (d: Dev) => { pass(1000); await on(d).syncShared("new"); pass(1000); }, open = (d: Dev) => on(d).conflicts().filter((x) => !x.done), all = async () => { for (let i = 0; i < 4; i++) { await sync(c); await sync(a); await theirs(a); await theirs(b); } };
  on(a).install(made(APP)); on(a).save(APP, { items: [{ id: "one", text: "one" }] } as never); pass(1000); await sync(a); await sync(c);
  on(c).save(APP, { items: [...rows(c, APP), { id: "late", text: "late" }] } as never); pass(1000);
  on(a).install(next, undefined, true); pass(1000); await on(a).share("new", relay, "Asha"); const link = shareText(on(a).shareOf("new")!); await on(b).join(link, "Ben"); const me = on(b).shareOf("new")!.me; await theirs(a); await on(a).admit("new", me, "editor"); await theirs(b); await theirs(b);
  await all(); expect([texts(a, "new"), texts(b, "new")]).toEqual([["one"], ["one"]]); expect(JSON.stringify([rows(b, "new"), on(b).allConflicts()])).not.toContain("late");
  const asked = open(a).filter((x) => x.app === "new"); expect(asked.map((x) => x.other)).toContain("late"); const n = asked.length; await all(); expect(open(a).filter((x) => x.app === "new").length, "asked once").toBe(n);
  for (const q of asked) { on(a); if (open(a).some((x) => x.id === q.id)) on(a).settle(q.id!, "other"); pass(1000); }
  await all(); expect([texts(a, "new"), texts(b, "new"), rows(b, "new").find((r) => r.text === "late")?.id]).toEqual([["late", "one"], ["late", "one"], "late"]);
}, 60_000);
