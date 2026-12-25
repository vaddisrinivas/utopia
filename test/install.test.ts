// Taking in a shared app: what it is next to what's installed, what the person must choose, and what a link's data may do.
import { append as tAppend } from "@utopia/sync/transparency";
import { readFileSync } from "node:fs";
import { deflateSync, strToU8 } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type UtopiaPackage } from "@utopia/runtime/package";
import { parseV1 as parsePackage } from "./support/v1";
import { v1to2 } from "@utopia/spec/src/v1to2";
import { keygen, moveNote, recoveryNote, rev, revOf, sign, type KeyNote } from "@utopia/spec/sign";
import type { Snapshot } from "@utopia/sync/folder";
import { mergeSnapshots } from "./folderRound";
// @ts-expect-error tsx-only script path
import { loadApp } from "../scripts/devkit.mts";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://u.test" } }); // links are made on the web
const { counts, fromLink, incoming, library, linkFor, receive, STOLEN } = await import("@utopia/device/device");

const habits = (): UtopiaPackage => parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const other = (more: Partial<UtopiaPackage["utopia"]> = {}): UtopiaPackage => ({ ...habits(), name: "Not Habits", description: "Something else entirely", utopia: { ...habits().utopia, ...more } });
const mine = { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Read" }] };

beforeEach(() => store.clear());

describe("one function says what an incoming app is", () => {
  it("new, the same, an update from the pinned publisher, or another app on the same id", () => {
    const me = keygen();
    expect(incoming(habits()).kind).toBe("new");
    library.install(sign(habits(), me.secret));
    expect(incoming(sign(habits(), me.secret)).kind).toBe("same");
    expect(incoming(sign({ ...habits(), description: "v2" }, me.secret)).kind).toBe("update");
    expect(incoming(other())).toMatchObject({ kind: "other", replace: false, copy: "habits-2" }); // unsigned, over a pinned app
    expect(incoming(sign(other(), keygen().secret))).toMatchObject({ kind: "other", replace: false });
    store.clear();
    library.install(habits()); // nothing pinned: any changed file might be another app
    expect(incoming(other())).toMatchObject({ kind: "other", replace: true });
    expect(() => incoming({ ...sign(habits(), me.secret), name: "x" })).toThrow(/changed after it was signed/);
  });

  it("a new app with no data opens as before, and the same app installs nothing", () => {
    expect(receive({ pkg: habits() })).toBe("habits");
    expect(library.ids()).toEqual(["habits"]);
    library.save("habits", mine);
    expect(receive({ pkg: habits() })).toBe("habits");
    expect(library.data("habits")).toEqual(mine);
  });

  it("an update from the pinned publisher installs, keeps data, and keeps consent unless it asks for more", () => {
    const me = keygen();
    receive({ pkg: sign(habits(), me.secret) });
    library.save("habits", mine);
    library.grant("habits");
    receive({ pkg: sign({ ...habits(), description: "v2" }, me.secret) });
    expect(library.get("habits")!.description).toBe("v2");
    expect(library.granted("habits")).toBe(true);
    receive({ pkg: sign({ ...habits(), utopia: { ...habits().utopia, permissions: ["share", "location"] } }, me.secret) });
    expect(library.granted("habits")).toBe(false);
    expect(library.data("habits")).toEqual(mine);
  });
});

describe("another app on an installed id waits for the person", () => {
  beforeEach(() => (library.install(habits()), library.save("habits", mine), library.grant("habits")));

  it("installs nothing until chosen, and shows what the new one asks for that the old didn't", () => {
    const evil = other({ permissions: ["share", "location", "web"], hosts: ["evil.example"], uses: ["money/expenses"] });
    expect(incoming(evil).more).toEqual({ permissions: ["location", "web"], hosts: ["evil.example"], uses: ["money/expenses"], reads: [], writes: [], subscribes: [], shares: [], schedule: [], connectors: [] });
    expect(() => receive({ pkg: evil })).toThrow(/choose Replace or Keep both/);
    expect(library.get("habits")!.name).toBe("Habits");
    expect(library.granted("habits")).toBe(true);
  });

  it("Replace keeps the data and resets consent, even when it asks for nothing more", () => {
    expect(receive({ pkg: other() }, { app: "replace" })).toBe("habits");
    expect(library.get("habits")!.name).toBe("Not Habits");
    expect(library.data("habits")).toEqual(mine);
    expect(library.granted("habits")).toBe(false);
  });

  it("Keep both installs beside it as <id>-2 (then -3), and leaves the first alone", () => {
    expect(receive({ pkg: other() }, { app: "both" })).toBe("habits-2");
    expect(receive({ pkg: other({ icon: "🐙" }) }, { app: "both" })).toBe("habits-3");
    expect(library.get("habits-2")).toMatchObject({ name: "Not Habits 2", utopia: { id: "habits-2" } });
    expect(library.data("habits-2")).toBeUndefined();
    expect(library.get("habits")!.name).toBe("Habits");
    expect(library.granted("habits")).toBe(true);
  });

  it("a pinned app can't be replaced by another publisher, but a signed stranger can sit beside it", () => {
    store.clear();
    library.install(sign(habits(), keygen().secret));
    library.grant("habits");
    const stranger = sign(other(), keygen().secret);
    expect(() => receive({ pkg: stranger }, { app: "replace" })).toThrow(/isn't from the publisher/);
    expect(library.get("habits")!.name).toBe("Habits");
    expect(library.granted("habits")).toBe(true);
    expect(receive({ pkg: stranger }, { app: "both" })).toBe("habits-2");
    expect(library.signer("habits-2")).toBe(""); // its signature covered the other id
  });
});

describe("library.install resets consent when the new file asks for more", () => {
  it("a new permission, host or other app's data", () => {
    const up = (u: Partial<UtopiaPackage["utopia"]>) => (library.grant("habits"), library.install({ ...habits(), utopia: { ...habits().utopia, ...u } }), library.granted("habits"));
    library.install(habits());
    expect(up({ icon: "🌱" })).toBe(true);
    expect(up({ permissions: [] })).toBe(true); // asking for less is fine
    expect(up({ permissions: ["share", "camera"] })).toBe(false);
    expect(up({ permissions: ["share", "camera", "web"], hosts: ["openlibrary.org"] })).toBe(false);
    expect(up({ permissions: ["share", "camera", "web"], hosts: ["openlibrary.org"], uses: ["food/meals"] })).toBe(false);
    expect(up({ permissions: ["share", "camera", "web"], hosts: ["openlibrary.org"], uses: ["food/meals"] })).toBe(true);
  });
});

describe("data in a link is never merged silently", () => {
  const theirs = { habits: [{ id: "c", name: "Swim" }], goal: 3 };
  beforeEach(() => (library.install(habits()), library.save("habits", mine)));

  it("counts items per list, and leaves your data alone unless you choose", () => {
    const got = fromLink(linkFor(habits(), theirs));
    expect(counts(got.data)).toEqual([["habits", 1]]);
    receive(got);
    expect(library.data("habits")).toEqual(mine);
    receive(got, { data: "ignore" });
    expect(library.data("habits")).toEqual(mine);
  });

  it("Add merges into yours, Replace swaps yours for it", () => {
    receive({ pkg: habits(), data: theirs }, { data: "add" });
    expect(library.data("habits")).toEqual({ habits: [{ id: "c", name: "Swim" }, ...mine.habits], goal: 3 });
    receive({ pkg: habits(), data: theirs }, { data: "replace" });
    expect(library.data("habits")).toEqual(theirs);
  });

  it("with Keep both, the data goes to the copy", () => {
    expect(receive({ pkg: other(), data: theirs }, { app: "both", data: "add" })).toBe("habits-2");
    expect(library.data("habits-2")).toEqual(theirs);
    expect(library.data("habits")).toEqual(mine);
  });
});

describe("links have limits", () => {
  const z = (v: unknown) => `x/open#z${Buffer.from(deflateSync(strToU8(JSON.stringify(v)), { level: 9 })).toString("base64url")}`;

  it("refuses over the file limit (4 MB) of data", () => {
    const big = { habits: Array.from({ length: 70_000 }, (_, i) => ({ id: `h${i}`, name: "x".repeat(60) })) };
    expect(() => fromLink(z({ pkg: v1to2(habits()), data: big }))).toThrow(/too big to open: \d+\.\d MB; the limit is 4 MB/);
    expect(fromLink(z({ pkg: v1to2(habits()), data: mine })).data).toEqual(mine);
  });

  it("refuses a link over 8 MB, or one that inflates past 4 MB, before reading it", () => {
    expect(() => fromLink(`x/open#z${"A".repeat(8_400_000)}`)).toThrow("This is too big to open");
    const bomb = `x/open#z${Buffer.from(deflateSync(new Uint8Array(50_000_000), { level: 9 })).toString("base64url")}`;
    expect(bomb.length).toBeLessThan(100_000);
    expect(() => fromLink(bomb)).toThrow("This is too big to open");
    expect(() => fromLink(z({ pkg: v1to2(habits()), pad: "y".repeat(4_300_000) }))).toThrow("This is too big to open");
  });
});

describe("a downloaded app must match its listing", () => {
  const served = (pkg: object) => vi.stubGlobal("fetch", async () => ({ text: async () => JSON.stringify(v1to2(pkg as never)) }));
  const published = (): UtopiaPackage => { const p = habits(); return { ...p, utopia: { ...p.utopia, rev: rev(p) } }; }; // as publish.mts writes it
  const entry = (p: UtopiaPackage, rev?: string) => ({ ...p, utopia: { ...p.utopia, rev }, url: "https://x.test/a.json" });
  const nope = "This download doesn't match its listing";

  it("accepts the file the listing describes", async () => {
    const pkg = published();
    served(pkg);
    expect((await library.fetchApp(entry(pkg, pkg.utopia.rev))).utopia.id).toBe("habits");
  });
  it("refuses another id, or the same id with other content", async () => {
    const pkg = published();
    served({ ...pkg, utopia: { ...pkg.utopia, id: "evil" } });
    await expect(library.fetchApp(entry(pkg, pkg.utopia.rev))).rejects.toThrow(nope);
    served({ ...pkg, description: "swapped", utopia: { ...pkg.utopia } }); // keeps the listed rev, content differs
    await expect(library.fetchApp(entry(pkg, pkg.utopia.rev))).rejects.toThrow(nope);
    served(pkg);
    await expect(library.fetchApp(entry(pkg, "000000000000"))).rejects.toThrow(nope);
  });
  it("a listing without rev still works, but its id must match", async () => {
    const pkg = published();
    served(pkg);
    expect((await library.fetchApp(entry(pkg))).utopia.id).toBe("habits");
    served({ ...pkg, utopia: { ...pkg.utopia, id: "evil" } });
    await expect(library.fetchApp(entry(pkg))).rejects.toThrow(nope);
  });
  it("a bundled listing (a phone ships the spec 2 files, no url) is compiled on Get, so its computed values and functions arrive", async () => {
    const raw = JSON.parse(readFileSync("apps/workspace.utopia.json", "utf8"));
    expect(Object.keys((await library.fetchApp(raw)).utopia.computed ?? {})).toContain("/view/ws/open");
  });
  it("from a signed index, the file must be signed by the index's publisher", async () => {
    const me = keygen(), pkg = published();
    served(sign(pkg, me.secret));
    expect((await library.fetchApp({ ...entry(pkg, pkg.utopia.rev), by: me.key })).utopia.id).toBe("habits");
    served(sign(pkg, keygen().secret));
    await expect(library.fetchApp({ ...entry(pkg, pkg.utopia.rev), by: me.key })).rejects.toThrow(nope);
    served(pkg);
    await expect(library.fetchApp({ ...entry(pkg, pkg.utopia.rev), by: me.key })).rejects.toThrow(nope);
  });
  it("the published catalog is still spec 1: a signed spec 1 file installs (checked on its own bytes), an unsigned or tampered one doesn't", async () => {
    const v1 = JSON.parse(JSON.stringify(habits())) as UtopiaPackage; // a plain spec 1 file, as the catalog holds it (not tied to the spec 2 file habits() came from)
    const me = keygen(), file = sign(v1, me.secret), listed = revOf(file);
    const raw = (j: object) => vi.stubGlobal("fetch", async () => ({ text: async () => JSON.stringify(j) })); // served as published, not converted
    raw(file);
    const got = await library.fetchApp({ ...entry(habits(), listed), by: me.key });
    expect([got.utopia.id, got.utopia.rev]).toEqual(["habits", listed]); // keeps the listed rev, so it isn't "Update" forever
    expect(() => library.install(got)).not.toThrow(); // the rev it kept is outside the signature, so install still verifies it
    expect(library.signer("habits")).toBe(me.key);
    library.remove("habits");
    library.untrash(library.trash().find((t) => t.id === "habits")!.at); // restoring a copy that carries a rev the publisher never signed
    expect(library.get("habits")?.utopia.id).toBe("habits");
    raw(sign(v1, keygen().secret)); // a self-signed spec 1 file, from an index signed by someone else, is refused
    await expect(library.fetchApp({ ...entry(habits(), revOf(v1)), by: me.key })).rejects.toThrow();
    raw(file);
    raw(v1);
    await expect(library.fetchApp(entry(habits(), listed))).rejects.toThrow(/old format/);
    raw({ ...file, description: "swapped" });
    await expect(library.fetchApp({ ...entry(habits(), listed), by: me.key })).rejects.toThrow();
  });
});

describe("a signed index pins its source", () => {
  const src = "https://x.test/repo/index.json";
  const listing = (p: UtopiaPackage) => ({ name: p.name, description: p.description, utopia: { v: 1, id: p.utopia.id, rev: rev(p) }, url: `apps/${p.utopia.id}.utopia.json` });
  const index = (at: number, apps: object[], secret?: string, keys?: KeyNote[]) => (secret ? sign({ name: "t", at, apps }, secret, keys) : { name: "t", at, apps });
  const serve = (j: object) => vi.stubGlobal("fetch", async () => ({ json: async () => j }));
  beforeEach(() => library.setSources([src]));

  it("keeps a pinned source's last listings when its index is re-signed, unsigned, tampered or older", async () => {
    const me = keygen(), other = keygen(), apps = [listing(habits())];
    serve(index(10, apps, me.secret));
    expect((await library.refresh()).map((p) => [p.utopia.id, p.by, p.url])).toEqual([["habits", me.key, "https://x.test/repo/apps/habits.utopia.json"]]);
    for (const bad of [index(11, [], other.secret), index(11, []), { ...index(11, apps, me.secret), apps: [] }, index(9, [], me.secret)]) {
      serve(bad);
      expect((await library.refresh()).map((p) => p.utopia.id)).toEqual(["habits"]);
      expect(library.sourceWarnings()).toEqual([`App source ${src} changed its signature, so it wasn't updated`]);
    }
    serve(index(12, [], me.secret));
    expect(await library.refresh()).toEqual([]);
    expect(library.sourceWarnings()).toEqual([]);
  });

  it("warns when a signed index isn't in its source's transparency log, or the log was rewritten; no log, no check", async () => {
    const me = keygen(), good = index(10, [listing(habits())], me.secret), other = index(11, [], me.secret);
    const log = (text: string) => vi.stubGlobal("fetch", async (u: URL | string) => (String(u).endsWith("transparency.log") ? { ok: !!text, text: async () => text } : { json: async () => good }));
    const l1 = tAppend("", good, 10);
    log(l1);
    await library.refresh();
    expect(library.sourceWarnings()).toEqual([]);
    log(tAppend("", other, 9));
    await library.refresh();
    expect(library.sourceWarnings()[0]).toMatch(/doesn't list/);
    log(tAppend(tAppend(tAppend("", good, 1), other, 2), good, 3).split("\n").filter((_, i) => i !== 1).join("\n"));
    await library.refresh();
    expect(library.sourceWarnings()[0]).toMatch(/rewritten/);
    log("");
    await library.refresh();
    expect(library.sourceWarnings()).toEqual([]);
  });

  it("an unsigned source never pinned works as before; its entries can't claim a signer", async () => {
    serve(index(0, [{ ...listing(habits()), by: "ab" }]));
    expect((await library.refresh()).map((p) => p.by)).toEqual([undefined]);
  });

  it("follows the publisher to a new key; a stolen key's apps warn, and re-pin to the same app re-signed", async () => {
    const old = keygen(), recovery = keygen(), next = keygen();
    library.install(sign(habits(), old.secret));
    serve(index(1, [], old.secret, [recoveryNote(old.secret, recovery.key)]));
    await library.refresh();
    const notes = [recoveryNote(old.secret, recovery.key), moveNote(recovery.secret, old.key, next.key, true, 2)];
    serve(index(2, [listing(habits())], next.secret, notes));
    const got = await library.refresh();
    expect(library.sourceWarnings()).toEqual([]);
    expect(got[0].by).toBe(next.key);
    expect(library.signer("habits")).toBe(next.key); // same rev, re-signed: trusted again
    expect(library.stolen("habits")).toBe(false);
    expect(incoming(sign({ ...habits(), description: "v2" }, next.secret)).kind).toBe("update");
    expect(() => library.install(sign({ ...habits(), description: "evil" }, old.secret))).toThrow(/reported stolen/);
  });

  it("an app whose key was stolen and has no re-signed copy keeps working, with one note", async () => {
    const old = keygen(), recovery = keygen(), next = keygen();
    library.install(sign(habits(), old.secret));
    serve(index(2, [], next.secret, [recoveryNote(old.secret, recovery.key), moveNote(recovery.secret, old.key, next.key, true, 2)]));
    await library.refresh();
    await library.refresh();
    expect(library.stolen("habits")).toBe(true);
    expect(library.get("habits")).not.toBeNull();
    expect(library.inbox().filter((n) => n.body === STOLEN)).toHaveLength(1);
  });
});

describe("synced apps pass the same gate", () => {
  const plain = (): UtopiaPackage => parsePackage({ // asks for nothing; inline so catalog app rewrites can't change it
    name: "Plain notes", description: "A list that asks for no permissions",
    utopia: { v: 1, id: "book-notes", icon: "📝", color: "#2a6f97", permissions: [] },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { notes: [] }, components: [{ id: "root", component: "Text", text: "Notes" }] } }],
  });
  const snap = (apps: Record<string, UtopiaPackage>, more: Partial<Snapshot> = {}): Snapshot => ({ order: Object.keys(apps), apps, data: {}, grants: {}, ...more });
  const skipped = () => library.inbox().filter((n) => n.title.startsWith("Sync skipped"));

  it("a tampered, broken or misfiled app is skipped and named once; the rest comes in, and the next merge doesn't delete it elsewhere", () => {
    const s = snap({ habits: { ...sign(habits(), keygen().secret), name: "Habits!" }, broken: { ...habits(), messages: [], utopia: { ...habits().utopia, id: "broken" } }, evil: habits(), "book-notes": plain() },
      { data: { habits: mine, "book-notes": { notes: [] } } });
    const base = library.apply(s);
    expect(library.ids()).toEqual(["book-notes"]);
    expect([library.get("habits"), library.data("habits"), library.get("evil")]).toEqual([null, undefined, null]);
    expect(skipped().map((n) => [n.app, n.title, n.body])).toEqual([
      ["evil", "Sync skipped Habits", "it came under another app's id"],
      ["broken", "Sync skipped Habits", "messages must be a non-empty A2UI message list"],
      ["habits", "Sync skipped Habits!", "Habits! was changed after it was signed, so it wasn't installed"],
    ]);
    library.apply(s);
    expect(skipped()).toHaveLength(3); // not again on every sync
    expect(Object.keys((mergeSnapshots(base, library.snapshot(), s) as Snapshot).apps).sort()).toEqual(Object.keys(s.apps).sort()); // declined here, still on the other devices
  });

  it("an installed app keeps its file and data when the synced one is refused", () => {
    library.install(habits());
    library.save("habits", mine);
    library.apply(snap({ habits: { ...sign({ ...habits(), description: "v2" }, keygen().secret), name: "x" } }, { data: { habits: { habits: [] } } }));
    expect([library.ids(), library.get("habits")!.description, library.data("habits")]).toEqual([["habits"], habits().description, mine]);
  });

  it("an app that asks for permissions arrives not allowed; one that asks for nothing keeps its consent", () => {
    library.apply(snap({ habits: habits(), "book-notes": plain() }, { grants: { habits: true, "book-notes": true } }));
    expect([library.granted("habits"), library.granted("book-notes")]).toEqual([false, true]);
    library.grant("habits"); // allowed on this device
    library.apply(snap({ habits: habits(), "book-notes": plain() }));
    expect(library.granted("habits")).toBe(true); // the same file: your consent stays
    library.apply(snap({ habits: { ...habits(), description: "edited elsewhere" } }));
    expect([library.get("habits")!.description, library.granted("habits")]).toEqual(["edited elsewhere", false]); // unpinned: maybe another app, so asked again
  });

  it("an update from the pinned publisher keeps consent unless it asks for more", () => {
    const me = keygen();
    library.install(sign(habits(), me.secret));
    library.grant("habits");
    library.apply(snap({ habits: sign({ ...habits(), description: "v2" }, me.secret) }));
    expect([library.get("habits")!.description, library.granted("habits")]).toEqual(["v2", true]);
    library.apply(snap({ habits: sign({ ...habits(), utopia: { ...habits().utopia, permissions: ["share", "camera"] } }, me.secret) }));
    expect(library.granted("habits")).toBe(false);
  });

  it("pins sync with their apps, and sync can't replace one", () => {
    const me = keygen(), them = keygen();
    library.install(sign(habits(), me.secret));
    expect(library.snapshot().signers).toEqual({ habits: me.key });
    library.apply(snap({ habits: sign({ ...habits(), description: "v2" }, them.secret) }, { signers: { habits: them.key } }));
    expect([library.signer("habits"), library.get("habits")!.description]).toEqual([me.key, habits().description]);
    expect(skipped()[0]).toMatchObject({ app: "habits", body: "This Habits isn't from the publisher you installed it from" });
    library.apply(snap({ habits: sign({ ...habits(), description: "v2" }, me.secret) }, { signers: { habits: them.key } }));
    expect([library.signer("habits"), library.get("habits")!.description]).toEqual([me.key, "v2"]); // the pin here wins
    store.clear(); // a new device: the pin comes with the app, and the app must match it
    library.apply(snap({ habits: sign(habits(), them.secret) }, { signers: { habits: me.key } }));
    expect(library.get("habits")).toBeNull();
    library.apply(snap({ habits: sign(habits(), me.secret) }, { signers: { habits: me.key } }));
    expect(library.signer("habits")).toBe(me.key);
  });
});

