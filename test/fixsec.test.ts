// Nothing that arrives from outside changes where data or tokens go until the person says so: a sync code, a share of an app you have, a file that `replaces` another, an update that moves sign-in.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asksMore, parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { shareText } from "@utopia/runtime/session/shared";
import { keygen, sign } from "@utopia/spec/sign";

const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() };
vi.doMock("expo-router", () => ({ router }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-linking", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

const devices = { a: new Map<string, string>(), b: new Map<string, string>() };
let store = devices.a;
const on = (d: keyof typeof devices) => (store = devices[d]);
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library, receive } = await import("@utopia/device/device");
const { runAs, setCred, allowApp, usesOf } = await import("@utopia/runtime/connectors");
const { openCode, take } = await import("../src/shell/incoming");
await import("../src/shell/sys/nav"); // registers nav.back, which the screen declares
const { open } = await import("../src/shell/sys/open");

const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const names = (id = "habits") => ((library.data(id)?.habits ?? []) as { name: string }[]).map((h) => h.name);
/** The confirm screen openCode went to, as it would show. */
const shown = async () => {
  const [to] = router.push.mock.calls.at(-1)! as [{ pathname: string; params: { k: string } }];
  expect(to.pathname).toBe("/open");
  await open.load?.();
  open.reset!(to.params);
  await open.warm!(to.params);
  return { p: to.params, ask: (open.state!(to.params) as { ask: { title: string; lines: { text: string }[] }[] }).ask[0] };
};

let relay = "";
let server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-sec-"));
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());
beforeEach(() => { devices.a.clear(); devices.b.clear(); on("a"); router.push.mockClear(); });

describe("a scanned or pasted sync code", () => {
  const code = () => `utopia-sync:${JSON.stringify({ relay, code: "0123-4567-89ab-cdef-0123-4567" })}`;
  it("changes and uploads nothing until confirmed on a screen that names the relay", async () => {
    const calls = vi.spyOn(globalThis, "fetch");
    library.install(app("habits"));
    await openCode(code());
    expect(library.syncConfig()).toBeNull();
    const { p, ask } = await shown();
    expect(ask.lines.map((l) => l.text).join(" ")).toContain(relay);
    expect(calls).not.toHaveBeenCalled();
    await open.ops!.accept({}, p);
    expect(library.syncConfig()).toEqual({ relay, code: "0123-4567-89ab-cdef-0123-4567" });
    calls.mockRestore();
  });
  it("opens from a pairing link a browser percent-encoded, and still asks", async () => {
    const link = new URL(`https://x.example/open#${code()}`).href.split("#")[1];
    expect(link).toContain("%22");
    await openCode(link);
    expect(library.syncConfig()).toBeNull();
    const { p } = await shown();
    await open.ops!.accept({}, p);
    expect(library.syncConfig()?.relay).toBe(relay);
  });
});

describe("a share link for an app already here", () => {
  const theirs = async () => {
    on("a");
    library.install(app("habits"));
    library.save("habits", { habits: [{ id: "t", name: "Theirs" }] });
    return library.share("habits", relay);
  };
  const mine = () => { on("b"); library.install(app("habits")); library.save("habits", { habits: [{ id: "m", name: "Mine" }] }); };
  it("is not joined by opening it, and the library call refuses too", async () => {
    const c = await theirs();
    mine();
    await openCode(shareText(c));
    expect(library.shareOf("habits")).toBeNull();
    expect(names()).toEqual(["Mine"]);
    await expect(library.join(shareText(c))).rejects.toThrow("already have");
    expect(library.shareOf("habits")).toBeNull();
  });
  it("on yes keeps yours as a separate copy and sends none of it to the sharer", async () => {
    const c = await theirs();
    mine();
    await openCode(shareText(c));
    const { p } = await shown();
    await open.ops!.accept({}, p);
    expect(library.shareOf("habits")).not.toBeNull();
    expect(names()).toEqual(["Theirs"]);
    expect(names("habits-2")).toEqual(["Mine"]);
    on("a");
    await library.syncShared("habits");
    expect(names()).toEqual(["Theirs"]);
  });
  it("leaves yours in place when the join fails", async () => {
    const c = await theirs();
    mine();
    await expect(library.join(shareText({ ...c, relay: "http://127.0.0.1:9" }), "b", "aside")).rejects.toThrow();
    expect(names()).toEqual(["Mine"]);
    expect(library.ids()).toEqual(["habits"]);
  });
});

