// Contract conformance (K1). The gate behind `npm run contracts:check`, and the proof under it:
//  - the registry, the published schemas, the goldens and the migrations agree (problems() is empty);
//  - every golden of a contract's current major parses, validates and round-trips;
//  - what the code produces today (a backup, a sync wire, a run link, a conflict) validates against its published schema;
//  - a breaking change to a schema is told from an additive one, so a minor version that removes or narrows fails CI;
//  - data migrations from older formats lose nothing. data.sync.snapshot: a plain (pre-`crdt`) snapshot merges in whole. data.backup: the oldest shape (no folders, locks or vault) restores whole.
// N2's golden corpus (test/corpus.test.ts: app files and sync blobs of past releases) joins this once that lane merges; the corpus below is the small one K1 owns.
import { readFileSync, readdirSync } from "node:fs";
import { Ajv } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const secrets = new Map<string, string>();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void secrets.set(n, v) }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { makeBackup, parseBackup, restoreBackup } = await import("@utopia/device/backup");
const crdt = await import("@utopia/runtime/session/crdt");

// @ts-expect-error tsx-only script path
const { breaks, problems } = await import("../scripts/contracts.mts");
const { CONTRACTS } = await import("../contracts/registry");
const { ties } = await import("../contracts/schemas");
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const published = (id: string, v: string) => read(`docs/contracts/${id}/${v}.schema.json`);
const valid = (id: string, v: string, doc: unknown) => { const schema = published(id, v), ajv = new (/2020-12/.test(schema.$schema ?? "") ? Ajv2020 : Ajv)({ allErrors: true, strict: false }), ok = ajv.compile(schema); return ok(doc) ? [] : [ajv.errorsText(ok.errors)]; };
const live = (id: string) => CONTRACTS.find((c) => c.id === id)!;

describe("the contract registry", () => {
  it("agrees with the published schemas, goldens, migrations and generated docs (npm run contracts:check)", () => expect(problems()).toEqual([]));
  it("covers app, data, tool, action, build, game and the glue surfaces", () => expect(new Set(CONTRACTS.map((c) => c.surface))).toEqual(new Set(["app", "data", "tool", "action", "build", "game", "capability", "device", "session", "job", "auth", "egress"])));
  it("names the owner and the compatibility of every contract", () => {
    const index = read("contracts/index.json").contracts;
    expect(index.map((c: { id: string }) => c.id)).toEqual(CONTRACTS.map((c) => c.id));
    for (const c of index) expect([c.owner, c.compat.minor, c.compat.major, c.deprecation, c.url].every((x) => typeof x === "string" && x), c.id).toBe(true);
  });
  it("the app contract's version is the spec package's", () => expect(live("app.file").version).toBe(read("packages/spec/package.json").version));
});

describe("goldens", () => {
  it("each shape is the type its owner file exports (also checked by tsc)", () => expect(ties.every(Boolean)).toBe(true));
  const cases = CONTRACTS.flatMap((c) => (readdirSync(`contracts/goldens/${c.id}`).filter((v) => /^\d/.test(v))).flatMap((v) => readdirSync(`contracts/goldens/${c.id}/${v}`).map((f) => [c.id, v, f] as const)));
  it.each(cases)("%s@%s %s validates against its own version's schema, and (if same major) the current zod shape round-trips it", (id, v, f) => {
    const doc = read(`contracts/goldens/${id}/${v}/${f}`), c = live(id);
    expect(valid(id, v, doc)).toEqual([]);
    if (c.zod && v.split(".")[0] === c.version.split(".")[0]) expect(JSON.parse(JSON.stringify(c.zod.parse(doc)))).toEqual(doc);
  });
  it("every contract has a golden of its current version", () => { for (const c of CONTRACTS) expect(readdirSync(`contracts/goldens/${c.id}`), c.id).toContain(c.version); });
  it("a golden that breaks the schema is caught", () => {
    expect(valid("data.backup", "1.0.0", { utopia: "backup", v: 2 })).not.toEqual([]);
    expect(valid("action.runlink", "1.0.0", { app: "Bad Id", action: "add", event: {} })).not.toEqual([]);
    expect(valid("build.release-artifacts", "1.0.0", ["Utopia.zip"])).not.toEqual([]);
  });
});

describe("what the code writes today validates against the published schema", () => {
  const app = (f: string): UtopiaPackage => parsePackage(read(`apps/${f}.utopia.json`));
  beforeEach(() => {
    store.clear();
    secrets.clear();
    library.ids().forEach(library.remove);
    library.install(app("habits"));
    library.save("habits", { habits: [{ id: "a", name: "Run" }] });
  });
  it("a backup", () => { expect(valid("data.backup", live("data.backup").version, JSON.parse(JSON.stringify(makeBackup())))).toEqual([]); });
  it("a sealed backup", () => expect(valid("data.backup.sealed", live("data.backup.sealed").version, JSON.parse(JSON.stringify({ utopia: "backup", v: 1, k: 2, at: 1, sealed: "x" })))).toEqual([]));
  it("sync content (wire)", () => {
    const s = crdt.load();
    crdt.take(s, { order: ["habits"], data: { habits: { habits: [{ id: "a", name: "Run" }] } } });
    const w = JSON.parse(JSON.stringify(crdt.wire(s)));
    expect(valid("data.sync.snapshot", live("data.sync.snapshot").version, w)).toEqual([]);
    expect(w.v).toBe(Number(live("data.sync.snapshot").version.split(".")[0])); // the wire version is the contract's major
  });
  it("a conflict record", () => {
    const base = { data: { n: { notes: [{ id: "1", t: "a" }] } } }, mine = { data: { n: { notes: [{ id: "1", t: "mine" }] } } }, theirs = { data: { n: { notes: [{ id: "1", t: "theirs" }] } } };
    const found = crdt.differ(mine, theirs);
    expect(found.length).toBeGreaterThan(0);
    for (const c of found) expect(valid("data.conflict", live("data.conflict").version, JSON.parse(JSON.stringify(c)))).toEqual([]);
  });
  it("a run link (the parsed shape of utopia://run/habits/add?name=Run)", () => expect(valid("action.runlink", "1.0.0", { app: "habits", action: "add", event: { name: "Run" } })).toEqual([]));
  it("brand.json, app.json", () => {
    expect(valid("build.brand", "1.0.0", read("brand.json"))).toEqual([]);
    expect(valid("build.app-json", "1.0.0", read("app.json"))).toEqual([]);
  });
});

