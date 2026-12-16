// @vitest-environment jsdom
// Conflicts a person can settle (Lane C1): two devices change the same thing, both versions are kept, the screens show them field by field,
// and every way of settling (keep, keep other, combine, AI proposal, undo) is a synced edit that can be taken back.
import { beforeEach, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false };
vi.doMock("expo-router", () => ({ router }));
const asked: string[] = [];
let answer = '{"merged":"Buy milk and eggs and bread"}';
vi.doMock("../packages/ai/brain", () => ({ smallAI: () => ({ name: "t", reply: async (m: { content: string }[]) => (asked.push(m[0].content), answer) }) }));
const { SYSTEM } = await import("../src/shell/sys");
const { common } = await import("../src/shell/sys/kit");
const { parsePackage } = await import("../packages/runtime/package");
const { AppRuntime } = await import("../packages/runtime/runtime");
const { library } = await import("../packages/device/device");
const crdt = await import("../packages/sync/crdt");
const { compare, draft, marked, propose, value } = await import("../packages/sync/conflicts");

type S = Record<string, never[] & Record<string, unknown>[]>;
const open = (id: string, p: Record<string, string> = {}) => {
  const sys = SYSTEM[id], state = () => sys.state!(p) as S;
  const rt = new AppRuntime(parsePackage(sys.app, true), undefined, { sys: () => ({ ...common(), [id]: state() as never }), native: async (k, a) => sys.ops![k.split(".")[2]]((a ?? {}) as never, p) });
  return { state, rt, act: (name: string, context = {}) => rt.onAction({ action: { name, context } } as never) };
};
const BASE = { data: { habits: { note: "Buy milk" } } };

/** This device (the library) and another device meet: both changed `note`, the other one later. */
function clash() {
  localStorage.clear();
  library.install(parsePackage(JSON.parse(require("node:fs").readFileSync("apps/habits.utopia.json", "utf8"))));
  library.grant("habits");
  library.save("habits", { note: "Buy milk" });
  library.nearTake({ crdt: crdt.load().getMergeableContent() }); // a first round: the base
  const other = crdt.seed(BASE);
  library.save("habits", { note: "Buy milk and eggs" });
  crdt.identify("device-other", "iPad");
  crdt.edit(other, BASE, { data: { habits: { note: "Buy bread" } } }, () => Date.now() + 5000);
  crdt.wire(other);
  library.nearTake(crdt.wire(other));
}
beforeEach(() => {
  asked.length = 0;
  answer = '{"merged":"Buy milk and eggs and bread"}';
  vi.clearAllMocks();
});

it("keeps both versions when two devices change the same thing, and says so in the inbox", () => {
  clash();
  const [c] = library.conflicts().filter((x) => !x.done);
  expect(c).toMatchObject({ app: "habits", path: "habits/note", other: "Buy milk and eggs", keep: "Buy bread" });
  expect(library.data("habits")?.note).toBe("Buy bread"); // the newer stands
  expect(library.inbox()[0].title).toContain("Two devices changed");
  expect(open("inbox").state().conflicts).toHaveLength(1);
});

it("the Conflicts screen lists it and opens the comparison; the badge counts it", async () => {
  clash();
  const s = open("conflicts");
  expect(s.state().open).toMatchObject([{ title: expect.stringContaining("note") }]);
  await s.act("review", { id: (s.state().open[0] as unknown as { id: string }).id });
  expect(router.push).toHaveBeenCalledWith({ pathname: "/conflict", params: { id: expect.any(String) } });
  expect(open("conflicts", { app: "nothing" }).state().empty).toHaveLength(1);
});

it("the comparison shows the field with the words only one side has marked, and both devices and times", () => {
  clash();
  const c = library.conflicts()[0], s = open("conflict", { id: c.id! }), st = s.state() as unknown as Record<string, { label?: string; keep?: string; other?: string }[] | string>;
  expect(JSON.stringify(st)).toContain("**");
  expect(String(st.keepWho)).toMatch(/^(iPad|Another device) · /);
  expect(String(st.otherWho)).toMatch(/^Web · /);
  expect(marked("Buy milk and eggs", "Buy milk")).toEqual(["Buy milk **and eggs**", "Buy milk"]);
  expect(marked("5", "7")).toEqual(["5", "7"]); // numbers are plain
  expect(marked("see [here](http://x.y)", "see")[0]).toBe("see **\\[here\\]\\(http\\:\\/\\/x\\.y\\)**"); // never formatting or links
});

it("Keep that one puts the other version back, as a synced edit, and Undo takes it back", async () => {
  clash();
  const id = library.conflicts()[0].id!, s = open("conflict", { id });
  await s.act("other");
  expect(library.data("habits")?.note).toBe("Buy milk and eggs");
  expect(router.back).toHaveBeenCalled();
  expect(library.conflicts()[0].done).toMatchObject({ pick: "other" });
  expect(open("conflicts").state().done).toHaveLength(1);
  await open("conflicts").act("undo", { id });
  expect(library.data("habits")?.note).toBe("Buy bread");
  expect(library.conflicts()[0].done).toBeUndefined();
});

it("Combine starts from both versions and keeps what the person edits", async () => {
  clash();
  const c = library.conflicts()[0], s = open("conflict", { id: c.id! });
  expect(draft(c)).toBe("Buy bread\nBuy milk and eggs");
  await s.act("combine"); // an empty box means "start from both"
  expect(library.data("habits")?.note).toBe("Buy bread\nBuy milk and eggs");
  expect(library.conflicts()[0].done).toMatchObject({ pick: "merge" });
  expect(() => value({ ...c, keep: { a: 1 } }, "{oops")).toThrow(/valid JSON/);
});

