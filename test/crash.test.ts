// Crash reports: values scrubbed, one bug one group, nothing sent unless the brand names a place and the user asks (or turned on auto).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { brandErrors } from "@utopia/util/brandErrors";
import { auto, crashes, destination, forget, frame, groupId, record, report, scrub, send, setAuto, shape } from "@utopia/device/crash";
import { hookIdOf, newHook, openBox } from "@utopia/net/hookbox";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as Storage;
});

const boom = (msg: string, stack: string[]) => Object.assign(new TypeError(msg), { stack: [`TypeError: ${msg}`, ...stack].join("\n") });
const STACK = [
  "    at addItem (/Users/jane.doe/Projects/app/src/notes.ts:12:5)",
  "    at onPress (http://localhost:8081/index.bundle?platform=ios&token=abc123secret:4567:10)",
  "    at C:\\Users\\JaneDoe\\AppData\\app.js:9:3",
  "save@https://apps.example.com/_expo/static/js/web/entry-0123abcd.js?v=1#x:1:23456",
  "    at fn (address at index.android.bundle:1:998877)",
  "    at native",
];

describe("scrub", () => {
  it("drops emails, phone numbers, tokens, home folders and long numbers", () => {
    const secrets = ["jane.doe@example.com", "+1 (555) 123-4567", "sk-ant-api03-ABCDEFGH12345", "ghp_abcdefghijklmnop1234", "eyJhbGciOiJIUzI1NiJ9.payload", "Bearer abc.def", "/Users/janedoe", "C:\\Users\\JaneDoe", "/home/jdoe", "4111111111111111", "a1b2c3d4e5f6a7b8c9d0"];
    const out = scrub(`failed for ${secrets.join(" and ")} at 2026`);
    for (const s of secrets) expect(out).not.toContain(s);
    for (const bit of ["jane", "Jane", "jdoe", "555", "4111", "ABCDEFGH"]) expect(out).not.toContain(bit);
    expect(out).toContain("[email]");
    expect(out).toContain("~");
  });
  it("leaves plain code words alone", () => expect(scrub("Cannot read properties of undefined")).toBe("Cannot read properties of undefined"));
});

describe("shape", () => {
  it("keeps the kind, a message without values and file names with line numbers", () => {
    const s = shape(boom(`Cannot add "Grandma's recipe" for jane@example.com: list is full`, STACK));
    expect(s.name).toBe("TypeError");
    expect(s.msg).toBe("Cannot add for [email]");
    expect(s.stack).toEqual([
      "at addItem (notes.ts:12:5)",
      "at onPress (index.bundle:4567:10)",
      "at <anonymous> (app.js:9:3)",
      "at save (entry-#abcd.js:1:23456)", // a bundle hash is not kept: the report names the build,
      "at fn (index.android.bundle:1:998877)",
    ]);
    const all = JSON.stringify(s);
    for (const bit of ["Grandma", "recipe", "jane", "Jane", "Users", "localhost", "token", "abc123", "example.com", "AppData", "platform"]) expect(all).not.toContain(bit);
  });
  it("takes strings and odd throws", () => {
    expect(shape("plain failure").msg).toBe("plain failure");
    expect(shape({ x: 1 }).msg).toBe("Non-error thrown");
    expect(frame("garbage")).toBeNull();
  });
});

describe("grouping", () => {
  it("one bug is one group across builds; another message is another", () => {
    const a = shape(boom("x is undefined", STACK)), b = shape(boom("x is undefined", STACK.map((l) => l.replace(/:\d+:\d+/, ":99:1"))));
    expect(groupId(a)).toBe(groupId(b));
    expect(groupId(a)).not.toBe(groupId(shape(boom("y is undefined", STACK))));
    expect(groupId(a)).toMatch(/^[0-9a-f]{12}$/);
  });
  it("record counts repeats, keeps the newest first, caps at 30 and forgets", () => {
    record(boom("x is undefined", STACK), 1);
    record(boom("x is undefined", STACK), 2);
    expect(crashes()).toHaveLength(1);
    expect(crashes()[0]).toMatchObject({ count: 2, first: 1, last: 2 });
    for (let i = 0; i < 40; i++) record(new Error(`kind ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`));
    expect(crashes()).toHaveLength(30);
    forget(crashes()[0].id);
    expect(crashes()).toHaveLength(29);
    forget();
    expect(crashes()).toEqual([]);
  });
});

