// What one op does to the data and what run() answers today, every branch of AppRuntime's apply.
import { afterEach, describe, expect, it, vi } from "vitest";
import { hook, notAllowed } from "@utopia/util/say";
import { AppRuntime } from "@utopia/runtime/runtime";
import { CATALOG_ID, LIMITS, type UtopiaPackage } from "@utopia/runtime/package";
import { registerTools } from "@utopia/runtime/toolhost";

const cap = vi.hoisted(() => ({ steps: undefined as number | undefined }));
vi.mock("@utopia/net/build", async (orig) => {
  const real = await orig<typeof import("@utopia/net/build")>();
  return { ...real, limit: (k: Parameters<typeof real.limit>[0]) => (k === "actionsPerRun" && cap.steps !== undefined ? cap.steps : real.limit(k)) };
});
afterEach(() => { cap.steps = undefined; vi.restoreAllMocks(); registerTools(undefined as never); });

type O = Record<string, any>;
const ROWS = () => [{ id: "a", n: 1 }, { id: "b", n: 2 }, { id: "c", n: 3 }];
const make = (utopia: O = {}, data: O = {}, host: O = {}, saved?: O) => {
  const pkg = {
    name: "T", description: "t", utopia: { v: 1, id: "t", ...utopia },
    messages: ["home", "two"].map((surfaceId, i) => ({ version: "1.0", createSurface: { surfaceId, catalogId: CATALOG_ID, ...(i ? {} : { dataModel: { rows: ROWS(), n: 1, s: "x", on: false, o: { a: 1 }, ...data } }), components: [{ id: "root", component: "Text", text: "t" }] } })),
  } as unknown as UtopiaPackage;
  return new AppRuntime(pkg, saved as never, { save: () => undefined, ...host });
};
const ok = { status: "ok", errors: [] };
const rejected = (e: string) => ({ status: "rejected", errors: [e] });
/** Runs ops on a fresh app and returns the answer and the data. */
const run = async (ops: O[], data: O = {}, utopia: O = {}, host: O = {}, event: O = {}) => {
  const rt = make(utopia, data, host);
  return [await rt.run(ops as never, event), rt.data as O, rt] as const;
};
const path = (p: string) => ({ "@path": p });

describe("limits", () => {
  it("5000 steps, or fewer when the build says so", async () => {
    const many = (k: number) => [{ each: Array.from({ length: k }, () => 0), do: [{ inc: "/n" }] }];
    expect((await run(many(4999)))[0]).toEqual(ok);
    expect((await run(many(5000)))[0]).toEqual(rejected("This action is doing too much"));
    cap.steps = 2;
    expect((await run([{ inc: "/n" }, { inc: "/n" }]))[0]).toEqual(ok);
    expect((await run([{ inc: "/n" }, { inc: "/n" }, { inc: "/n" }]))[0]).toEqual(rejected("This action is doing too much"));
    cap.steps = 9999;
    expect((await run(many(5000)))[0]).toEqual(rejected("This action is doing too much"));
  });

  it("four seconds without waiting", async () => {
    let t = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (t += 2500));
    expect((await run([{ inc: "/n" }, { inc: "/n" }]))[0]).toEqual(ok);
    expect((await run([{ inc: "/n" }, { inc: "/n" }, { inc: "/n" }]))[0]).toEqual(rejected("This action is taking too long"));
  });

  it("a migration gets a hundred times the steps and ten times the time, and only changes data", () => {
    const mig = (ops: unknown, extra: O = {}) => make({ dataVersion: 1, migrations: { "1": ops }, ...extra }, {}, {}, { n: 1 });
    cap.steps = 1;
    expect(mig([{ each: Array.from({ length: 5100 }, () => 0), do: [{ inc: "/n" }] }]).failures).toEqual([]);
    let t = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (t += 15000));
    expect((mig([{ inc: "/n" }, { inc: "/n" }, { inc: "/n" }]).data as O).n).toBe(4);
    expect(mig([{ inc: "/n" }, { inc: "/n" }, { inc: "/n" }, { inc: "/n" }]).failures).toEqual(["Updating the data to version 1 failed, so the app opened on the data as it was: This action is taking too long"]);
    expect(mig([{ toast: "x" }]).failures).toEqual(["Updating the data to version 1 failed, so the app opened on the data as it was: a migration can't toast"]);
  });
});

