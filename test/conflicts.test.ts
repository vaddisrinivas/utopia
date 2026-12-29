// @vitest-environment jsdom
// Conflicts a person can settle (Lane C1): two devices change the same thing, both versions are kept, the screens show them field by field,
// and every way of settling (keep, keep other, combine, AI proposal, undo) is a synced edit that can be taken back.
import MarkdownIt from "markdown-it";
import { beforeEach, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: vi.fn(() => true), canDismiss: () => false };
vi.doMock("expo-router", () => ({ router }));
const asked: string[] = [];
let answer = '{"merged":"Buy milk and eggs and bread"}';
vi.doMock("@utopia/ai/brain", () => ({ smallAI: () => ({ name: "t", reply: async (m: { content: string }[]) => (asked.push(m[0].content), answer) }) }));
const { SYSTEM } = await import("../src/shell/sys");
const { common } = await import("../src/shell/sys/kit");
const { scope } = await import("../src/shell/capabilities");
const { parsePackage } = await import("@utopia/runtime/package");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { library } = await import("@utopia/device/device");
const crdt = await import("@utopia/runtime/session/crdt");
const { compare, draft, marked, propose, value } = await import("@utopia/sync/conflicts");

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
  library.nearTake({ v: 5, crdt: crdt.load().getMergeableContent() }); // a first round: the base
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

it("with nothing to settle, but a locked app's change waiting on Devices, the screen says where it waits and never that there is nothing", () => {
  localStorage.clear();
  localStorage.setItem("utopia:heldChanges", JSON.stringify({ groups: [{ name: "", at: 1e12, came: "I7Lrg", cells: { [JSON.stringify(["j", '["data"]', "habits"])]: ['{"$sealed":"aa","$k":"k1"}', "P9xlACh---3I7Lrg"] } }], dropped: [] }));
  for (const p of [{}, { app: "habits" }] as Record<string, string>[]) {
    const s = open("conflicts", p).state();
    expect([s.empty, s.open]).toEqual([[], []]);
    expect(s.waits).toEqual([{ text: expect.stringContaining("Settings › Devices") }]);
    expect(JSON.stringify(s.waits)).not.toContain("$sealed");
  }
  expect(open("conflicts", { app: "nothing" }).state()).toMatchObject({ empty: [{}], waits: [] });
  localStorage.clear();
});

it("the comparison shows the field with the words only one side has marked, and both devices and times", () => {
  clash();
  const c = library.conflicts()[0], s = open("conflict", { id: c.id! }), st = s.state() as unknown as Record<string, { label?: string; keep?: string; other?: string }[] | string>;
  expect(JSON.stringify(st)).toContain("**");
  expect(String(st.keepWho)).toMatch(/^(iPad|Another device) · /);
  expect(String(st.otherWho)).toMatch(/^Web · /);
  expect(marked("Buy milk and eggs", "Buy milk")).toEqual(["Buy milk **and eggs**", "Buy milk"]);
  expect(marked("then-typed-on-B", "typed-on-B")).toEqual(["**then**\\-typed\\-on\\-B", "typed\\-on\\-B"]);
  expect(marked("5", "7")).toEqual(["5", "7"]); // numbers are plain
  expect(marked("see [here](http://x.y)", "see")[0]).toBe("see **\\[here\\]\\(http\\:\\/\\/x\\.y\\)**"); // never formatting or links
});

// markdown-it (what the Text on the screen reads) closes a bold only where its marks meet a space or a letter the right way round.
it.each([
  ["then-typed-on-B", "typed-on-B"], ["then-typed-", "then-on-B"], ["then-on-B", "then-typed-"], ["a(b)c", "ac"], ["wow!great", "wow great"], ["a-b", "a+b"], ["mine **bold** too", "mine"], ["x**y", "xy"], ["今日は雨。明日", "今日は晴れ。明日"], ["*", "**"], ["Buy milk, eggs", "Buy bread, eggs"], ["one\ntwo-", "one\nthree-x"],
])("no mark is shown as text, and nothing of the words is lost: %j and %j", (a, b) => {
  const text = (md: string) => new MarkdownIt({ breaks: true }).parse(md, {}).flatMap((t) => (t.children ?? []).map((c) => (c.type === "softbreak" || c.type === "hardbreak" ? "\n" : c.content))).join("");
  expect(marked(a, b).map(text)).toEqual([a, b]);
});