describe("sending", () => {
  const io = () => ({ open: vi.fn(async (_u: string) => true), post: vi.fn(async (_u: string | URL | Request, _i?: RequestInit) => ({ ok: true, status: 200 }) as Response) });
  it("goes nowhere unless the brand names a place, and an endpoint needs its key", () => {
    expect(destination({})).toBeNull();
    expect(destination({ crash: { to: "https://reports.example.com/in" } })).toBeNull();
    expect(destination({ crash: { to: "http://github.com/o/r/issues/new" } })).toBeNull();
    expect(destination({ crash: { to: "https://github.com/o/r/issues/new" } })?.kind).toBe("github");
    expect(destination({ crash: { to: "mailto:bugs@example.org" } })?.kind).toBe("mailto");
    expect(brandErrors({ crash: { to: "https://reports.example.com/in" } }).some((e) => e.startsWith("crash:"))).toBe(true);
    expect(brandErrors({ crash: { to: "mailto:bugs@example.org" } }).some((e) => e.startsWith("crash:"))).toBe(false);
  });
  it("refuses with no place, and recording never sends on its own while auto is off (the default)", async () => {
    const c = record(boom("x is undefined", STACK))!;
    await expect(send(c, null, io())).rejects.toThrow(/nowhere/);
    expect(auto()).toBe(false);
    setAuto(true);
    expect(auto()).toBe(true);
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null));
    record(new Error("with auto on")); // this brand.json names no place: still nothing goes
    expect(f).not.toHaveBeenCalled();
    f.mockRestore();
    setAuto(false);
    expect(auto()).toBe(false);
  });
  it("GitHub and mail open prefilled with exactly the report", async () => {
    const c = record(boom("x is undefined", STACK))!, a = io();
    await send(c, { kind: "github", to: "https://github.com/o/r/issues/new" }, a);
    const u = new URL(a.open.mock.calls[0][0]);
    expect(u.searchParams.get("body")).toBe(report(c));
    expect(u.searchParams.get("title")).toBe("Crash: TypeError: x is undefined");
    await send(c, { kind: "mailto", to: "mailto:bugs@example.org" }, a);
    expect(a.open.mock.calls[1][0]).toMatch(/^mailto:bugs@example\.org\?subject=/);
    expect(a.post).not.toHaveBeenCalled();
    expect(crashes()[0].sent).toBeGreaterThan(0);
  });
  it("an endpoint gets only a box sealed to the brand key", async () => {
    const h = newHook(), c = record(boom("x is undefined", STACK))!, a = io();
    await send(c, { kind: "endpoint", to: "https://reports.example.com/in", key: hookIdOf(h.priv) }, a);
    const [url, init] = a.post.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://reports.example.com/in");
    const body = JSON.parse(init.body as string);
    expect(Object.keys(body).sort()).toEqual(["box", "v"]);
    expect(init.body).not.toContain("TypeError");
    expect(openBox(h.priv, body.box)).toBe(report(c));
  });
});

it("the browser's two benign ResizeObserver messages are not crashes; anything else is (S12)", () => {
  for (const m of ["ResizeObserver loop limit exceeded", "ResizeObserver loop completed with undelivered notifications."]) expect([record(m), record(new Error(m))]).toEqual([null, null]);
  expect(crashes()).toEqual([]);
  expect(record("ResizeObserver loop blew the stack")).toBeTruthy();
  expect(record(new TypeError("ResizeObserver is not a constructor"))).toBeTruthy();
});

it("a fatal error reaches the phone as one until the first screen stands; after that it is only kept, so the screens and what is typed stay", async () => {
  vi.resetModules();
  const { Platform } = await import("react-native"), was = Platform.OS, got: unknown[] = [], g = globalThis as { ErrorUtils?: unknown };
  let handler = (_e: unknown, fatal?: boolean) => void got.push(fatal);
  Object.assign(Platform, { OS: "android" });
  g.ErrorUtils = { getGlobalHandler: () => handler, setGlobalHandler: (h: typeof handler) => (handler = h) };
  try {
    const m = await import("@utopia/device/crash");
    m.catchCrashes();
    handler(new Error("too early"), true);
    m.screenUp();
    handler(new Error("six seconds in"), true);
    expect(got).toEqual([true, false]);
    expect(m.crashes().map((c) => c.msg)).toEqual(["six seconds in", "too early"]);
  } finally { delete g.ErrorUtils; Object.assign(Platform, { OS: was }); }
});