describe("set and add", () => {
  it("sets a value, with a computed path", async () => {
    expect((await run([{ set: "/o/${/s}", to: path("/n") }]))[1].o).toEqual({ a: 1, x: 1 });
    expect((await run([{ set: "nope", to: 1 }]))[0]).toEqual(rejected("Bad path nope"));
  });

  it("adds an item with an id and time, at the end or on top; a plain value as it is", async () => {
    const [res, data] = await run([{ add: "/rows", item: { n: 4 } }, { add: "/rows", top: true, item: { n: 0, id: "mine", at: "then" } }, { add: "/names", item: "Bo" }, { add: "/names", top: true, item: "Al" }]);
    expect(res).toEqual(ok);
    expect(data.rows).toEqual([{ id: "mine", at: "then", n: 0 }, ...ROWS(), { id: expect.any(String), at: expect.stringMatching(/^\d{4}-/), n: 4 }]);
    expect(data.names).toEqual(["Al", "Bo"]);
    expect((await run([{ add: "/n", item: 1 }]))[0]).toEqual(rejected("add needs a list at /n"));
  });

  it("a list with a `by` field says which action made the item", async () => {
    const rt = make({ lists: { rows: { by: "text" } }, actions: { plus: [{ add: "/rows", item: { id: "z", at: "t" } }, { add: "/other", item: { id: "y", at: "t" } }] } });
    await rt.call("plus");
    expect([(rt.data as O).rows.at(-1), (rt.data as O).other]).toEqual([{ id: "z", at: "t", by: "plus" }, [{ id: "y", at: "t" }]]);
    const bare = make({ lists: { rows: { by: "text" } } });
    await bare.run([{ add: "/rows", item: { id: "z", at: "t" } }] as never, {});
    expect((bare.data as O).rows.at(-1)).toEqual({ id: "z", at: "t" });
  });

  it("a set takes the same row once; a model's rules hold", async () => {
    const same = { add: "/rows", item: { n: 2 } };
    expect((await run([same], {}, { model: { rows: { kind: "set" } } }))[1].rows).toEqual(ROWS());
    expect((await run([same], {}, { model: { rows: { kind: "bag" } } }))[1].rows).toHaveLength(4);
    expect((await run([{ add: "/rows", item: { n: 9 } }], {}, { model: { rows: { kind: "set" } } }))[1].rows).toHaveLength(4);
    expect((await run([{ add: "/rows", item: 7 }], {}, { model: { rows: { kind: "set" } } }))[1].rows).toHaveLength(4);
    const model = { model: { rows: { required: ["n"] } }, lists: { rows: { n: "number" } } };
    expect((await run([{ add: "/rows", submit: true, item: { n: "" } }], {}, model))[0].status).toBe("rejected");
    expect((await run([{ add: "/rows", item: { n: "" } }], {}, model))[0]).toEqual(ok);
  });
});

describe("remove", () => {
  it("without an id empties only when told, and clears a value", async () => {
    expect((await run([{ remove: "/rows" }]))[0]).toEqual(rejected('remove needs an id (or "all": true to empty the list) at /rows'));
    const [res, data] = await run([{ remove: "/rows", all: true }, { remove: "/s" }, { remove: "/o" }]);
    expect([res, data.rows, data.s, data.o]).toEqual([ok, undefined, undefined, undefined]);
  });
  it("a modelled list stays a list, every row through its delete rules", async () => {
    const model = { model: { rows: { relations: {} }, tags: { relations: { of: { to: "rows", kind: "one-to-many", onDelete: "cascade" } } } } };
    const [res, data] = await run([{ remove: "/rows", all: true }], { tags: [{ id: "t", of: "a" }, { id: "u", of: "gone" }] }, model);
    expect([res, data.rows, data.tags]).toEqual([ok, [], [{ id: "u", of: "gone" }]]);
    expect((await run([{ remove: "/none", all: true }], {}, { model: { none: {} } }))[1].none).toEqual([]);
  });
  it("one row by id", async () => {
    expect((await run([{ remove: "/rows", id: path("/$event/id") }], {}, {}, {}, { id: "b" }))[1].rows).toEqual([ROWS()[0], ROWS()[2]]);
    expect((await run([{ remove: "/n", id: "a" }]))[0]).toEqual(rejected("remove with an id needs a list at /n"));
    expect((await run([{ remove: "/rows", id: "zz" }]))[0]).toEqual({ status: "rejected", errors: ["Nothing with id zz in /rows"], gone: true });
    expect((await run([{ remove: "/nothing", id: "a" }, { inc: "/n" }]))[0]).toEqual(ok);
    const blocked = { model: { tags: { relations: { of: { to: "rows", kind: "one-to-many", onDelete: "block" } } } } };
    expect((await run([{ remove: "/rows", id: "a" }], { tags: [{ id: "t", of: "a" }] }, blocked))[0]).toEqual(rejected("Can't delete: 1 tags still use it (of)"));
    expect((await run([{ remove: "/rows", id: "b" }], { tags: [{ id: "t", of: "a" }] }, blocked))[1].rows).toEqual([ROWS()[0], ROWS()[2]]);
  });
});