describe("migrations lose nothing", () => {
  it("data.sync.snapshot: a plain snapshot from before `crdt` merges in whole, and a newer wire is refused, not merged wrong", () => {
    const plain = read("contracts/goldens/data.sync.snapshot/2.0.0/plain-before-crdt.json"), s = crdt.load();
    crdt.take(s, plain);
    expect(crdt.snapshot(s)).toEqual(plain);
    expect(() => crdt.take(crdt.load(), { v: 99, crdt: [] })).toThrow(/newer Utopia/);
  });
  it.each([2, 3])("data.sync.snapshot: a wire of major %i, from before 2.8.8, is refused before anything is taken in (ADR 0198)", (v) => expect(() => crdt.late({ v, crdt: crdt.wire(crdt.load()).crdt })).toThrow(crdt.Past));
  it("data.sync.snapshot: a wire written by the previous major (v 4) is taken in whole", () => {
    const from = crdt.load();
    crdt.take(from, { order: ["habits"], data: { habits: { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Read" }] } } });
    const w = JSON.parse(JSON.stringify(crdt.wire(from))) as { v: number };
    w.v = 4; // 2.8.8 and 2.8.9
    expect(crdt.late(w as never)).toBeTruthy(); // written again as today's
    const to = crdt.load();
    crdt.take(to, w as never);
    expect(crdt.snapshot(to)).toEqual(crdt.snapshot(from));
  });
  it("data.backup: the oldest shape (no folders, locks or vault) restores every app and its data", () => {
    store.clear();
    library.ids().forEach(library.remove);
    library.install(parsePackage(read("apps/habits.utopia.json")));
    library.save("habits", { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Read" }] });
    const b = JSON.parse(JSON.stringify(makeBackup())) as Record<string, unknown>;
    delete b.folders; delete b.locks; delete b.vault; delete b.home; // what the first release wrote
    expect(valid("data.backup", "1.0.0", b)).toEqual([]);
    library.ids().forEach(library.remove);
    restoreBackup(parseBackup(JSON.stringify(b)), "replace");
    expect(library.ids()).toEqual(["habits"]);
    expect(library.data("habits")).toEqual({ habits: [{ id: "a", name: "Run" }, { id: "b", name: "Read" }] });
  });
});

describe("compatibility rule: what a minor version may change", () => {
  type S = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const base: S = { type: "object", required: ["id"], additionalProperties: false, properties: { id: { type: "string", maxLength: 10 }, kind: { enum: ["a", "b"] }, n: { type: "integer" } } };
  const next = (f: (s: S) => void) => { const s = structuredClone(base); f(s); return breaks(base, s); };
  it("allows additions and widening", () => {
    expect(next((s) => { s.properties.extra = { type: "string" }; })).toEqual([]);
    expect(next((s) => { s.properties.kind.enum = ["a", "b", "c"]; })).toEqual([]);
    expect(next((s) => { s.properties.id.maxLength = 20; })).toEqual([]);
    expect(breaks({ type: "string" }, { anyOf: [{ type: "string" }, { type: "number" }] })).toEqual([]);
    expect(breaks({ type: "integer" }, { type: "number" })).toEqual([]);
  });
  it("flags a removed property, a narrowed type, enum or bound, a new required key and closed objects", () => {
    expect(next((s) => { delete s.properties.n; })).toEqual(['/: "n" removed']);
    expect(next((s) => { s.properties.id.type = "number"; })).toHaveLength(1);
    expect(next((s) => { s.properties.kind.enum = ["a"]; })).toHaveLength(1);
    expect(next((s) => { s.properties.id.maxLength = 5; })).toHaveLength(1);
    expect(next((s) => { s.required.push("n"); })).toHaveLength(1);
    expect(breaks({ type: "object" }, { type: "object", additionalProperties: false })).toHaveLength(1);
    expect(breaks({ type: ["string", "number"] }, { type: "string" })).toHaveLength(1);
  });
  it("follows $ref into $defs, and survives a recursive schema", () => {
    const tree = (extra: object) => ({ $defs: { node: { type: "object", properties: { kids: { type: "array", items: { $ref: "#/$defs/node" } }, ...extra } } }, $ref: "#/$defs/node" });
    expect(breaks(tree({ a: { type: "string" } }), tree({ a: { type: "string" } }))).toEqual([]);
    expect(breaks(tree({ a: { type: "string" } }), tree({}))).toHaveLength(1);
    expect(breaks(tree({ a: { type: "string" } }), tree({ a: { type: "number" } }))).toHaveLength(1);
  });
});
