// The behaviour gate: every catalog app's screens, actions, data round trip and expressions against its golden in test/golden/apps.
// A core rewrite step must keep it green. Changed an app, or the core, on purpose?   npm run golden:update
// One app: APPS=notes npx vitest run test/golden.[0-9].test.ts · shards: test/golden.<n>.test.ts import this body with GOLDEN_SHARD=n/6 · each app twice in one process: GOLDEN_TWICE=1
import { loadTypes } from "@utopia/runtime/typefns";
import { KEPT, catalogApps, catalogV2 } from "../scripts/lib/catalog";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined }));
// ids an app makes (uid, new rows) are random in use; here they count from 1 per test, so a walk records the same text every run
const ids = vi.hoisted(() => ({ n: 0 }));
vi.mock("@utopia/util/id", async (orig) => ({ ...(await orig<typeof import("@utopia/util/id")>()), newId: () => (++ids.n).toString(16).padStart(16, "0"), newUuid: () => (++ids.n).toString(16).padStart(16, "0") }));
// An app lock left open by one walk is remembered for the whole process (shut.ts): each test starts with every app shut, as a first walk does
beforeEach(async () => { ids.n = 0; const { setOwnOpen } = await import("@utopia/runtime/shut"); for (const id of catalog.keys()) setOwnOpen(id, false); });
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
// the headless path's device natives are the fake device too, gated by the app's own permissions
vi.mock("@utopia/device/device", async (orig) => {
  const real = await orig<typeof import("@utopia/device/device")>(), { fakeDevice } = await import("./fakeDevice");
  return { ...real, native: (kind: string, args: unknown, app = "") => { const p = real.library.get(app); return fakeDevice(p?.utopia.permissions, p?.utopia.hosts, {}, p?.utopia.connectors).native(kind, args); } };
});
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
await import("./sandbox");
const { fnNames, golden } = await import("./golden/harness");
const { parsePackage, utopiaCatalogSpec } = await import("@utopia/runtime/package");
const { pinned } = await import("./golden/pin");
const { exactIds } = await import("./golden/select");

const files = new Map(catalogV2().map((p) => [p.utopia.id, p]));
const catalog = new Map(catalogApps().map((p) => [p.utopia.id, p]));
const only = process.env.APPS?.split(",");
const [shard, of] = (process.env.GOLDEN_SHARD ?? "0/1").split("/").map(Number);
const picked = [...catalog.values()].filter((p, i) => i % of === shard && (only ? only.some((o: string) => p.utopia.id.startsWith(o)) : KEPT.has(p.utopia.id)));
const exact = exactIds([...catalog.keys()]); // flagships + one per family: an exact golden file; the rest are held to invariants (below)
const apps = picked.filter((p) => exact.has(p.utopia.id)), rest = picked.filter((p) => !exact.has(p.utopia.id));
const counts = { screens: 0, nodes: 0, actions: 0, headless: 0, expressions: 0 };

let unpin: () => void;
beforeAll(async () => { unpin = pinned(); await loadTypes(); }); // money, date, phone and unit libraries are in before the first migration computes a view
afterAll(() => {
  unpin();
  console.log(`golden: ${apps.length} exact + ${rest.length} by invariants, ${counts.screens} screens (${counts.nodes} nodes), ${counts.actions} actions (${counts.headless} headless), ${counts.expressions} expressions`);
});

it.each(apps.map((p) => [p.utopia.id, p] as const))("%s", async (id, pkg) => {
  store.clear();
  const text = await golden(pkg, (a) => catalog.get(a), counts);
  if (process.env.GOLDEN_TWICE) expect(await golden(pkg, (a) => catalog.get(a), { ...counts }), `${id} is the same on a second run`).toBe(text);
  await expect(text).toMatchFileSnapshot(`golden/apps/${id}.txt`);
}, 240000); // a big app (Fitness, 650 KB since L33a) walks for over a minute on a loaded machine

