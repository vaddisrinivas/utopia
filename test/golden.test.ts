// The behaviour gate: every catalog app's screens, actions, data round trip and expressions against its golden in test/golden/apps.
// A core rewrite step must keep it green. Changed an app, or the core, on purpose?   npm run golden:update
// One app: APPS=notes npx vitest run test/golden.test.ts · a slice: GOLDEN_SHARD=1/4 · each app twice in one process: GOLDEN_TWICE=1
import { catalogApps, catalogV2 } from "../scripts/lib/catalog";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "web" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
// the headless path's device natives are the fake device too, gated by the app's own permissions
vi.mock("../packages/device/device", async (orig) => {
  const real = await orig<typeof import("../packages/device/device")>(), { fakeDevice } = await import("./fakeDevice");
  return { ...real, native: (kind: string, args: unknown, app = "") => { const p = real.library.get(app); return fakeDevice(p?.utopia.permissions, p?.utopia.hosts, {}, p?.utopia.connectors).native(kind, args); } };
});
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { fnNames, golden } = await import("./golden/harness");
const { parsePackage, utopiaCatalogSpec } = await import("../packages/runtime/package");
const { pinned } = await import("./golden/pin");

const catalog = new Map(catalogApps().map((p) => [p.utopia.id, p]));
const only = process.env.APPS?.split(",");
const [shard, of] = (process.env.GOLDEN_SHARD ?? "0/1").split("/").map(Number);
const apps = [...catalog.values()].filter((p, i) => i % of === shard && (!only || only.some((o: string) => p.utopia.id.startsWith(o))));
const counts = { screens: 0, nodes: 0, actions: 0, headless: 0, expressions: 0 };

let unpin: () => void;
beforeAll(() => void (unpin = pinned()));
afterAll(() => {
  unpin();
  console.log(`golden: ${apps.length} apps, ${counts.screens} screens (${counts.nodes} nodes), ${counts.actions} actions (${counts.headless} headless), ${counts.expressions} expressions`);
});

it.each(apps.map((p) => [p.utopia.id, p] as const))("%s", async (id, pkg) => {
  store.clear();
  const text = await golden(pkg, (a) => catalog.get(a), counts);
  if (process.env.GOLDEN_TWICE) expect(await golden(pkg, (a) => catalog.get(a), { ...counts }), `${id} is the same on a second run`).toBe(text);
  await expect(text).toMatchFileSnapshot(`golden/apps/${id}.txt`);
}, 60000); // a big app (Fitness: 105 actions over 211 computed values) walks for 15 s here, longer on a CI runner

/** Spec 2 (ADR 0037): each app's file, loaded the way the runtime loads it (parsePackage), behaves exactly as its golden says. */
const files = new Map(catalogV2().map((p) => [p.utopia.id, p]));
it.each(apps.map((p) => [p.utopia.id] as const))("%s via spec 2", async (id) => {
  store.clear();
  const v2 = files.get(id)!;
  expect((v2 as { spec?: string }).spec).toBe("2");
  expect(await golden(parsePackage(v2), (a) => catalog.get(a), { ...counts })).toBe(readFileSync(`test/golden/apps/${id}.txt`, "utf8"));
}, 60000);

/** The catalog: its components and functions, and how many apps use each (a swap must keep every used one). */
it.skipIf(only || shard !== 0)("catalog", async () => {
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
