// Everything a person can do to an app, cut off by a full disk or a lost battery at each of its writes, and then both devices sync (journeyWorld.ts): what was there is in the app, in a question
// or in Recently removed on both, and the two devices agree. ONLY names one.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { clock, cut, device, near, on, pass, rows, type Dev } from "./support/journeyWorld";
import { parseV1 } from "./support/v1";

beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: clock.now }));
afterAll(() => void vi.useRealTimers());
const made = (id: string, meta: object = {}, name = id) => parseV1({ name, description: "d", utopia: { v: 1, id, ...meta }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
let a: Dev, b: Dev, n = 0;
const put = (d: Dev, app: string, ...t: string[]) => { on(d).save(app, { items: t.map((text) => ({ id: text, text })) } as never); pass(1000); };
const texts = (d: Dev, app: string) => rows(d, app).map((r) => r.text);
async function setup() {
  const code = `cut ${++n} apple river stone`; a = await device("a", code); b = await device("b", code);
  for (const id of ["app", "beside"]) { on(a).install(made(id)); put(a, id, "one", "two"); } near(a, b); near(a, b);
}
/** `next`: what the next start does by itself after it was cut off, and the app that then has both entries. `late`: what an app has on both in the end. */
type Op = { before?: () => unknown; run: () => unknown; next?: string; late?: [app: string, text: string] };
let kept: any;
const file = () => { on(a); return a.app.backup.parseBackup(a.app.backup.backupText(false, 0)); };
const OPS: Record<string, Op> = {
  "saving an entry": { run: () => on(a).save("app", { items: ["one", "two", "three"].map((t) => ({ id: t, text: t })) } as never) },
  "removing the app": { run: () => on(a).remove("app") },
  "undoing a removal": { before: () => { on(a); kept = a.app.undo.removeApp("app"); pass(1000); }, run: () => kept() },
  "undoing a removal the other device heard of": { before: () => { on(a); kept = a.app.undo.removeApp("app"); near(a, b); }, run: () => kept() },
  "undoing a removal of two apps": { before: () => { on(a); kept = a.app.undo.removeMany(["app", "beside"]); near(a, b); }, run: () => kept() },
  "undoing an emptied app": { before: () => { on(a); kept = a.app.undo.resetData("app"); near(a, b); }, run: () => kept() },
  "an app that takes this one's place": { run: () => on(a).install(made("new", { replaces: ["app"] }), undefined, true), next: "new" },
  "keeping a copy beside": { run: () => a.app.keepBeside("app") },
  "an update of the file": { run: () => on(a).install(made("app", {}, "Newer")) },
  "merging a backup": { before: () => { kept = file(); put(a, "app", "one"); near(a, b); }, run: () => a.app.backup.restoreBackup(kept, "merge") },
  "replacing by a backup": { before: () => { kept = file(); put(a, "app", "one", "two", "late"); near(a, b); }, run: () => a.app.backup.restoreBackup(kept, "replace") },
  "replacing by a backup without the app": { before: () => { on(a); const f = JSON.parse(a.app.backup.backupText(false, 0)); delete f.apps.app; delete f.data.app; kept = a.app.backup.parseBackup(JSON.stringify(f)); }, run: () => a.app.backup.restoreBackup(kept, "replace") },
  "bringing one app back from a backup": { before: () => { kept = file(); on(a).remove("app"); near(a, b); }, run: () => a.app.backup.restoreApp(kept, "app") },
  "taking in the other device's entries": { before: () => { put(b, "app", "one", "two", "three"); kept = on(b).nearWire(); }, run: () => on(a).nearTake(kept, true) },
  "taking in a late entry of an app that was replaced here": { late: ["new", "three"], before: () => { on(a).install(made("new", { replaces: ["app"] }), undefined, true); pass(1000); put(b, "app", "one", "two", "three"); on(b).nearTake(on(a).nearWire(), true); kept = on(b).nearWire(); }, run: () => on(a).nearTake(kept, true) },
  "taking in a removal": { before: () => { on(b).remove("app"); pass(1000); kept = on(b).nearWire(); }, run: () => on(a).nearTake(kept, true) },
  "taking in a new sync code": { run: () => on(a).setSync({ relay: "folder-only", code: "another code river stone" }) },
};
/** What can be found of the first two entries, wherever a person would look: "" when all of it. */
function missing(d: Dev) {
  const l = on(d), all = JSON.stringify([l.ids().map((id) => l.data(id)), l.allConflicts(), l.trash().map((t) => t.data), l.ids().map((id) => l.history(id))]);
  return ["one", "two"].filter((t) => !all.includes(t)).map((t) => `${t} is nowhere on ${d.disk.name}`);
}
const state = (d: Dev) => { const l = on(d); return JSON.stringify(l.ids().sort().map((id) => [id, l.get(id)?.name, texts(d, id).sort()])); };
for (const [name, op] of Object.entries(OPS)) if (!process.env.ONLY || name === process.env.ONLY) describe(name, () => {
  for (const mode of ["quota", "dead"] as const) it(`${mode === "dead" ? "the power cut" : "the disk full"} at any of its writes, then synced`, async () => {
    await setup(); await op.before?.(); on(a); a.disk.writes = 0; a.disk.fail = { at: -1, mode: "dead" }; await op.run(); a.disk.fail = undefined; const most = a.disk.writes, red: string[] = [];
    for (let k = 1; k <= most; k++) {
      await setup(); await op.before?.(); on(a); const { error } = await cut(a, mode, k, op.run), at = state(a), half = [at];
      const say = (x: string) => red.push(`${mode} at write ${k}/${most} (${(error as Error)?.message ?? "no error"}): ${x}`);
      for (const x of missing(a)) say(`${x} after the restart`);
      if (op.next) { on(a); await op.run(); if (texts(a, op.next).join() !== "one,two") say(`run again, ${op.next} has ${texts(a, op.next)}; left ${half}; Recently removed ${on(a).trash().map((t) => t.id)}`); }
      const heard = !on(b).get("beside"); if (!heard) put(b, "beside", ...texts(b, "beside"), "from b");
      for (let i = 0; i < 3; i++) near(a, b);
      if (state(a) !== state(b)) say(`apart: ${state(a)} / ${state(b)}`);
      for (const d of [a, b]) for (const x of missing(d)) say(x);
      if (op.late) for (const d of [a, b]) if (!texts(d, op.late[0]).includes(op.late[1])) say(`${op.late[1]} is not in ${op.late[0]} on ${d.disk.name}`);
      if (!heard && !texts(a, "beside").includes("from b") && on(a).get("beside")) say(`the other app's entry is lost ${half}`);
    }
    expect(red.join("\n")).toBe("");
  }, 300_000);
});