describe("patch, toggle, move, inc, reset", () => {
  it("Save of a form open here finds its entry in the list somebody moved it to meanwhile; without that form, or in two lists, nobody guesses", async () => {
    const save = { patch: "/rows", id: "m", with: { n: 9 } }, moved = { done: [{ id: "m", n: 1, by: "Ben" }], ui: { editing: "m" } }, no = rejected("Nothing with id m in /rows");
    const [res, data] = await run([save], moved); expect([res, data.rows, data.done]).toEqual([ok, ROWS(), [{ id: "m", n: 9, by: "Ben" }]]);
    expect((await run([save], { done: moved.done, draft: { id: "m" } }))[1].done).toEqual(data.done);
    for (const d of [{ done: moved.done }, { ...moved, later: moved.done }]) expect((await run([save], d))[0]).toEqual(no);
  });
  it("patch", async () => {
    expect((await run([{ patch: "/rows", id: "b", with: { n: 9 } }]))[1].rows).toEqual([ROWS()[0], { id: "b", n: 9 }, ROWS()[2]]);
    expect((await run([{ patch: "/o", with: { b: 2 } }, { patch: "/n", with: { b: 2 } }]))[1]).toMatchObject({ o: { a: 1, b: 2 }, n: { b: 2 } });
    expect((await run([{ patch: "/o", with: 3 }]))[0]).toEqual(rejected("patch needs a `with` object"));
    expect((await run([{ patch: "/n", id: "a", with: {} }]))[0]).toEqual(rejected("patch with an id needs a list at /n"));
    expect((await run([{ patch: "/rows", id: "zz", with: {} }]))[0]).toEqual(rejected("Nothing with id zz in /rows"));
    expect((await run([{ patch: "/none", id: "zz", with: {} }]))[0]).toEqual(rejected("Nothing with id zz in /none"));
    const model = { model: { rows: { required: ["n"] } } };
    expect((await run([{ patch: "/rows", id: "a", submit: true, with: { n: "" } }], {}, model))[0].status).toBe("rejected");
  });
  it("toggle", async () => {
    expect((await run([{ toggle: "/on" }, { toggle: "/new" }, { toggle: "/s" }]))[1]).toMatchObject({ on: true, new: true, s: true }); // any text but "true" reads as no
    expect((await run([{ toggle: "/o" }]))[0]).toEqual(rejected("toggle needs a yes/no value at /o"));
    expect((await run([{ toggle: "/rows" }]))[0]).toEqual(rejected("toggle needs a yes/no value at /rows"));
  });
  it("move", async () => {
    const order = async (id: string, by: unknown) => (await run([{ move: "/rows", id, by }]))[1].rows.map((r: O) => r.id).join("");
    expect([await order("a", 1), await order("c", -1), await order("a", 99), await order("c", -99), await order("b", "1.9"), await order("a", "x"), await order("a", -1)]).toEqual(["bac", "acb", "bca", "cab", "acb", "abc", "abc"]);
    expect((await run([{ move: "/n", id: "a", by: 1 }]))[0]).toEqual(rejected("move needs a list at /n"));
    expect((await run([{ move: "/none", id: "a", by: 1 }]))[0]).toEqual(ok);
    expect((await run([{ move: "/rows", id: "zz", by: 1 }]))[0]).toEqual(rejected("Nothing with id zz in /rows"));
  });
  it("inc", async () => {
    const [res, data] = await run([{ inc: "/n" }, { inc: "/n", by: -5 }, { inc: "/n", by: "x" }, { inc: "/new" }, { inc: "/num", by: 2 }, { inc: "/blank" }], { num: "4", blank: " " });
    expect([res, data.n, data.new, data.num, data.blank]).toEqual([ok, -3, 1, 6, 1]);
    for (const p of ["/s", "/o", "/rows"]) expect((await run([{ inc: p }]))[0], p).toEqual(rejected(`inc needs a number at ${p}`));
  });
  it("reset goes back to the starting data", async () => {
    const [res, data] = await run([{ set: "/o/a", to: 5 }, { set: "/extra", to: 5 }, { reset: "/o" }, { reset: "/extra" }]);
    expect([res, data.o, data.extra]).toEqual([ok, { a: 1 }, undefined]);
  });
});

