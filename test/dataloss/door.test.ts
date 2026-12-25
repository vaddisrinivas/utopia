// ADR 0119, S1: an app's data key is written in one place (device.ts, "the data door"), and the operations no other crash test covers are cut at every storage write.
// After the cut and a restart nobody's data is gone: it is in the app, or in History or Recently removed; and doing the same thing again finishes the work.
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { disk, fresh, restart, torn } from "./env";

vi.doMock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
const { Platform } = await import("react-native");
const { library } = await import("@utopia/device/device");
const { removeApp, resetData } = await import("@utopia/device/undo");
const { isLocked, relock, unlock } = await import("@utopia/sync/applock");
const { parsePackage } = await import("@utopia/runtime/package");
const { parseV1 } = await import("../support/v1");
const { CATALOG_ID } = await import("@utopia/runtime/package");
library.syncSoon = (() => undefined) as never;

const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const small = (id: string, replaces?: string[]) => parseV1({ name: id, description: "", utopia: { v: 1, id, ...(replaces && { replaces }) }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: {}, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const DATA = { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Swim" }] };
const has = (v: unknown) => JSON.stringify(v ?? null).includes('"Swim"');
const start = () => { fresh(); relock(); library.install(app("habits")); library.save("habits", DATA); };
/** Everywhere a person can still get the data from. */
const reachable = (...ids: string[]) => ids.some((id) => (library.ids().includes(id) && has(library.data(id))) || library.history(id).some((h) => has(h.data))) || library.trash().some((t) => has(t.data) || t.history.some((h) => has(h.data)));

type Case = { name: string; before?: () => (() => unknown) | void; op: () => unknown; ids?: string[]; done: () => boolean };
let undo: () => unknown = () => undefined;
const cases: Case[] = [
  { name: "reset data", op: () => library.reset("habits"), done: () => library.data("habits") === undefined },
  { name: "undo of reset data", before: () => (undo = resetData("habits")), op: () => undo(), done: () => has(library.data("habits")) },
  { name: "undo of removing an app", before: () => (undo = removeApp("habits")), op: () => undo(), done: () => has(library.data("habits")) },
  { name: "put a removed app back from Recently removed", before: () => void library.remove("habits"), op: () => library.untrash(library.trash()[0]!.at), done: () => has(library.data("habits")) },
  { name: "an app that replaces another takes its data over", before: () => { library.install(small("old")); library.save("old", DATA); library.remove("habits"); library.emptyTrash(); }, op: () => library.install(small("new", ["old"]), "", true), ids: ["old", "new"], done: () => has(library.data("new")) && !library.ids().includes("old") },
];

describe.each(["dead", "quota"] as const)("cut at every write (%s)", (mode) => {
  beforeEach(() => { fresh(); });
  it.each(cases)("$name: the data is still there, and trying again finishes", (c) => {
    const set = () => { start(); c.before?.(); };
    set(); disk.writes = 0; c.op();
    const n = disk.writes, bad: string[] = [];
    expect(n).toBeGreaterThan(0);
    expect(c.done(), "the whole operation").toBe(true);
    for (let k = 1; k <= n; k++) {
      set();
      Object.assign(disk, { writes: 0, failAt: k, mode, log: [] });
      try { c.op(); } catch { /* it may stop; losing data is what it may not */ }
      const at = `write ${k} of ${n} (${mode === "dead" ? disk.log.at(-1) : disk.log[k - 1]})`;
      restart();
      expect(torn(), at).toEqual([]);
      if (!reachable(...(c.ids ?? ["habits"]))) bad.push(`${at}: the data is gone`);
      try { if (!c.done()) c.op(); } catch { /* the same undo works once: the kept copy is the way back */ }
      if (!reachable(...(c.ids ?? ["habits"]))) bad.push(`${at}: gone after trying again`);
      if (c.ids && !c.done()) bad.push(`${at}: trying again did not finish`);
    }
    expect(bad).toEqual([]);
  });
});

describe.each(["dead", "quota"] as const)("a lock cut at every write (%s)", (mode) => {
  it.each([["on", true], ["off", false]] as const)("turned %s: the data opens after the restart, and the lock can be turned %s", async (_n, on) => {
    const was = Platform.OS;
    (Platform as { OS: string }).OS = "ios";
    try {
      const set = async () => { start(); library.keep("habits", "t"); if (!on) await library.setLock("habits", true); };
      await set(); disk.writes = 0; await library.setLock("habits", on);
      const n = disk.writes, bad: string[] = [];
      expect(n).toBeGreaterThan(0);
      for (let k = 1; k <= n; k++) {
        await set();
        Object.assign(disk, { writes: 0, failAt: k, mode, log: [] });
        try { await library.setLock("habits", on); } catch { /* it may stop */ }
        const at = `write ${k} of ${n} (${disk.log[k - 1]})`;
        restart(); relock();
        expect(torn(), at).toEqual([]);
        if (isLocked("habits")) await unlock("habits");
        if (!has(library.data("habits"))) bad.push(`${at}: ${JSON.stringify(library.data("habits"))}`);
        await library.setLock("habits", on);
        if (isLocked("habits") !== on) bad.push(`${at}: the lock is not ${on ? "on" : "off"} after trying again`);
        if (on) await unlock("habits");
        if (!has(library.data("habits"))) bad.push(`${at}: not readable after trying again`);
      }
      expect(bad).toEqual([]);
    } finally { (Platform as { OS: string }).OS = was; }
  });
});

/** Lines that write or delete an app's data key: by its name, or through a list of key kinds with "data" in it. */
const WRITES = /(?:write|commit|setItem|removeItem)\([^)]*`utopia:data:|\["(?:\w+", ")*data"(?:, "\w+")*\](?:\.forEach|\) (?:\{|ls))/;
describe("the data door", () => {
  it("is the only place that writes an app's data key", () => {
    const files = ["packages", "src"].flatMap((d) => (readdirSync(d, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/node_modules|\.gen\.ts$/.test(f)).map((f) => `${d}/${f}`));
    const found = files.flatMap((f) => readFileSync(f, "utf8").split("\n").filter((l) => WRITES.test(l)).map((l) => `${f}: ${l.trim().slice(0, 40)}`)).sort();
    expect(files.length).toBeGreaterThan(300);
    expect(found).toEqual([
      "packages/device/device.ts: commit(`utopia:data:${id}`, data);",
      "packages/device/device.ts: const copyData = (from: string, to: stri",
      "packages/device/device.ts: export const dropData = (id: string) => ",
      "packages/device/device.ts: if (!sure) return write(`utopia:data:${i",
    ]);
  });
  it("sees a write put back anywhere", () => {
    for (const l of ["write(`utopia:data:${id}`, x)", "ls().setItem(`utopia:data:${id}`, x)", '["pkg", "data", "grant"].forEach((k) => x)', 'for (const k of ["data", "history"]) { x }']) expect(WRITES.test(l), l).toBe(true);
    for (const l of ["read(`utopia:data:${id}`)", "lost(`utopia:data:${id}`)"]) expect(WRITES.test(l), l).toBe(false);
  });
});