describe("YAML is read wherever JSON is", () => {
  it("parseText reads JSON first, then YAML; toYaml and back is the same app", async () => {
    const { parseText, toYaml } = await import("@utopia/blocks/yaml");
    expect(parseText('{"a": [1, 2]}')).toEqual({ a: [1, 2] });
    expect(parseText("a:\n  - 1\n  - two\n")).toEqual({ a: [1, "two"] });
    expect(() => parseText('{"a": ')).toThrow(/^Not JSON or YAML/);
    const app = habits();
    expect(parsePackage(parseText(toYaml(app)))).toEqual(app);
  });

  it("a 300 KB app with big starting data is accepted; past the file limit it says the real size and limit", async () => {
    const { fromAny } = await import("@utopia/device/device");
    const app = v1to2(habits()) as unknown as { utopia: { lists?: unknown; data?: Record<string, unknown> }; messages: unknown[] };
    const withNotes = (n: number) => { const a = structuredClone(app); const m = a.messages.map((x) => (x as { createSurface?: { dataModel?: Record<string, unknown> } }).createSurface).find(Boolean)!; m.dataModel = { ...m.dataModel, notes: "x".repeat(n) }; return JSON.stringify(a); };
    expect((await fromAny(withNotes(300_000))).pkg.utopia.id).toBe("habits");
    await expect(fromAny(withNotes(4_300_000))).rejects.toThrow(/the file is \d+ KB; the limit is 4096 KB/);
  });

  it("a Drive, Dropbox or GitHub share link is fetched as the file itself; a web page or a blocked fetch says so", async () => {
    const { fromAny, directLink } = await import("@utopia/device/device");
    expect(directLink("https://drive.google.com/file/d/1AbC_d-E/view?usp=sharing")).toBe("https://drive.google.com/uc?export=download&id=1AbC_d-E");
    expect(directLink("https://drive.google.com/open?id=1AbC_d-E")).toBe("https://drive.google.com/uc?export=download&id=1AbC_d-E");
    expect(directLink("https://github.com/o/r/blob/main/a.utopia.json")).toBe("https://raw.githubusercontent.com/o/r/main/a.utopia.json");
    expect(directLink("https://www.dropbox.com/s/abc/a.json?dl=0")).toBe("https://www.dropbox.com/s/abc/a.json?dl=1");
    expect(directLink("https://example.com/a.json")).toBe("https://example.com/a.json");
    const real = globalThis.fetch, seen: string[] = [], json = JSON.stringify(v1to2(habits()));
    try {
      globalThis.fetch = (async (u: string) => (seen.push(u), new Response(json))) as never;
      expect((await fromAny("https://drive.google.com/file/d/1AbC/view?usp=sharing")).pkg.utopia.id).toBe("habits");
      expect(seen).toEqual(["https://drive.google.com/uc?export=download&id=1AbC"]);
      globalThis.fetch = (async () => (new Response("<!doctype html><html>Sign in</html>"))) as never;
      await expect(fromAny("https://drive.google.com/file/d/1AbC/view")).rejects.toThrow(/^That address is a web page, not the app file/);
      globalThis.fetch = (async () => { throw new TypeError("Failed to fetch"); }) as never;
      await expect(fromAny("https://drive.google.com/file/d/1AbC/view")).rejects.toThrow(/^That address can't be read from here/);
    } finally {
      globalThis.fetch = real;
    }
  });

  it("an app pasted as YAML, or at an address, opens like a link; a file name ending in .yaml or .yml is an app file", async () => {
    const { toYaml } = await import("@utopia/blocks/yaml");
    const { fromAny } = await import("@utopia/device/device");
    const { isAppFile } = await import("@utopia/device/home");
    const yaml = toYaml(v1to2(habits()) as never);
    expect((await fromAny(yaml)).pkg.utopia.id).toBe("habits");
    expect((await fromAny(JSON.stringify(v1to2(habits())))).pkg.utopia.id).toBe("habits");
    const real = globalThis.fetch;
    globalThis.fetch = (async (u: string) => (u.includes("gone") ? new Response(yaml, { status: 404 }) : new Response(yaml))) as never;
    try {
      expect((await fromAny("https://example.com/habits.utopia.yaml")).pkg.utopia.id).toBe("habits");
      await expect(fromAny("https://example.com/gone.utopia.yaml")).rejects.toThrow("That address said 404");
    } finally {
      globalThis.fetch = real;
    }
    expect((await fromAny(linkFor(habits()))).pkg.utopia.id).toBe("habits");
    expect(["a.utopia.yaml", "a.UTOPIA.yml", "a.utopia.json"].map((name) => isAppFile({ file: `file:///x/${name}`, name }))).toEqual([true, true, true]);
    expect(isAppFile({ file: "file:///x/a.yaml", name: "a.yaml" })).toBe(false);
  });

  it("the dev tools read a .utopia.yaml", async () => {
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { toYaml } = await import("@utopia/blocks/yaml");
    const f = `${mkdtempSync(`${tmpdir()}/utopia-yaml-`)}/habits.utopia.yaml`;
    writeFileSync(f, toYaml(v1to2(habits()) as never));
    expect(loadApp(f)).toEqual(v1to2(habits()));
  });
});

describe("an app installed before spec 2 files were compiled", () => {
  it("is compiled when read, keeping its data", () => {
    const raw = { spec: "2", name: "Calc", description: "c", utopia: { v: 1, id: "calc", icon: "x", color: "#000000", category: "Tools", computed: { "/m": { "@call": "add", args: { a: { "@path": "/n" }, b: 1 } } } }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { n: 1 } } }, { version: "1.0", updateComponents: { surfaceId: "home", components: [{ id: "root", component: "Column", children: [] }] } }] };
    localStorage.setItem("utopia:pkg:calc", JSON.stringify(raw));
    localStorage.setItem("utopia:apps", JSON.stringify(["calc"]));
    library.save("calc", { n: 5 });
    const got = library.get("calc")!;
    expect((got as { spec?: unknown }).spec).not.toBe("2");
    expect(got.utopia.computed).toBeTruthy();
    expect(library.data("calc")).toMatchObject({ n: 5 });
  });
});