it("Ask AI sends only the two versions, proposes, and changes nothing until it is accepted", async () => {
  clash();
  const c = library.conflicts()[0], text = await propose(c);
  expect(text).toBe("Buy milk and eggs and bread");
  expect(asked).toHaveLength(1);
  expect(asked[0]).toBe('Version A:\n"Buy bread"\n\nVersion B:\n"Buy milk and eggs"');
  expect(library.data("habits")?.note).toBe("Buy bread");
  expect(library.conflicts()[0].done).toBeUndefined();
  const s = open("conflict", { id: c.id! });
  const got = (await SYSTEM.conflict.ops!.ask({}, { id: c.id! })) as { can: unknown[] }[];
  expect(got[0].can).toHaveLength(1);
  expect(library.conflicts()[0].done).toBeUndefined(); // still not applied
  await s.act("useProposal", { text });
  expect(library.data("habits")?.note).toBe("Buy milk and eggs and bread");
  answer = "{\"x\":1}";
  await expect(propose(c)).rejects.toThrow(/not a merge/);
});

it("a locked app's versions stay sealed until it is unlocked, and are never sent to an AI", async () => {
  const seal = (v: unknown) => ({ $sealed: JSON.stringify(v), $k: "k" });
  const c = { app: "habits", path: "habits", other: seal({ a: 1, b: "x" }), at: 1, keep: seal({ a: 2, b: "x" }), keepAt: 2, id: "z" };
  expect(compare(c)).toEqual({ locked: true, fields: [] }); // shut: nothing to show
  await expect(propose(c)).rejects.toThrow(/never sent/);
  expect(asked).toEqual([]);
});

it("identical versions (a locked app sealed twice) are said to be the same; a delete against an edit shows as deleted", () => {
  expect(compare({ app: "n", path: "n/a", other: "x", at: 1, keep: "x", keepAt: 2 })).toEqual({ same: true, fields: [] });
  const del = compare({ app: "n", path: "n/a", other: "x", at: 1, keepGone: true, keepAt: 2 });
  expect(del.fields).toEqual([{ label: "", keep: "", other: "x" }]);
  expect(marked("", "x")).toEqual(["(nothing)", "x"]);
});

it("a backup merged in keeps its different values beside yours, and choosing them brings them in", () => {
  clash();
  const before = library.conflicts().length;
  library.save("habits", { note: "mine now" });
  const found = crdt.differ({ data: { habits: { note: "mine now", extra: 1 } } }, { data: { habits: { note: "from the backup", extra: 1 } } });
  expect(found).toHaveLength(1);
  library.keepBoth(found);
  const c = library.conflicts().find((x) => x.other === "from the backup")!;
  expect(c).toMatchObject({ keep: "mine now", by: "backup", keepBy: "here" });
  expect(library.conflicts()).toHaveLength(before + 1);
  library.keepBoth(found); // the same backup again: nothing doubles
  expect(library.conflicts()).toHaveLength(before + 1);
  library.settle(c.id!, "other");
  expect(library.data("habits")?.note).toBe("from the backup");
});

/** Two devices change two fields of the same record. */
function clash2() {
  localStorage.clear();
  library.install(parsePackage(JSON.parse(require("node:fs").readFileSync("apps/habits.utopia.json", "utf8"))));
  library.grant("habits");
  library.save("habits", { note: "Buy milk", extra: "a" });
  library.nearTake({ crdt: crdt.load().getMergeableContent() });
  const base = { data: { habits: { note: "Buy milk", extra: "a" } } }, other = crdt.seed(base);
  library.save("habits", { note: "Buy milk and eggs", extra: "mine" });
  crdt.identify("device-other", "iPad");
  crdt.edit(other, base, { data: { habits: { note: "Buy bread", extra: "theirs" } } }, () => Date.now() + 5000);
  library.nearTake(crdt.wire(other));
}

it("lists one row per record, naming the fields that differ", () => {
  clash2();
  const rows = open("conflicts").state().open as unknown as { sub: string }[];
  expect(library.conflicts().filter((c) => !c.done)).toHaveLength(2);
  expect(rows).toHaveLength(1);
  expect(rows[0].sub).toMatch(/2 fields differ.*note/);
});

it("a record's screen shows the other fields; settling one moves to the next; all-at-once settles each, undoable", async () => {
  clash2();
  const [a, b] = library.conflicts().filter((c) => !c.done);
  const s = open("conflict", { id: a.id! });
  expect(JSON.stringify(s.state())).toContain("1 more fields");
  await s.act("keepBoth");
  expect(library.conflicts().find((c) => c.id === a.id)!.done).toMatchObject({ pick: "merge" });
  expect(router.replace).toHaveBeenCalledWith({ pathname: "/conflict", params: { id: b.id } });
  await open("conflict", { id: b.id! }).act("keepAllTheirs");
  expect(library.conflicts().every((c) => c.done)).toBe(true);
  for (const c of library.conflicts()) await open("conflicts").act("undo", { id: c.id! }); // every losing value is still held, so each can be taken back
  expect(library.conflicts().every((c) => !c.done)).toBe(true);
  expect(library.conflicts().every((c) => c.other !== undefined && c.keep !== undefined)).toBe(true);
});
