// A library of 1,000 apps, through the web storage mirror (the synchronous in-memory copy that writes behind to IndexedDB): what installing, saving, listing,
// searching, backing up and starting a sync cost, in CPU time, against the budgets in scripts/perf-budgets.json (just over today's numbers: a slowdown fails CI).
// The same file is the nightly job's (`PERF_N=5000` for more). Change a budget only with the reason in the commit. See the table: `PERF_PRINT=1 npx vitest run test/perf-budget.test.ts`
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
// IndexedDB, in memory: the mirror's write-behind goes here (idb-keyval's own API)
vi.mock("idb-keyval", () => {
  const db = new Map<string, string>();
  return { createStore: () => db, entries: async () => [...db], get: async (k: string) => db.get(k), set: async (k: string, v: string) => void db.set(k, v), setMany: async (e: [string, string][]) => e.forEach(([k, v]) => db.set(k, v)), del: async (k: string) => void db.delete(k), clear: async () => db.clear() };
});

const N = Number(process.env.PERF_N) || 1000;
const budgets = JSON.parse(readFileSync("scripts/perf-budgets.json", "utf8")) as Record<string, number>;
const rows: [string, number, number][] = [];
/** How slow this machine is right now: CPU ms for a fixed workload, against the 80 ms it takes on a quiet M-series Mac. A full suite in
 * parallel makes every CPU millisecond ~3× dearer (shared caches, thermal limits), so budgets scale by it — never below 1, so a fast machine can't hide a regression. */
const REF_MS = 80;
const load = (() => { const work = () => { let x = 0; for (let i = 0; i < 2e5; i++) x += JSON.parse(JSON.stringify({ i, s: "abcdefgh".repeat(4) })).i; return x; };
  let best = Infinity; for (let i = 0; i < 5; i++) { const t = process.cpuUsage(); work(); const { user, system } = process.cpuUsage(t); best = Math.min(best, (user + system) / 1000); }
  return Math.max(1, best / REF_MS); })();
/** CPU milliseconds (not wall time: a loaded machine must not fail it) for the best of `runs` runs. */
const cpu = (name: string, f: () => unknown, runs = 3) => {
  let best = Infinity;
  for (let i = 0; i < runs; i++) { const t = process.cpuUsage(); f(); const { user, system } = process.cpuUsage(t); best = Math.min(best, (user + system) / 1000); }
  rows.push([name, best, budgets[name] * (N / 1000) * load]);
  return best;
};
afterAll(() => { if (process.env.PERF_PRINT) console.log(`\n| ${N} apps | ms | budget |\n|---|--:|--:|\n${rows.map(([k, ms, b]) => `| ${k} | ${ms.toFixed(1)} | ${b.toFixed(0)} |`).join("\n")}\n`); });

const { mirror } = await import("@utopia/sync/storage");
const real = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: await mirror({ getItem: (k: string) => real.get(k) ?? null, setItem: (k: string, v: string) => void real.set(k, String(v)), removeItem: (k: string) => void real.delete(k), clear: () => real.clear(), key: (i: number) => [...real.keys()][i] ?? null, get length() { return real.size; } } as Storage) });
const { initialData, parsePackage } = await import("@utopia/runtime/package");
const { library } = await import("@utopia/device/device");
const { buildIndex, searchIndex } = await import("@utopia/runtime/search");
const { makeBackup } = await import("@utopia/device/backup");
const crdt = await import("@utopia/runtime/session/crdt");

// N apps cut from the catalog: each file again under a new id, with its starting data saved
const files = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort();
const originals = files.map((f) => parsePackage(JSON.parse(readFileSync(`apps/${f}`, "utf8"))));
const copy = (i: number) => { const p = structuredClone(originals[i % originals.length]); p.utopia.id = `${p.utopia.id}-${i}`; return p; };

describe(`${N} apps through the storage mirror`, { timeout: 300_000 }, () => {
  it("installs them all", () => {
    const apps = Array.from({ length: N }, (_, i) => copy(i));
    cpu("install all", () => { library.ids().forEach(library.remove); apps.forEach((p) => { library.install(p, ""); library.save(p.utopia.id, initialData(p)); library.grant(p.utopia.id); }); }, 1);
    expect(library.ids()).toHaveLength(N);
  });
  it("reads the library", () => {
    cpu("library.all()", () => library.all());
    expect(library.all()).toHaveLength(N);
  });
  it("saves one app's data (the mirror write)", () => {
    const id = library.ids()[N >> 1]; let n = 0;
    cpu("one save", () => library.save(id, { ...library.data(id), $perf: ++n }), 10);
    expect(library.data(id)!.$perf).toBe(n);
  });
  it("searches every app's lists", () => {
    const apps = library.all();
    cpu("build the search index", () => buildIndex(apps), 2);
    const index = buildIndex(apps);
    cpu("search (typo-tolerant)", () => searchIndex(index, "tasck", 50));
    expect(index.length).toBeGreaterThan(0);
  });
  it("makes a backup and a sync snapshot", () => {
    cpu("backup of everything", () => makeBackup(), 2);
    const snap = library.snapshot() as never;
    let store!: ReturnType<typeof crdt.seed>;
    cpu("sync: first CRDT store from the library", () => (store = crdt.seed(snap)), 1);
    const id = library.ids()[N >> 1], after = structuredClone(snap) as { data: Record<string, Record<string, unknown>> };
    after.data[id] = { ...after.data[id], $perf: 1 };
    cpu("sync: one app changed (edit)", () => crdt.edit(store, snap, after as never, () => Date.now()), 1);
    expect(Object.keys(makeBackup().apps)).toHaveLength(N);
  });
  it.skipIf(process.env.UTOPIA_COVERAGE)("stays within the budgets", () => { // not under coverage: instrumented code runs far slower than any budget; the test shards check it plain
    const over = rows.filter(([name, ms, budget]) => !(ms <= budget) || !budgets[name]).map(([name, ms, budget]) => `${name}: ${ms.toFixed(0)} ms, budget ${budget} ms`);
    expect(over, "over budget (scripts/perf-budgets.json)").toEqual([]);
  });
});