it("SEC-N5: an update asks again for a new timed run, a shared list or a connection that starts changing things", () => {
  const me = keygen(), conn = (method: string) => [{ name: "notes", base: "https://api.example.test", ops: { send: { method, path: "/x" } } }];
  const with_ = (more: Partial<UtopiaPackage["utopia"]>, description: string) => sign({ ...habits(), description, utopia: { ...habits().utopia, connectors: conn("GET"), ...more } as UtopiaPackage["utopia"] }, me.secret);
  const timed = [{ run: "add", every: "day", at: "07:00" }] as UtopiaPackage["utopia"]["schedule"];
  for (const [more, key] of [[{ schedule: timed }, "schedule"], [{ shares: ["habits", "more"] }, "shares"], [{ connectors: conn("POST") }, "connectors"]] as const) {
    store.clear();
    receive({ pkg: with_({}, "v1") });
    library.grant("habits");
    receive({ pkg: with_(more as Partial<UtopiaPackage["utopia"]>, "v2") });
    expect(library.granted("habits"), key).toBe(false);
    expect(library.addedAsks("habits")?.[key], key).toHaveLength(1);
  }
  store.clear();
  const same = { schedule: timed, shares: ["habits", "more"] };
  receive({ pkg: with_(same, "v1") });
  library.grant("habits");
  receive({ pkg: with_(same, "v2") });
  expect(library.granted("habits")).toBe(true); // nothing new: no second question
});