const sortKeys = (v: unknown): unknown => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])])) : v);
/** Spec 2 (ADR 0037): each app's file, loaded the way the runtime loads it (parsePackage), behaves exactly as its golden says. */
it.each(apps.map((p) => [p.utopia.id] as const))("%s via spec 2", async (id) => {
  store.clear();
  const v2 = files.get(id)!;
  expect((v2 as { spec?: string }).spec).toBe("2");
  expect(await golden(parsePackage(v2), (a) => catalog.get(a), { ...counts })).toBe(readFileSync(`test/golden/apps/${id}.txt`, "utf8"));
}, 240000);

/** Every other app: the same walk, once, through its spec 2 file; no snapshot, but the things a snapshot would have caught first (all 1,040 goldens had none of these). One test lists the failing apps. */
const invariants = (text: string): string[] => [
  /^open errors=/m.test(text) && "errors opening the app", / (failed|errors)=/.test(text) && "an action failed or raised",
  !/^reload same; reopen same$/m.test(text) && "data not the same after save and reload", !/^without \/.*: filled$/m.test(text) && "a missing key is not filled in",
  /^migrate 0→1: .*failures=/m.test(text) && "a migration failed", !/^newer data kept: 2$/m.test(text) && "newer data was not kept",
  !/^## screen /m.test(text) && "no screens", !/^## expressions ×/m.test(text) && "the walk did not finish",
].filter(Boolean) as string[];
if (rest.length) it(`other apps [shard ${shard + 1}/${of}]: spec 2 file loads, same package as the catalog, walk is clean`, async () => {
  const bad: string[] = [];
  for (const { utopia: { id } } of rest) {
    store.clear();
    const loaded = parsePackage(files.get(id)!), why = invariants(await golden(loaded, (a) => catalog.get(a), { ...counts }));
    if (JSON.stringify(sortKeys(loaded)) !== JSON.stringify(sortKeys(catalog.get(id)))) why.push("the spec 2 file loads to a different package than the catalog's");
    if (why.length) bad.push(`${id}: ${why.join("; ")}`);
  }
  expect(bad, "apps failing an invariant").toEqual([]);
}, 900_000);

/** The catalog: its components and functions, and how many apps use each (a swap must keep every used one). */
if (!only && shard === 0) it("catalog", async () => {
  const comps = new Map<string, number>(), fns = new Map<string, number>();
  for (const p of catalog.values()) {
    const types = new Set(p.messages.flatMap((m) => ("createSurface" in m ? m.createSurface.components ?? [] : "updateComponents" in m ? m.updateComponents.components : []).map((c) => c.component)));
    types.forEach((t) => comps.set(t, (comps.get(t) ?? 0) + 1));
    fnNames([p.messages, p.utopia.computed, p.utopia.actions, p.utopia.blocks]).forEach((f) => fns.set(f, (fns.get(f) ?? 0) + 1));
  }
  const { components, functions } = utopiaCatalogSpec;
  const lines = [
    `# catalog ${utopiaCatalogSpec.id}: apps using each`, "", `## components ×${components.size}`,
    ...[...components].sort().map((c) => `${c} ${comps.get(c) ?? 0}`),
    ...[...comps.keys()].filter((c) => !components.has(c)).sort().map((c) => `${c} ${comps.get(c)} (not in the catalog: a block)`),
    "", `## functions ×${Object.keys(functions).length}`,
    ...Object.entries(functions).sort(([a], [b]) => (a < b ? -1 : 1)).map(([n, f]) => `${n}: ${f.returnType}${f.requiresUserActivation ? " (needs a tap)" : ""} ${fns.get(n) ?? 0}`),
    ...[...fns.keys()].filter((f) => !(f in functions)).sort().map((f) => `${f} ${fns.get(f)} (unknown)`),
  ];
  await expect(`${lines.join("\n")}\n`).toMatchFileSnapshot("golden/catalog.txt");
});
