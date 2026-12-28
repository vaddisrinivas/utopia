// @no-shell
import { describe, expect, it, vi } from "vitest";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime, type RuntimeHost } from "@utopia/runtime/runtime";

const ev = (name: string) => ({ action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context: { id: "a" } } }) as never;
type O = Record<string, unknown>;
const make = (op: O | O[], host: RuntimeHost = {}) => {
  const screen = (surfaceId: string, dataModel = {}) => ({ version: "1.0", createSurface: { surfaceId, catalogId: "https://utopia.dev/catalog/v1", dataModel, components: [{ id: "root", component: "Text", text: "x" }] } });
  const pkg = {
    name: "G", description: "",
    utopia: { v: 1, id: "g", actions: { act: [op].flat() } },
    messages: [screen("home", { list: [{ id: "a" }, { id: "b" }], num: 1, word: "hi", numText: "5", flag: false, obj: { k: 1 }, empty: "" }), screen("two")],
  } as unknown as UtopiaPackage;
  return new AppRuntime(pkg, undefined, host);
};
const run = async (op: Record<string, unknown>) => {
  const rt = make(op);
  await rt.onAction(ev("act"));
  return rt;
};
const refused = async (op: Record<string, unknown>, re: RegExp) => {
  const rt = await run(op);
  expect(rt.failures.join()).toMatch(re);
  return rt;
};

describe("guards: refuse the wrong kind of data", () => {
  it("add needs a list (missing is fine)", async () => {
    await refused({ add: "/num", item: 1 }, /add needs a list/);
    await refused({ add: "/obj", item: 1 }, /add needs a list/);
    expect((await run({ add: "/fresh", item: 1 })).failures).toEqual([]);
    expect((await run({ add: "/list", item: 1 })).data.list).toHaveLength(3);
  });
  it("remove without id needs all:true for a list", async () => {
    const rt = await refused({ remove: "/list" }, /remove needs an id/);
    expect(rt.data.list).toHaveLength(2);
    expect((await run({ remove: "/list", all: true })).data.list ?? null).toBeNull();
    expect((await run({ remove: "/obj" })).failures).toEqual([]);
    expect((await run({ remove: "/list", id: "a" })).data.list).toEqual([{ id: "b" }]);
    await refused({ remove: "/obj", id: "a" }, /needs a list/);
  });
  it("inc refuses non-numbers", async () => {
    await refused({ inc: "/word" }, /inc needs a number/);
    await refused({ inc: "/list" }, /inc needs a number/);
    await refused({ inc: "/obj" }, /inc needs a number/);
    expect((await run({ inc: "/num", by: 2 })).data.num).toBe(3);
    expect((await run({ inc: "/numText" })).data.numText).toBe(6);
    expect((await run({ inc: "/empty" })).data.empty).toBe(1);
  });
  it("toggle refuses lists and objects", async () => {
    await refused({ toggle: "/list" }, /toggle needs/);
    await refused({ toggle: "/obj" }, /toggle needs/);
    expect((await run({ toggle: "/flag" })).data.flag).toBe(true);
  });
  it("patch and move with id need a list", async () => {
    await refused({ patch: "/obj", id: "a", with: { z: 1 } }, /patch with an id needs a list/);
    expect((await refused({ patch: "/list", with: { z: 1 } }, /patch needs an id/)).data.list).toHaveLength(2);
    await refused({ move: "/obj", id: "a", by: 1 }, /move needs a list/);
    expect((await run({ patch: "/obj", with: { z: 1 } })).data.obj).toEqual({ k: 1, z: 1 });
    expect((await run({ move: "/list", id: "a", by: 1 })).data.list).toEqual([{ id: "b" }, { id: "a" }]);
  });
});

