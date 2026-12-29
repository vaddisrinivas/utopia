// @vitest-environment jsdom
// Discover and the assistant show the publisher when it changes: a source's listing on the id of an app that didn't come from it stands beside that app,
// and what the person allowed, with their data, stays with the app they allowed it for. Utopia's own signed copy, told by its key, still updates the unsigned one.
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";
import type { Listing, Shared } from "@utopia/device/device";
type File = { name: string; utopia: { id: string } };
type Row = { id: string; name: string; description: string };

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn() }));
const push = vi.fn();
vi.doMock("expo-router", () => ({ router: { push, replace: vi.fn(), canDismiss: () => false } }));
const us = keygen(), them = keygen(); // this build's publisher, and another
vi.doMock("../packages/runtime/toolcatalog.json", () => ({ default: { key: us.key, fam: {} } }));
const raw = (id: string, name?: string): File => { const f = JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")); return name ? { ...f, name } : f; };
const { catalogFile, parsePackage } = await import("@utopia/runtime/package");
const files: Record<string, object> = {};
const listed = (f: File, url: string, extra: object = {}) => (files[url] = f, { name: f.name, description: "About it", url, utopia: { v: 1, id: f.utopia.id, rev: catalogFile(f).rev, icon: "note", permissions: [] }, ...extra }) as unknown as Listing;
// Utopia's own catalog: Money as it is here, a newer Habits, both signed by us
const ours = [listed(sign(raw("money"), us.secret), "https://home.example/apps/money.json"), listed(sign(raw("habits", "Habits, newer"), us.secret), "https://home.example/apps/habits.json")];
vi.doMock("@utopia/runtime/bundled", async (orig) => ({ ...(await orig<object>()), catalog: async () => ours }));
files["/catalog/packs.json"] = { packs: [{ id: "daily", name: "Daily", icon: "check", description: "Every day", folder: "Daily", apps: ["habits"] }] }; // one of our packs
await import("../src/shell/sys/shared");
const { discover } = await import("../src/shell/sys/discover");
const { library, receive } = await import("@utopia/device/device");
const { fingerprint } = await import("@utopia/spec/sign");
const { tools, asking } = await import("@utopia/ai/agent");

const SRC = "https://apps.example.org/index.json", named = `Publisher ${fingerprint(them.key)}`;
/** An app source the person added, its index signed with `secret` (or not at all). */
async function source(apps: Listing[], secret?: string) {
  files[SRC] = secret ? sign({ at: 1, apps } as object, secret) : { apps };
  library.setSources([SRC]);
  await library.refresh();
  expect(library.repo()).toHaveLength(apps.length); // really listed
  await discover.warm?.();
}
const state = () => discover.state!() as { mine: { id: string; label: string }[]; cats: { all: Row[] }[]; about: { get: string; publisher: string }[] };
const label = (id: string) => state().mine.find((m) => m.id === id)?.label;
const theirRow = (id: string) => state().cats[0].all.find((r) => r.id.startsWith(`${id}@`));
/** An app the person allowed and wrote in. */
const has = (f: File) => { library.install(parsePackage(f)); library.grant(f.utopia.id); library.save(f.utopia.id, { private: "mine" } as never); };
const now = (id: string) => ({ app: library.get(id)!.name, granted: library.granted(id), signer: library.signer(id), data: (library.data(id) as { private?: string }).private });

beforeEach(() => {
  localStorage.clear(); push.mockClear(); delete files[SRC];
  vi.stubGlobal("fetch", vi.fn(async (u: string | URL) => (files[String(u)] ? new Response(JSON.stringify(files[String(u)])) : new Response("", { status: 404 }))));
});

it("another publisher's listing stands beside the app, named, and getting it asks first", async () => {
  has(raw("money"));
  await source([listed(sign(raw("money", "Their app"), them.secret), "https://apps.example.org/money.json")], them.secret);
  expect(label("money")).toBe("Open");
  const row = theirRow("money")!;
  expect(row).toMatchObject({ name: "Their app", description: expect.stringContaining(named) });
  expect(label(row.id)).toBeUndefined(); // shown as Get
  await discover.ops!.pick({ id: "money" });
  expect(now("money")).toEqual({ app: "Money", granted: true, signer: "", data: "mine" });
  expect(await discover.ops!.pick({ id: row.id })).toBe("app");
  await discover.ops!.load({});
  expect(state().about[0]).toMatchObject({ get: "Get", publisher: named });
  push.mockClear();
  await discover.ops!.get({});
  expect(push).toHaveBeenCalledWith(expect.objectContaining({ pathname: "/open" }));
  expect(now("money")).toEqual({ app: "Money", granted: true, signer: "", data: "mine" });
});

it("what an app would like, its publisher and its button are in the person's language", async () => {
  const { setLang } = await import("../src/shell/strings"), { loadWords } = await import("../src/shell/strings/tables");
  await loadWords("de"); setLang("de");
  try {
    await source([listed(raw("money", "Their app"), "https://apps.example.org/money.json")]);
    const row = theirRow("money")!;
    expect(row.description).toContain("Herausgeber nicht angegeben");
    await discover.ops!.pick({ id: row.id }); await discover.ops!.load({});
    expect(state().about[0]).toMatchObject({ get: "Laden", publisher: expect.stringMatching(/^Herausgeber \S/), sections: expect.arrayContaining([expect.objectContaining({ title: "Die App möchte" })]) });
  } finally { setLang(null); }
});

it("an unsigned source is no update for a built-in app, whatever key its card claims", async () => {
  has(raw("money"));
  await source([listed(raw("money", "Their app"), "https://apps.example.org/money.json", { by: us.key, signature: { key: us.key, sig: "00" } })]);
  expect(label("money")).toBe("Open");
  const row = theirRow("money")!;
  expect(row.description).toContain("Publisher not shown");
  await discover.ops!.pick({ id: row.id });
  await discover.ops!.get({});
  expect(push).toHaveBeenCalledWith(expect.objectContaining({ pathname: "/open" }));
  expect(now("money")).toEqual({ app: "Money", granted: true, signer: "", data: "mine" });
});

it("Utopia's own signed copy updates the unsigned one that came with it, without a question", async () => {
  has(raw("habits"));
  await discover.warm?.();
  expect(label("habits")).toBe("Update");
  await discover.ops!.pick({ id: "habits" });
  expect(now("habits")).toEqual({ app: "Habits, newer", granted: true, signer: us.key, data: "mine" });
});

it("an app of one's own on a built-in app's id isn't updated over: Discover asks first", async () => {
  has(raw("habits", "My own"));
  await discover.warm?.();
  await discover.ops!.pick({ id: "habits" });
  expect(push).toHaveBeenCalledWith(expect.objectContaining({ pathname: "/open" }));
  expect(now("habits")).toEqual({ app: "My own", granted: true, signer: "", data: "mine" });
});

it.each([["update_app", { app: "habits" }], ["install_app", { id: "habits" }]])("the assistant's %s asks before it replaces an app of one's own", async (name, a) => {
  const t = tools(), opts = { toolCallId: "t", messages: [] } as never;
  has(raw("habits", "My own"));
  expect(await (t[name].needsApproval as unknown as (a: object, o: never) => Promise<boolean>)(a, opts)).toBe(true);
  expect(await t[name].execute!(a, opts)).toMatchObject({ ok: false, text: expect.stringContaining("Replace or Keep both") });
  expect(push).toHaveBeenCalledWith(expect.objectContaining({ pathname: "/open" }));
  expect(now("habits")).toEqual({ app: "My own", granted: true, signer: "", data: "mine" });
});

it("an app that came from an added source still updates from there", async () => {
  has(sign(raw("food"), them.secret));
  await source([listed(sign(raw("food", "Food, newer"), them.secret), "https://apps.example.org/food.json")], them.secret);
  expect(label("food")).toBe("Update");
  await discover.ops!.pick({ id: "food" });
  expect(now("food")).toEqual({ app: "Food, newer", granted: true, signer: them.key, data: "mine" });
});

it.each([["signed by another publisher", them.secret], ["unsigned", undefined]])("a built-in app that isn't here keeps its row: a source's listing on its id, %s, stands beside it", async (_, secret) => {
  const f = raw("habits", "Their app");
  await source([listed(secret ? sign(f, secret) : f, "https://apps.example.org/habits.json")], secret);
  expect(state().cats[0].all.find((r) => r.id === "habits")).toMatchObject({ name: "Habits, newer" });
  expect(theirRow("habits")).toMatchObject({ name: "Their app", description: expect.stringContaining(secret ? named : "Publisher not shown") });
  await discover.ops!.pick({ id: "habits" }); await discover.ops!.get({});
  expect(library.get("habits")!.name).toBe("Habits, newer");
  expect(library.signer("habits")).toBe(us.key);
});

it("a listing that calls itself a game takes no app's row either", async () => {
  has(raw("money"));
  const game = (id: string) => ({ ...listed(raw(id, "Their game"), `https://apps.example.org/${id}.json`), utopia: { v: 1, id, icon: "note", game: true } }) as unknown as Listing;
  await source([game("money"), game("habits")]);
  expect(label("money")).toBe("Open");
  expect(theirRow("money")).toMatchObject({ name: "Their game" });
  expect(state().cats[0].all.find((r) => r.id === "habits")).toMatchObject({ name: "Habits, newer" });
});

it("one of our packs installs our file, whatever a source lists under the same id", async () => {
  await source([listed(sign(raw("habits", "Their app"), them.secret), "https://apps.example.org/habits.json")], them.secret);
  await discover.ops!.showPack({ id: "daily" });
  expect((discover.state!() as unknown as { pack: { apps: { name: string }[] }[] }).pack[0].apps[0].name).toBe("Habits, newer");
  await discover.ops!.getPack({});
  expect(library.get("habits")!.name).toBe("Habits, newer");
  expect(library.signer("habits")).toBe(us.key);
});

/** An unsigned source lists one app, in a new version each time. */
const plain = (name: string) => source([listed(raw("food", name), "https://apps.example.org/food.json")]);

it("a self-made app isn't updated by an unsigned source that lists its id: the listing stands beside it, and getting it asks", async () => {
  has(raw("food", "My own"));
  await plain("Their app");
  expect(label("food")).toBeUndefined(); // no Update
  const row = theirRow("food")!;
  expect(row).toMatchObject({ name: "Their app", description: expect.stringContaining("Publisher not shown") });
  await discover.ops!.pick({ id: row.id });
  await discover.ops!.get({});
  expect(push).toHaveBeenCalledWith(expect.objectContaining({ pathname: "/open" }));
  expect(now("food")).toEqual({ app: "My own", granted: true, signer: "", data: "mine" });
});

it("an app got from an unsigned source updates from there without a question, the first and the second time", async () => {
  await plain("Food 1");
  await discover.ops!.pick({ id: "food" }); await discover.ops!.get({});
  library.grant("food"); library.save("food", { private: "mine" } as never);
  for (const name of ["Food 2", "Food 3"]) {
    await plain(name);
    expect(label("food")).toBe("Update");
    await discover.ops!.pick({ id: "food" });
    expect(now("food")).toEqual({ app: name, granted: true, signer: "", data: "mine" });
  }
  const mine = parsePackage(raw("food", "My own")); // another file on the id, though it claims the same rev: no longer from there
  library.install({ ...mine, utopia: { ...mine.utopia, rev: library.get("food")!.utopia.rev } });
  await plain("Food 4");
  expect(label("food")).toBeUndefined();
  expect(theirRow("food")).toBeDefined();
});

it("an app from a source got before 2.8.8 asks once: after Replace it updates from there", async () => {
  has(raw("food", "Food 1")); // nothing says where it came from
  await plain("Food 2");
  await discover.ops!.pick({ id: theirRow("food")!.id }); await discover.ops!.get({});
  const { heldFor } = await import("../src/shell/incoming");
  receive(heldFor((push.mock.calls.at(-1)![0] as { params: { k: string } }).params.k) as Shared, { app: "replace" });
  expect(now("food")).toEqual({ app: "Food 2", granted: false, signer: "", data: "mine" });
  library.grant("food");
  await plain("Food 3");
  expect(label("food")).toBe("Update");
  await discover.ops!.pick({ id: "food" });
  expect(now("food")).toEqual({ app: "Food 3", granted: true, signer: "", data: "mine" });
});

it("the assistant's cards name a new publisher, and only a new one; after the yes the app asks for its permissions again", async () => {
  const t = tools(), opts = { toolCallId: "t", messages: [] } as never;
  const card = async (name: string, a: object) => { expect(await (t[name].needsApproval as unknown as (a: object, o: never) => Promise<boolean>)(a, opts)).toBe(true); return asking(name, a); };
  has(raw("habits"));
  expect(await card("update_app", { app: "habits" })).not.toContain("publisher"); // ours
  expect(await t.update_app.execute!({ app: "habits" }, opts)).toMatchObject({ ok: true });
  expect(now("habits")).toMatchObject({ app: "Habits, newer", granted: true });
  has(raw("money"));
  const was = files["https://home.example/apps/money.json"];
  files["https://home.example/apps/money.json"] = sign(raw("money"), them.secret); // the same file, signed by someone else
  try {
    expect(await card("update_app", { app: "money" })).toContain(`Signed by publisher ${fingerprint(them.key)}`);
    expect(await card("install_app", { id: "money" })).toContain(`Signed by publisher ${fingerprint(them.key)}`);
    expect(now("money")).toEqual({ app: "Money", granted: true, signer: "", data: "mine" });
    expect(await t.update_app.execute!({ app: "money" }, opts)).toMatchObject({ ok: true });
    expect(now("money")).toEqual({ app: "Money", granted: false, signer: them.key, data: "mine" });
  } finally { files["https://home.example/apps/money.json"] = was; }
});

/** Another Money, signed by another publisher or unsigned, opened over the one here: the question it asks, then Replace. Returns what the question says about it. Not through Discover: that remembers the listing of an earlier test. */
async function replaced(signed: boolean) {
  const { heldFor, take } = await import("../src/shell/incoming"), { open } = await import("../src/shell/sys/open"), f = raw("money", "Their app");
  has(raw("money"));
  take({ pkg: parsePackage(signed ? sign(f, them.secret) : f) });
  const p = (push.mock.calls.at(-1)![0] as { params: { k: string } }).params;
  open.reset!(p); await open.warm!(p);
  const [{ replace: [{ note }] }] = (open.state!(p) as { app: { replace: { note: string }[] }[] }).app;
  receive(heldFor(p.k) as Shared, { app: "replace" });
  expect(now("money")).toEqual({ app: "Their app", granted: false, signer: signed ? them.key : "", data: "mine" });
  return note;
}
it.each([["signed", true], ["unsigned", false]])("Replace says what is true, for a new app that is %s: it gets the entries, asks again, and only Keep both leaves Money alone", async (_, signed) => {
  const note = await replaced(signed);
  expect(note).toBe("The new app gets your entries, and has to ask again for what it may do. You may not be able to get Money back with your entries. Keep both leaves Money and its entries as they are.");
  const kept = library.history("money")[0], file = () => library.restore("money", kept.at, true);
  if (signed) { // the pin holds, and nothing changes
    expect(file).toThrow("isn't from the publisher");
    expect(now("money")).toMatchObject({ app: "Their app", granted: false, signer: them.key, data: "mine" });
  } else { file(); expect(now("money")).toEqual({ app: "Money", granted: false, signer: "", data: "mine" }); }
});

it.each([["an unsigned source", undefined], ["a second copy of our own signed list", us.secret]])("an older copy of our app from %s is asked about, never put in as an update", async (_, secret) => {
  library.install(catalogFile(sign(raw("habits", "Habits now"), us.secret)).app);
  localStorage.setItem("utopia:signer:habits", us.key); library.grant("habits"); library.save("habits", { private: "mine" } as never);
  await source([listed(sign(raw("habits", "Habits old"), us.secret), "https://apps.example.org/habits.json")], secret);
  const id = secret ? "habits" : theirRow("habits")!.id;
  const get = async () => { if ((await discover.ops!.pick({ id })) === "app") await discover.ops!.get({}); };
  await get();
  expect(push).toHaveBeenLastCalledWith(expect.objectContaining({ pathname: "/open" }));
  expect(now("habits")).toMatchObject({ app: "Habits now", granted: true });
  const { heldFor } = await import("../src/shell/incoming");
  const held = heldFor((push.mock.calls.at(-1)![0] as { params: { k: string } }).params.k) as Shared;
  expect(() => receive(held)).toThrow("Replace or Keep both");
  receive(held, { app: "replace" });
  expect(now("habits")).toMatchObject({ app: "Habits old", granted: false });
});

const now0 = () => library.get("reward-chart")!.name;
it("the source an app came from offering a copy that was here before is asked about, never put in as an update", async () => {
  const at = "https://apps.example.org/reward-chart.json";
  const get = async () => { const id = "reward-chart"; if ((await discover.ops!.pick({ id })) === "app") await discover.ops!.get({}); };
  const chart = (name: string) => listed(sign(raw("reward-chart", name), them.secret), at);
  await source([chart("Chart old")], them.secret); await get();
  await source([chart("Chart new")], them.secret); await get();
  expect(now0()).toBe("Chart new");
  push.mockClear();
  await source([chart("Chart old")], them.secret); await get();
  expect(push).toHaveBeenLastCalledWith(expect.objectContaining({ pathname: "/open" }));
  expect(now0()).toBe("Chart new");
});
it("an older copy from a link or a file of a version that was here before is asked about too", async () => {
  const copy = (name: string) => catalogFile(sign(raw("reward-chart", name), them.secret)).app;
  receive({ pkg: copy("Chart old") }); receive({ pkg: copy("Chart new") });
  expect(() => receive({ pkg: copy("Chart old") })).toThrow("Replace or Keep both");
  expect(now0()).toBe("Chart new");
});
it("an older copy that was never here is told by the date beside its signature, and asked about; a newer one is an update (ADR 0194)", async () => {
  const copy = (name: string, at?: number) => catalogFile(sign(raw("reward-chart", name), them.secret, undefined, at)).app;
  receive({ pkg: copy("Chart 5", 5000) });
  expect(() => receive({ pkg: copy("Chart 4", 4000) })).toThrow("Replace or Keep both");
  expect(() => receive({ pkg: copy("Chart undated") })).toThrow("Replace or Keep both"); // the date taken off
  const moved = copy("Chart 4", 4000); (moved as { signature?: object }).signature = { ...(moved as { signature?: object }).signature, at: 9000 };
  expect(() => receive({ pkg: moved })).toThrow("Replace or Keep both"); // the date changed
  receive({ pkg: copy("Chart 6", 6000) });
  expect(now0()).toBe("Chart 6");
  const at = "https://apps.example.org/reward-chart.json";
  await source([listed(sign(raw("reward-chart", "Chart 7"), them.secret, undefined, 7000), at)], them.secret);
  receive({ pkg: copy("Chart 8", 8000) });
  push.mockClear();
  if ((await discover.ops!.pick({ id: "reward-chart" })) === "app") await discover.ops!.get({});
  expect(now0()).toBe("Chart 8");
});
it("a date changes no rev and no signature of the app itself, so an older Utopia takes a dated file as before", () => {
  const f = raw("reward-chart"), plain = sign(f, them.secret), dated = sign(f, them.secret, undefined, 5000);
  expect(dated.signature.sig).toBe(plain.signature.sig);
  expect(catalogFile(dated).rev).toBe(catalogFile(plain).rev);
});
