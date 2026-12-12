// The watch codec and its one adapter (src/utopia/watch.ts, src/shell/watch.ts; docs/decisions/0033-watch-companions.md).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decodeWatch, watchLayout, watchSession } from "../src/utopia/watch";

const mod = vi.hoisted(() => ({ sent: [] as string[], listener: null as null | ((m: { json: string }) => void), removed: 0 }));
vi.mock("expo", () => ({
  requireOptionalNativeModule: () => ({
    send: (j: string) => mod.sent.push(j),
    addListener: (_: string, f: (m: { json: string }) => void) => ((mod.listener = f), { remove: () => (mod.removed++, (mod.listener = null)) }),
  }),
}));
const { watchTo } = await import("../src/shell/watch");

const msg = (o: object) => JSON.stringify({ v: 1, t: "in", ms: 1000, src: "watch", ...o });

describe("decodeWatch", () => {
  it("reads each input kind", () => {
    expect(decodeWatch(msg({ k: "btn", id: "a", down: true }))).toEqual({ v: 1, t: "in", ms: 1000, src: "watch", k: "btn", id: "a", down: true });
    expect(decodeWatch(msg({ k: "axis", id: "crown", x: 0.25 }))).toMatchObject({ k: "axis", id: "crown", x: 0.25 });
    expect(decodeWatch(msg({ k: "tap", x: 0.5, y: -0.5 }))).toMatchObject({ k: "tap", x: 0.5, y: -0.5 });
    expect(decodeWatch(msg({ k: "tilt", x: 0.1, y: 0.2 }))).toMatchObject({ k: "tilt", x: 0.1, y: 0.2 });
    expect(decodeWatch(msg({ k: "hr", bpm: 71.6 }))).toMatchObject({ k: "hr", bpm: 72 });
  });
  it("sets src to watch whatever the sender said, and drops unknown fields", () => {
    const m = decodeWatch(msg({ k: "btn", id: "b", down: false, src: "phone", name: "Sam", extra: 1 }))!;
    expect(m.src).toBe("watch");
    expect(Object.keys(m).sort()).toEqual(["down", "id", "k", "ms", "src", "t", "v"]);
  });
  it("clamps numbers into range", () => {
    expect(decodeWatch(msg({ k: "axis", id: "crown", x: 9 }))).toMatchObject({ x: 1 });
    expect(decodeWatch(msg({ k: "tilt", x: -9, y: 9 }))).toMatchObject({ x: -1, y: 1 });
    expect(decodeWatch(msg({ k: "hr", bpm: 900 }))).toMatchObject({ bpm: 255 });
  });
  it.each([
    ["not json", "{"], ["not an object", "5"], ["null", "null"],
    ["wrong version", JSON.stringify({ v: 2, t: "in", ms: 1, k: "hr", bpm: 70 })],
    ["wrong type", JSON.stringify({ v: 1, t: "layout", ms: 1 })],
    ["no clock", JSON.stringify({ v: 1, t: "in", k: "hr", bpm: 70 })],
    ["unknown kind", msg({ k: "motion", x: 0, y: 0 })],
    ["unknown button", msg({ k: "btn", id: "z", down: true })],
    ["button without down", msg({ k: "btn", id: "a" })],
    ["a number that is a string", msg({ k: "tap", x: "0.5", y: 0 })],
    ["a heart rate no heart has", msg({ k: "hr", bpm: 3 })],
    ["a heart rate that is NaN", '{"v":1,"t":"in","ms":1,"k":"hr","bpm":null}'],
    ["over 4 KB", msg({ k: "btn", id: "a", down: true, pad: "x".repeat(4100) })],
  ])("drops %s", (_, raw) => expect(decodeWatch(raw)).toBeNull());
});

describe("what the phone tells the watch", () => {
  it("lists only known parts, in a fixed order", () => expect(JSON.parse(watchLayout(["hr", "x", "buttons"]))).toEqual({ v: 1, t: "layout", parts: ["buttons", "hr"] }));
  it("lets the watch measure heart rate only inside a session that asks for it", () => {
    expect(JSON.parse(watchSession(true, true))).toEqual({ v: 1, t: "session", on: true, hr: true });
    expect(JSON.parse(watchSession(true, false)).hr).toBe(false);
    expect(JSON.parse(watchSession(false, true)).hr).toBe(false);
  });
});

describe("watchTo (the live link's way in)", () => {
  beforeEach(() => (watchTo(), (mod.sent = []), (mod.listener = null), (mod.removed = 0)));
  it("forwards checked input to the sink and tells the watch the session and its layout", () => {
    const got: unknown[] = [];
    mod.sent = [];
    watchTo((m) => got.push(m), ["buttons", "hr"]);
    expect(mod.sent.map((s) => JSON.parse(s).t)).toEqual(["session", "layout"]);
    expect(JSON.parse(mod.sent[0]).hr).toBe(true);
    mod.listener!({ json: msg({ k: "btn", id: "x", down: true }) });
    mod.listener!({ json: "junk" });
    mod.listener!({ json: msg({ k: "hr", bpm: 88 }) });
    expect(got).toMatchObject([{ k: "btn", id: "x" }, { k: "hr", bpm: 88 }]);
  });
  it("stops listening, and stops heart rate, when the session ends", () => {
    watchTo(() => undefined, ["hr"]);
    mod.sent = [];
    watchTo();
    expect(mod.removed).toBe(1);
    expect(mod.listener).toBeNull();
    expect(JSON.parse(mod.sent[0])).toEqual({ v: 1, t: "session", on: false, hr: false });
  });
  it("with no live session nothing is listening, so a reading has nowhere to go", () => expect(mod.listener).toBeNull());
});