describe("actions are all or nothing, saved once", () => {
  const watch = () => {
    const saves: O[] = [], toasts: string[] = [];
    return { saves, toasts, host: { save: (d: O) => void saves.push(d), toast: (m: string) => void toasts.push(m) } };
  };
  it("a failing third step leaves data, screen and saved data untouched", async () => {
    const w = watch(), rt = make([{ inc: "/num" }, { go: "two" }, { inc: "/word" }], w.host);
    await rt.onAction(ev("act"));
    expect([rt.data.num, rt.current, w.saves.length, w.saves[0].num]).toEqual([1, "home", 1, 1]); // the one save is from opening
    expect(w.toasts).toEqual(["inc needs a number at /word"]);
  });
  it("nested if / each share the action's snapshot", async () => {
    const rt = make([{ inc: "/num" }, { each: { "@path": "/list" }, do: [{ add: "/seen", item: 1 }, { if: { "@path": "/$event/index" }, then: [{ toggle: "/obj" }] }] }]);
    await rt.onAction(ev("act"));
    expect([rt.data.num, rt.data.seen]).toEqual([1, undefined]);
  });
  it("saves once per action", async () => {
    const w = watch(), rt = make([{ inc: "/num" }, { inc: "/num" }, { toggle: "/flag" }], w.host);
    await rt.onAction(ev("act"));
    expect(w.saves.length).toBe(2);
    expect(w.saves[1]).toMatchObject({ num: 3, flag: true });
  });
  it("after a device call it keeps what happened and says it stopped halfway", async () => {
    const w = watch(), rt = make([{ inc: "/num" }, { native: "steps", into: "/steps" }, { inc: "/word" }], { ...w.host, native: async () => 42 });
    await rt.onAction(ev("act"));
    expect([rt.data.num, rt.data.steps, w.saves.length, w.saves[1].steps]).toEqual([2, 42, 2, 42]);
    expect(w.toasts).toEqual(["Stopped halfway: inc needs a number at /word"]);
    const refused = make([{ inc: "/num" }, { native: "steps" }], { native: () => { throw new Error("not allowed"); } }); // refused before any wait
    await refused.onAction(ev("act"));
    expect(refused.data.num).toBe(1);
  });
  it("a field the person types in still saves", () => {
    const w = watch(), rt = make([], w.host);
    rt.processor.setData("home", "/word", "typed");
    expect([rt.data.word, w.saves.length, w.saves[1].word]).toEqual(["typed", 2, "typed"]);
  });
});

describe("step budget and ids", () => {
  it("nested each over 100 x 100 stops and leaves data unchanged", async () => {
    const rt = make({ each: { "@path": "/big" }, do: [{ each: { "@path": "/big" }, do: [{ set: "/num", to: 9 }] }] });
    rt.data = { ...rt.data, big: Array.from({ length: 100 }, (_, i) => ({ id: String(i) })) };
    await rt.onAction(ev("act"));
    expect(rt.failures.join()).toMatch(/This action is doing too much/);
    expect(rt.data.num).toBe(1);
  });
  it("a stretch of steps that runs too long stops with a message and leaves data unchanged", async () => {
    const rt = make({ each: { "@path": "/big" }, do: [{ set: "/num", to: 9 }] });
    rt.data = { ...rt.data, big: Array.from({ length: 50 }, (_, i) => ({ id: String(i) })) };
    let t = 0;
    const spy = vi.spyOn(performance, "now").mockImplementation(() => (t += 100)); // each look at the clock costs 100 ms
    try {
      await rt.onAction(ev("act"));
    } finally {
      spy.mockRestore();
    }
    expect(rt.failures.join()).toMatch(/taking too long/);
    expect(rt.data.num).toBe(1);
  });
  it("10,000 ids are unique, 16 hex characters", async () => {
    const { newId } = await import("@utopia/util/id");
    const ids = new Set(Array.from({ length: 10000 }, newId));
    expect(ids.size).toBe(10000);
    for (const i of ids) expect(i).toMatch(/^[0-9a-f]{16}$/);
  });
});