it("the comparison opened as the first page (reloaded) goes to the list after an answer, not nowhere", async () => {
  for (const [act, context] of [["other", {}], ["keepAllMine", {}]] as const) {
    clash(); router.canGoBack.mockReturnValueOnce(false);
    await open("conflict", { id: library.conflicts()[0].id! }).act(act, context);
    expect(router.replace, act).toHaveBeenCalledWith("/conflicts");
    router.replace.mockClear();
  }
  expect(router.back).not.toHaveBeenCalled();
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

it("a question that a shared app's round found keeps both versions, asks once, and choosing either one takes effect", () => {
  for (const [pick, note] of [["other", "Buy bread"], ["keep", "Buy milk"]] as const) {
    localStorage.clear();
    library.install(parsePackage(JSON.parse(require("node:fs").readFileSync("apps/habits.utopia.json", "utf8"))));
    library.grant("habits"); library.save("habits", { note: "Buy milk" });
    const share = crdt.load(), old = Date.now() - 400 * 864e5; // the share has a store of its own; what it found comes as a list
    crdt.record(share, [{ app: "habits", path: "habits/note", row: '["data","habits"]', cell: "note", other: "Buy bread", keep: "Buy milk", at: old, keepAt: old + 1, by: "a", keepBy: "b", ids: "1a|2b" }]);
    const listed = crdt.open(share);
    library.keepBoth(listed);
    for (let i = 0; i < 3; i++) library.keepBoth(crdt.open(share)); // every later round brings it again
    expect(library.conflicts().map((c) => [c.id, c.other, c.keep, c.row, c.cell, c.done])).toEqual([[listed[0].id, "Buy bread", "Buy milk", listed[0].row, "note", undefined]]);
    library.settle(listed[0].id!, pick);
    expect(library.data("habits")?.note).toBe(note);
    library.keepBoth(crdt.open(share)); // answered: the share's next round doesn't ask again
    expect(library.conflicts().filter((c) => !c.done)).toEqual([]);
  }
});
it("a question about a change from long ago stays until it is answered, however many others were", () => {
  const s = crdt.load(), now = Date.now(), one = (i: number, at: number) => ({ app: "n", path: `n/${i}`, row: '["data","n"]', cell: String(i), other: "a", keep: "b", at, keepAt: at + 1, ids: `${i}` });
  crdt.record(s, [one(0, now - 500 * 864e5), one(1, 2)], now);
  const first = crdt.open(s).map((c) => c.id);
  crdt.record(s, Array.from({ length: 250 }, (_, i) => one(i + 2, now)), now);
  for (const c of crdt.open(s)) if (!first.includes(c.id)) crdt.resolve(s, c.id!, "keep", undefined, now);
  crdt.compact(s, now + 400 * 864e5);
  expect(crdt.open(s).map((c) => c.id).sort()).toEqual([...first].sort());
});

/** Two devices change two fields of the same record. */
function clash2() {
  localStorage.clear();
  library.install(parsePackage(JSON.parse(require("node:fs").readFileSync("apps/habits.utopia.json", "utf8"))));
  library.grant("habits");
  library.save("habits", { note: "Buy milk", extra: "a" });
  library.nearTake({ v: 5, crdt: crdt.load().getMergeableContent() });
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

/** This device deletes a row; another, not having seen that, ticks it later. */
function torn() {
  localStorage.clear();
  library.install(parsePackage(JSON.parse(require("node:fs").readFileSync("apps/habits.utopia.json", "utf8"))));
  library.grant("habits");
  const rows = [{ id: "r1", name: "Pay rent", done: false }], base = { data: { habits: { habits: rows } } };
  library.save("habits", { habits: rows });
  library.nearTake({ v: 5, crdt: crdt.load().getMergeableContent() });
  const other = crdt.seed(base);
  library.save("habits", { habits: [] });
  crdt.identify("device-other", "iPad");
  crdt.edit(other, base, { data: { habits: { habits: [{ ...rows[0], done: true }] } } }, () => Date.now() + 5000);
  library.nearTake(crdt.wire(other));
}

it("a record deleted here and edited there is one thing to settle, and its id is never shown", async () => {
  torn();
  const waiting = library.conflicts().filter((c) => !c.done);
  expect(waiting.map((c) => c.cell)).toContain("id"); // held, so the record settles whole
  const rows = open("conflicts").state().open as unknown as { id: string; title: string; sub: string }[];
  expect(rows).toHaveLength(1);
  expect(rows[0].sub).toMatch(/^2 fields differ: (name, done|done, name)$/);
  expect(JSON.stringify(open("inbox").state().conflicts)).toContain("Two devices changed the same thing");
  const s = open("conflict", { id: rows[0].id }), more = JSON.stringify(s.state().more);
  expect(more).toContain("1 more fields");
  expect(more).not.toMatch(/\bid\b/);
  await s.act("keepAllTheirs");
  expect(library.conflicts().every((c) => c.done)).toBe(true);
});

it.each(["gone", "whole"])("an entry deleted here that got a new field elsewhere: the answer leaves it %s, never a part of it, and taken back it is whole", (want) => {
  const base = { data: { habits: { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Read" }] } } }, file = crdt.seed(base).getMergeableContent(), full = { id: "b", name: "Read", note: "Later" };
  const [s, other] = [crdt.load(file), crdt.load(file)], list = (x: typeof s) => (crdt.snapshot(x) as typeof base).data.habits.habits.filter((r) => r.id !== "a");
  crdt.identify("device-here", "Mac");
  crdt.edit(s, base, { data: { habits: { habits: [base.data.habits.habits[0]] } } }, () => Date.now() - 2000);
  crdt.wire(s);
  crdt.identify("device-other", "iPad");
  crdt.edit(other, base, { data: { habits: { habits: [base.data.habits.habits[0], full] } } }, () => Date.now() - 1000);
  const sent = crdt.wire(other);
  crdt.identify("device-here", "Mac");
  crdt.take(s, sent);
  const c = crdt.conflicts(s).find((x) => !x.done)!;
  expect(list(s)).toEqual([full]);
  crdt.resolve(s, c.id!, !!c.gone === (want === "gone") ? "other" : "keep");
  expect([list(s), crdt.conflicts(s).filter((x) => !x.done)]).toEqual([want === "gone" ? [] : [full], []]);
  crdt.unresolve(s, c.id!);
  expect(list(s)).toEqual([full]);
});

it("the same two versions asked about more than once, either way round, are one question with one answer, and one Undo", () => {
  clash();
  const at = Date.now() - 5000, row = '["data","habits"]', q = (n: number, other: string, keep: string) => ({ app: "habits", path: "habits/note", row, cell: "note", other, keep, at: at + n, keepAt: at + n + 1, by: "a", keepBy: "b", ids: `${n}a|${n}b` });
  const [first] = library.conflicts(), [A, B] = [first.other, first.keep] as string[];
  library.keepBoth([q(1, A, B), q(2, B, A), q(3, "Tea", B)] as never);
  const list = () => library.conflicts().filter((c) => !c.done), row1 = open("conflicts").state().open as { sub: string }[];
  expect(list()).toHaveLength(4);
  expect(row1.map((r) => r.sub)).toEqual(["2 fields differ: note, note"]); // the other text (Tea) is a question of its own
  library.settle(first.id!, "other");
  expect(library.data("habits")).toMatchObject({ note: A });
  expect(list().map((c) => c.other)).toEqual(["Tea"]);
  library.settle(first.id!, "undo");
  expect(library.data("habits")).toMatchObject({ note: B });
  expect(list()).toHaveLength(4);
});
it("a pair of versions kept twice, once each way round, is one entry on the Conflicts screen", () => {
  clash();
  const at = Date.now() - 5000, [{ keep, other }] = library.conflicts(), sees = () => (open("conflicts").state().open as { title: string; sub: string }[]).map((r) => [r.title, r.sub]), once = sees();
  library.keepBoth([{ app: "habits", path: "habits/note", row: '["data","habits"]', cell: "note", other: keep, keep: other, at, keepAt: at + 1, by: "a", keepBy: "b", ids: "1a|2b" }] as never);
  expect(library.conflicts()).toHaveLength(2);
  expect([once.length, sees().map(([title]) => title)]).toEqual([1, once.map(([title]) => title)]);
  expect(sees()[0]![1]).not.toMatch(/fields differ/);
});
it("a deleted entry asked about twice, once each way round, is settled by one answer; one that differs in a field stays", () => {
  for (const pick of ["keep", "other"] as const) for (const same of [true, false]) {
    const s = crdt.seed({ data: { n: { items: [{ id: "x", t: "Run" }] } } }), now = Date.now(), row = '["data","n","items",["x"]]';
    const both = (n: number, gone: boolean, name: string) => ["id", "t"].map((cell) => Object.defineProperty({ app: "n", path: `n/items/x/${cell}`, row, cell, [gone ? "keep" : "other"]: cell === "id" ? "x" : name, [gone ? "gone" : "keepGone"]: true, at: now - 100 + n, keepAt: now - 99 + n, by: "a", keepBy: "b", ids: `${n}a|${n}b` }, "g", { value: '["data","n","items",["x"]]' }));
    crdt.record(s, [...both(1, true, "Run"), ...both(5, false, same ? "Run" : "Walk")] as never, now);
    const c = crdt.open(s).find((x) => x.gone && x.cell === "t")!;
    crdt.resolve(s, c.id!, pick, undefined, now);
    expect((crdt.snapshot(s) as { data: { n: { items: unknown[] } } }).data.n.items).toEqual(pick === "keep" ? [{ id: "x", t: "Run" }] : []);
    expect(crdt.open(s)).toHaveLength(same ? 0 : 2);
  }
});
it("answered on one device before the other device's question about the same two versions came: that one is closed too, and a later edit is asked about", () => {
  const now = Date.now(), row = '["data","n"]', q = (n: number, other: string, keep: string) => ({ app: "n", path: "n/t", row, cell: "t", other, keep, at: now + n, keepAt: now + n + 1, by: "a", keepBy: "b", ids: `${n}a|${n}b` });
  const phone = crdt.seed({ data: { n: { t: "B" } } }), tablet = crdt.load(phone.getMergeableContent());
  crdt.record(phone, [q(1, "A", "B")] as never, now);
  crdt.record(tablet, [q(3, "B", "A"), q(60_000, "A", "B")] as never, now);
  crdt.resolve(phone, crdt.open(phone)[0].id!, "other", undefined, now + 1000);
  crdt.take(phone, { crdt: tablet.getMergeableContent() });
  crdt.record(phone, [], now + 2000);
  expect(crdt.open(phone).map((c) => c.at)).toEqual([now + 60_000]);
  expect(crdt.conflicts(phone).filter((c) => c.done).map((c) => c.done!.pick).sort()).toEqual(["keep", "other"]); // each says that A stands
  crdt.unresolve(phone, crdt.conflicts(phone).find((c) => c.done)!.id!, now + 3000);
  expect(crdt.open(phone)).toHaveLength(3);
});
it("the questions read from a store's text are those of the store itself, answered, emptied and nameless ones too", () => {
  const s = crdt.load(), now = Date.now(), one = (i: number, more: object = {}) => ({ app: i % 2 ? "habits" : "notes", path: `habits/note${i}`, row: '["data","habits"]', cell: `note${i}`, other: `a${i}`, keep: `b${i}`, at: now - i, keepAt: now, by: "ann", keepBy: "ben", ids: `${i}`, ...more });
  crdt.edit(s, { data: { habits: { note: "x" } } }, { data: { habits: { note: "y", list: [{ id: "a", n: 1 }] } } });
  crdt.record(s, [one(1), one(2, { gone: true }), one(3, { keepGone: true }), one(4, { other: { deep: [1, null] } })]);
  s.setCell("d", "ann", "n", "Ann's phone"); const [a, b] = crdt.conflicts(s);
  s.setCell("k", a!.id!, "rs", JSON.stringify({ pick: "keep", at: now, by: "ann" })); s.setPartialRow("k", b!.id!, { a: "", p: "", o: "null", w: "null", row: "", cell: "" }); s.delCell("k", b!.id!, "lb", true);
  const text = JSON.parse(JSON.stringify(s.getMergeableContent()));
  expect(crdt.asksIn(text)).toEqual(crdt.conflicts(crdt.load(text))); expect(crdt.asksIn(text)).toHaveLength(4);
  expect([crdt.asksIn(undefined), crdt.asksIn(crdt.load().getMergeableContent())]).toEqual([[], []]);
});

/** Sync off: a task added, backed up, marked done, and the backup merged back in. One question, many cells never sent. */
function merged() {
  localStorage.clear();
  library.install(parsePackage(JSON.parse(require("node:fs").readFileSync("apps/my-day.utopia.json", "utf8"))));
  library.grant("my-day");
  const task = { id: "t83e53ddd3d7a273f", title: "Water the plants", done: false };
  library.save("my-day", { tasks: [task] });
  const backup = { data: { "my-day": structuredClone(library.data("my-day")) } };
  library.save("my-day", { tasks: [{ ...task, done: true }] });
  library.keepBoth(crdt.differ({ data: { "my-day": library.data("my-day") } }, backup));
}

it("the Conflicted badge counts the questions, not the changes waiting to be sent", () => {
  merged();
  library.save("my-day", { tasks: [...(library.data("my-day")!.tasks as never[]), { id: "t2", title: "Buy soil", done: false }] as never }); // still unsent
  expect(library.dataState("my-day").pending).toBeGreaterThan(1);
  const bar = SYSTEM.appframe.state!({ id: "my-day", part: "bar" }) as unknown as { bar: { conflict: { label: string }[] }[] };
  expect(bar.bar[0].conflict).toEqual([{ label: "Conflicted · 1" }]);
  expect(scope(["syncStatus"], true).state().syncStatus).toMatchObject({ label: "Conflicted · 1" });
  expect((SYSTEM.appsettings.state!({ id: "my-day" }) as unknown as { page: { sync: string }[] }).page[0].sync).toBe("Conflicted · 1");
});

it("the Conflicts screens name a task by its title, not its id", () => {
  merged();
  const [c] = library.conflicts().filter((x) => !x.done);
  const list = JSON.stringify(open("conflicts").state().open), head = JSON.stringify(open("conflict", { id: c.id! }).state().head);
  library.settle(c.id!, "keep");
  const done = JSON.stringify(open("conflicts").state().done);
  for (const shown of [list, head, done]) {
    expect(shown).toContain("Water the plants");
    expect(shown.replace(/"id":"[^"]*",?/g, "")).not.toContain("t83e53ddd3d7a273f");
  }
});

it("typed here and never sent to a shared app: the versions are yours and what the others have, not two times 'Another device'", () => {
  clash();
  const of = (list: object[]) => ({ data: { habits: { habits: list } } }), found = crdt.offered(of([{ id: "a", name: "Mine" }, { id: "b", name: "Mine too" }]), of([{ id: "a", name: "Theirs" }, { id: "b", name: "As it was" }]));
  found.find((c) => c.other === "Mine")!.keepBy = "else"; library.keepBoth(found);
  const names = (other: string) => { const { id } = library.conflicts().find((c) => c.other === other)!, s = open("conflict", { id: id! }).state() as unknown as { keepWho: string; otherWho: string; pick: { keepLabel: string }[] }; return [s.keepWho, s.otherWho, s.pick[0]!.keepLabel]; };
  expect(names("Mine")).toEqual(["Somebody else", "You", "Keep this one: Somebody else"]);
  expect(names("Mine too")).toEqual(["In use now", "You", "Keep this one: In use now"]);
  expect(JSON.stringify(open("conflicts").state().open)).not.toContain("Another device");
});

it("a number is shown and combined as the app shows it, not as it is stored: with what was moved since, and a count without its running number", () => {
  localStorage.clear();
  for (const id of ["envelope-budget", "savings-jars"]) library.install(parsePackage(JSON.parse(require("node:fs").readFileSync(`apps/${id}.utopia.json`, "utf8"))));
  library.save("envelope-budget", { accounts: [{ id: "a", name: "Bank", kind: "Bank", balance: 95 }], transfers: [{ id: "m", amount: 35, up: ["a"], down: [] }, { id: "n", amount: 5, up: [], down: ["a"] }] });
  const now = Date.now(), q = (app: string, list: string, cell: string, other: unknown, keep: unknown) => ({ app, path: `${app}/${list}/a/${cell}`, row: JSON.stringify(["data", app, list, ["a"]]), cell, other, keep, at: now - 9, keepAt: now, by: "x", keepBy: "y", ids: `${other}` });
  library.keepBoth([q("envelope-budget", "accounts", "balance", 170, 95)]); library.keepBoth([q("savings-jars", "jars", "counted", "300 (3)", "200")]);
  const [n, t] = ["envelope-budget", "savings-jars"].map((app) => library.conflicts().find((c) => c.app === app)!);
  expect([n, t].map((c) => compare(c!).fields.map((f) => [f.keep, f.other]))).toEqual([[["125", "200"]], [["200", "300"]]]); // moved: 35 in, 5 out
  expect([draft(n!), value(n!, "150"), draft(t!)]).toEqual(["125", 120, "200\n300"]);
  library.settle(n!.id!, "merge", value(n!, "150")); expect((library.data("envelope-budget")!.accounts as { balance: number }[])[0]!.balance).toBe(120);
});