it("offline, the apps of a source stay listed and the source is named (SHELL1-9)", async () => {
  const listing = (id: string) => ({ name: id, utopia: { v: 1, id }, url: `apps/${id}.utopia.json` });
  const site: Record<string, unknown> = { "https://a.test/index.json": [listing("one")], "https://b.test/index.json": [listing("two")] };
  let down = "";
  vi.stubGlobal("fetch", async (u: string) => { if (down && String(u).startsWith(down)) throw new TypeError("offline"); return { ok: String(u) in site, json: async () => { if (!(String(u) in site)) throw new Error("404"); return site[String(u)]; }, text: async () => "" }; });
  library.setSources(["https://a.test/index.json", "https://b.test/index.json"]);
  const ids = () => library.repo().map((p) => p.utopia.id).sort();
  await library.refresh();
  expect([ids(), library.sourceWarnings()]).toEqual([["one", "two"], []]);
  down = "https://a.test";
  site["https://b.test/index.json"] = [listing("three")];
  await library.refresh();
  expect(ids()).toEqual(["one", "three"]); // what b no longer lists goes, what a listed stays
  expect(library.sourceWarnings()).toEqual([expect.stringContaining("https://a.test/index.json")]);
  down = "https://";
  await library.refresh();
  expect(ids()).toEqual(["one", "three"]);
  vi.unstubAllGlobals();
});