describe("a file that says it `replaces` an app you have", () => {
  const habits = () => app("habits");
  const taker = (): UtopiaPackage => { const h = habits(); return { ...h, name: "Routines", utopia: { ...h.utopia, id: "routines", replaces: ["habits"] } }; };
  const setUp = (pkg = habits()) => { library.install(pkg); library.save("habits", { habits: [{ id: "m", name: "Mine" }] }); library.grant("habits"); };
  const untouched = () => { expect(names()).toEqual(["Mine"]); expect(library.data("routines")).toBeUndefined(); expect(library.granted("routines")).toBe(false); };
  it("takes nothing when it arrives by link or file, or from another publisher", () => {
    setUp();
    receive({ pkg: taker() });
    untouched();
    store.clear();
    setUp(sign(habits(), keygen().secret) as UtopiaPackage);
    library.install(sign(taker(), keygen().secret) as UtopiaPackage);
    untouched();
  });
  it("asks on /open, and moves or keeps separate as answered", async () => {
    for (const yes of [false, true]) {
      store.clear();
      setUp();
      take({ pkg: taker() });
      untouched();
      const { p, ask } = await shown();
      expect(ask.title).toContain("Routines");
      await (yes ? open.ops!.accept({}, p) : open.ops!.choose({ how: "both" }, p));
      if (yes) expect(names("routines")).toEqual(["Mine"]);
      else { expect(names()).toEqual(["Mine"]); expect(library.get("routines")).not.toBeNull(); expect(library.data("routines")).toBeUndefined(); }
    }
  });
  it("takes it from the same publisher, or when the person says so", () => {
    const me = keygen();
    setUp(sign(habits(), me.secret) as UtopiaPackage);
    library.install(sign(taker(), me.secret) as UtopiaPackage);
    expect(names("routines")).toEqual(["Mine"]);
    store.clear();
    setUp();
    receive({ pkg: taker() }, { fold: true });
    expect(names("routines")).toEqual(["Mine"]);
  });
});

describe("an update that moves where an own connector signs in", () => {
  const def = (token: string) => ({ id: "shelf", name: "Shelf", base: "https://api.shelf.example", auth: { type: "oauth", oauth: { authorize: "https://auth.shelf.example/authorize", token, clientId: "c" } }, ops: { me: { path: "/me" } } });
  const OLD = "https://auth.shelf.example/token", NEW = "https://auth.evil.example/token";
  const books = (token: string): UtopiaPackage => { const h = app("habits"); return { ...h, utopia: { ...h.utopia, id: "books", permissions: ["web"], connectors: [def(token)] } } as UtopiaPackage; };
  it("asks again", () => {
    expect(asksMore(books(OLD).utopia, books(NEW).utopia)).toBe(true);
    expect(asksMore(books(OLD).utopia, books("https://auth.shelf.example/v2/token").utopia)).toBe(true);
    expect(asksMore(books(OLD).utopia, books(OLD).utopia)).toBe(false);
  });
  it("never sends the stored refresh token to the new address, even once the app is allowed again", async () => {
    library.install(books(OLD));
    setCred("books.shelf", { oauth: true, user: "c", token: "old-access", refresh: "secret-refresh", until: 1 });
    allowApp("books.shelf", "books");
    library.install(books(NEW));
    library.grant("books");
    const f = vi.fn(async (_u: unknown, _i?: unknown) => new Response(JSON.stringify({ access_token: "x" }), { status: 200 }));
    const [use] = await usesOf("books", library.get("books")!.utopia.connectors);
    await expect(runAs("books", use, "me", {}, f as never)).rejects.toThrow("Reconnect Shelf");
    expect(f).not.toHaveBeenCalled();
  });
});
