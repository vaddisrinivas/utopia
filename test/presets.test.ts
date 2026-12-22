// Presets: near-duplicate apps kept as small patches of one base app. Nothing may be lost: each expands to exactly the file it replaced
// (hash recorded when it was merged), answers to its old id, and an app installed before the merge keeps its data and is not offered as an update.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { check, initialData, parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { apply, canonical, diff, expand, presetOf, withPresets } from "@utopia/runtime/presets";
import { rev } from "@utopia/spec/sign";
import { fullFiles, presetFiles } from "../scripts/lib/catalog";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://u.test" } });
const { incoming, library } = await import("@utopia/device/device");

const sha = (p: unknown) => createHash("sha256").update(JSON.stringify({ ...(p as object), $schema: undefined })) /* the stamp is no part of the app */.digest("hex");
const originals: Record<string, string> = JSON.parse(readFileSync("test/fixtures/preset-originals.json", "utf8"));
const full = fullFiles(), presets = presetFiles();
const expanded = withPresets(full.map((f) => f.pkg), presets.map((p) => p.preset));
const mk = (id: string) => expanded.find((p) => p.utopia.id === id)!;
beforeEach(() => store.clear());

describe("diff and apply", () => {
  const a = { n: "x", list: [{ id: "a", v: 1 }, { id: "b", v: 2 }, { id: "c", v: 3 }], plain: [1, 2, 3], gone: true, deep: { k: ["p", "q"] } };
  const cases: Record<string, unknown> = {
    same: a,
    "an id-keyed item removed and one inserted": { ...a, list: [{ id: "a", v: 1 }, { id: "z", v: 9 }, { id: "c", v: 4 }] },
    "plain arrays shorter and longer": { ...a, plain: [1], deep: { k: ["p", "q", "r"] } },
    "a key removed and one added": { n: "y", list: a.list, plain: a.plain, deep: a.deep, extra: { "a/b": 1, "c~d": 2 } },
    "ids reordered": { ...a, list: [a.list[2], a.list[0], a.list[1]] },
  };
  it.each(Object.entries(cases))("%s: applying the diff gives the target, and leaves the base alone", (_, b) => {
    const before = JSON.stringify(a);
    expect(canonical(apply(a, diff(a, b)))).toBe(canonical(b));
    expect(JSON.stringify(a)).toBe(before);
  });
});

describe("RFC 6902 details", () => {
  it("add with '-' appends at the end of an array", () => {
    expect(apply({ l: [1, 2] }, [{ op: "add", path: "/l/-", value: 3 }])).toEqual({ l: [1, 2, 3] });
    expect(apply({ l: [] as number[] }, [{ op: "add", path: "/l/-", value: 1 }, { op: "add", path: "/l/-", value: 2 }])).toEqual({ l: [1, 2] });
  });
  it("keeps key order exactly: an add over an existing key stays in place, and a changed order of shared keys survives a diff", () => {
    expect(JSON.stringify(apply({ a: 1, b: 2, c: 3 }, [{ op: "add", path: "/b", value: 9, at: 2 }]))).toBe('{"a":1,"b":9,"c":3}');
    const a = { x: 1, y: { p: 1, q: 2 }, z: 3 }, b = { x: 1, y: { q: 2, p: 1 }, z: 3 };
    expect(JSON.stringify(apply(a, diff(a, b)))).toBe(JSON.stringify(b));
    const c = { z: 3, x: 1, n: 0 };
    expect(JSON.stringify(apply(a, diff(a, c)))).toBe(JSON.stringify(c));
  });
});

describe("the catalog's presets", () => {
  it("has some, each extending a full app, none extending another preset", () => {
    expect(presets.length).toBeGreaterThanOrEqual(8);
    for (const { id, preset } of presets) expect(full.some((f) => f.id === preset.extends), `${id} extends ${preset.extends}`).toBe(true);
  });
  it("expands to exactly the file it replaced, under its own id", () => {
    for (const { id, preset } of presets) {
      const got = expand(full.find((f) => f.id === preset.extends)!.pkg, preset);
      expect(got.utopia.id, id).toBe(id);
      expect(sha(got), `${id} is what it was before the merge`).toBe(originals[id]);
    }
    expect(Object.keys(originals).sort()).toEqual(presets.map((p) => p.id).sort()); // a preset has its record, and a record its preset
  });
  it("passes the format check, so every old id still installs", () => {
    for (const { id } of presets) expect(check(mk(id)), id).toEqual([]);
  });
  it("keeps a full file's app whole: presetOf then expand is the identity", () => {
    const [base, other] = [full.find((f) => f.id === "action-items")!.pkg, mk("meeting-action-items")];
    expect(sha(expand(base, presetOf(base, other)))).toBe(sha(other));
  });
});

describe("an app installed before the merge", () => {
  it("keeps its data, and the catalog's copy is the same revision (no update, no prompt)", () => {
    for (const { id } of presets) {
      store.clear();
      const old = parsePackage(mk(id)); // what the person installed: the file as it was
      library.install(old);
      const mine = { ...initialData(old), __mine: [{ id: "u1", note: `my own entry in ${id}` }] };
      library.save(id, mine);
      const listing = parsePackage(expand(full.find((f) => f.id === presets.find((p) => p.id === id)!.preset.extends)!.pkg, presets.find((p) => p.id === id)!.preset) as UtopiaPackage); // the catalog after the merge
      expect(incoming(listing).kind, id).toBe("same");
      expect(rev(listing), id).toBe(rev(library.get(id)!));
      expect(library.data(id), id).toEqual(mine);
    }
  });
});