describe("go, back, each, if, toast", () => {
  it("screens", async () => {
    const rt = make();
    await rt.run([{ back: true }] as never, {});
    expect(rt.stack).toEqual(["home"]);
    await rt.run([{ go: "two" }, { go: "two" }] as never, {});
    expect(rt.stack).toEqual(["home", "two"]);
    await rt.run([{ back: true }, { go: { "@path": "/to" } }] as never, {});
    expect(await rt.run([{ go: "nah" }] as never, {})).toEqual(rejected("Unknown screen nah"));
    expect(await rt.run([{ go: path("/n") }] as never, {})).toEqual(rejected("Unknown screen 1"));
    await rt.run([{ set: "/to", to: "two" }, { go: path("/to") }] as never, {});
    expect(rt.stack).toEqual(["home", "two"]);
  });
  it("each, with its item and index, also across a wait; a non-list runs nothing", async () => {
    const step = { add: "/seen", item: { id: path("/$event/index"), at: path("/$event/item") } };
    expect((await run([{ each: ["p", "q"], do: [step] }, { each: path("/n"), do: [step] }, { each: ["r"] }]))[1].seen).toEqual([{ id: 0, at: "p" }, { id: 1, at: "q" }]);
    const native = vi.fn(async () => "got");
    const [res, data] = await run([{ each: ["p", "q"], do: [{ native: "device", into: "/got" }, step] }], {}, {}, { native });
    expect([res, native.mock.calls.length, data.seen]).toEqual([ok, 2, [{ id: 0, at: "p" }, { id: 1, at: "q" }]]);
  });
  it("if", async () => {
    expect((await run([{ if: true, then: [{ set: "/s", to: "then" }], else: [{ set: "/s", to: "else" }] }]))[1].s).toBe("then");
    expect((await run([{ if: "false", then: [{ set: "/s", to: "then" }], else: [{ set: "/s", to: "else" }] }]))[1].s).toBe("else");
    expect((await run([{ if: true }, { if: false, then: [] }]))[0]).toEqual(ok);
  });
  it("toast, also with no one to show it; none once a reminder was refused", async () => {
    const toast = vi.fn();
    await run([{ toast: path("/n") }], {}, {}, { toast });
    expect(toast.mock.calls).toEqual([["1"]]);
    expect((await run([{ toast: "x" }]))[0]).toEqual(ok);
    toast.mockClear();
    const [res] = await run([{ native: "notify" }, { toast: "Reminder set" }], {}, {}, { toast, native: async () => { throw new Error("no permission"); } });
    expect([res, toast.mock.calls]).toEqual([{ status: "partial", errors: ["no permission"] }, [["no permission"]]]);
  });
  it("a permission the device refused is said in the person's language, and not as something stopped halfway", async () => {
    const toast = vi.fn(), { w } = hook;
    hook.w = (t, v = {}) => w(({ "Allow this for Utopia in your device or browser settings: {what}.": "Erlaube Utopia: {what}.", camera: "Kamera" } as Record<string, string>)[t] ?? t, v);
    try {
      await run([{ native: "scan", into: "/n" }], {}, {}, { toast, native: async () => { throw notAllowed("camera"); } });
      expect(toast.mock.calls).toEqual([["Erlaube Utopia: Kamera."]]);
    } finally { hook.w = w; }
  });
});

describe("ask, native, call, script", () => {
  it("ask", async () => {
    expect((await run([{ ask: "q" }]))[0]).toEqual(rejected("AI is not connected — add a key in Utopia settings"));
    const ask = vi.fn(async () => '```json\n{"a":1}\n```');
    expect((await run([{ ask: path("/n") }], {}, {}, { ask }))[0]).toEqual(ok);
    expect(ask.mock.calls).toEqual([["1"]]);
    const data = (await run([{ ask: "q", into: "/text" }, { ask: "q", into: "/obj", json: true }], {}, {}, { ask }))[1];
    expect([data.text, data.obj]).toEqual(['```json\n{"a":1}\n```', { a: 1 }]);
  });
  it("native", async () => {
    expect((await run([{ native: "share" }]))[0]).toEqual(rejected("share is not available here"));
    const native = vi.fn(async (kind: string) => (kind === "pickImage" ? undefined : kind === "notify" ? undefined : "res"));
    const [res, data] = await run([{ native: "share", args: path("/n") }, { native: "device", into: "/got" }, { native: "pickImage", into: "/s" }, { set: "/during", to: path("/s") }, { native: "notify", into: "/o" }], {}, {}, { native });
    expect([res, data.got, data.s, data.during, data.o]).toEqual([ok, "res", "x", undefined, { a: 1 }]);
    expect(native.mock.calls.map((c) => c.slice(0, 2))).toEqual([["share", 1], ["device", undefined], ["pickImage", undefined], ["notify", undefined]]);
    const stop = Object.assign(new Error("stopped"), { name: "AbortError" });
    expect((await run([{ native: "notify" }], {}, {}, { native: async () => { throw stop; } }))[0]).toEqual({ status: "cancelled", errors: ["stopped"] });
    expect((await run([{ native: "share" }], {}, {}, { native: async () => { throw new Error("boom"); } }))[0]).toEqual({ status: "partial", errors: ["boom"] });
  });
  it("the same tap while its reminder is being set up does nothing", async () => {
    let done = () => {};
    const rt = make({}, {}, { native: () => new Promise<void>((r) => (done = r)) });
    const first = rt.run([{ native: "notify" }] as never, {});
    await Promise.resolve();
    expect(await rt.run([{ native: "notify" }] as never, {})).toEqual({ status: "cancelled", errors: [] });
    done();
    expect(await first).toEqual(ok);
  });
  it("call runs another action with its arguments, also across a wait", async () => {
    const actions = { add: [{ inc: "/n", by: path("/$event/by") }], plain: [{ inc: "/n" }], wait: [{ native: "device", into: "/got" }], self: [{ call: "self" }] };
    const utopia = { actions }, host = { native: async () => "g" };
    expect((await run([{ call: "add", args: { by: 4 } }, { call: "plain" }, { call: "plain", args: 3 }], {}, utopia))[1].n).toBe(7);
    expect((await run([{ call: "wait" }, { call: "plain" }], {}, utopia, host))[1]).toMatchObject({ got: "g", n: 2 });
    expect((await run([{ call: "nah" }], {}, utopia))[0]).toEqual(rejected("call: no action nah"));
    expect((await run([{ call: "nah" }]))[0]).toEqual(rejected("call: no action nah"));
    expect((await run([{ call: "self" }], {}, utopia))[0]).toEqual(rejected(`call: actions calling actions more than ${LIMITS.depth} deep (does an action call itself without end?)`));
    expect((await run(Array.from({ length: LIMITS.depth + 1 }, () => ({ call: "plain" })), {}, utopia))[0]).toEqual(ok);
    expect((await run(Array.from({ length: LIMITS.depth + 1 }, () => ({ call: "wait" })), {}, utopia, host))[0]).toEqual(ok);
  });
  it("script", async () => {
    registerTools({ script: async (body: string, args: unknown) => JSON.stringify([body, args]) } as never);
    expect((await run([{ script: "return 1", args: { a: path("/n") }, into: "/out" }]))[1].out).toEqual(["return 1", { a: 1 }]);
  });
  it("an op nobody knows", async () => {
    expect((await run([{ nope: 1 }]))[0]).toEqual(rejected("Unknown op nope"));
  });
});
