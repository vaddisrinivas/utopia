// A relay may close a connection at any moment, also one a device is just sending on. The round fails and says so; nothing typed is lost or doubled, and the next round brings it over.
import { mkdtempSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-notifications", "expo-sharing", "expo-speech", "expo-web-browser", "expo-local-authentication"]) vi.doMock(m, () => ({}));
const disks = new Map<string, Map<string, string>>();
let store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
vi.doMock("@utopia/sync/applock", async (orig) => ({ ...(await orig<object>()), canCheck: async () => true, check: async () => true }));
vi.doMock("@utopia/net/secrets", async (orig) => ({ ...(await orig<object>()), secret: (n: string) => store.get(`secret:${n}`) ?? "", setSecret: (n: string, v: string) => void (v ? store.set(`secret:${n}`, v) : store.delete(`secret:${n}`)) }));
vi.doMock("@utopia/sync/nearbyHere", () => ({ startNearby: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn(), isRunningInExpoGo: () => false }));
const { library } = await import("@utopia/device/device");
const { httpIo, openFor, setRoot, space2 } = await import("@utopia/runtime/session/sync");
const { answerMatch, approveDevice, asks, turnOn } = await import("@utopia/sync/devicesync");
const { setHardware } = await import("@utopia/runtime/descriptor");
const { parsePackage } = await import("@utopia/runtime/package");
library.syncSoon = (() => undefined) as never;

let cut: "" | "before" | "after" = "", cuts = 0, relay = "", server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-held-")); process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../scripts/relay.mts" as string);
  const app = r.listeners("request")[0] as (q: IncomingMessage, s: ServerResponse) => void;
  r.removeAllListeners("request");
  r.on("request", (q: IncomingMessage, s: ServerResponse) => {
    if (cut === "" || q.method === "GET") return app(q, s);
    cuts++;
    if (cut === "before") return void q.socket.destroy(); // as when the relay had just closed the idle connection the request went out on
    s.writeHead = () => (q.socket.destroy(), s); // the relay took it, and its answer is lost
    app(q, s);
  });
  r.keepAliveTimeout = 0; // on a loaded Mac an idle connection closes just as the next request goes out on it, and tests make each request only once (test/setup/app.ts)
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => server.close());

const on = (d: string) => { setHardware({ name: d }); store = disks.get(d) ?? disks.set(d, new Map()).get(d)!; }, cfg = () => library.syncConfig()!;
type Row = { id: string; name: string };
const sync = async (d: string) => { on(d); await library.syncRelay(); };
const rows = (d: string) => { on(d); return ((library.data("habits")?.habits ?? []) as Row[]).map((r) => `${r.id}=${r.name}`).sort(); };
const change = async (d: string, f: (r: Row[]) => Row[]) => { on(d); library.save("habits", { ...library.data("habits"), habits: f((library.data("habits")?.habits ?? []) as Row[]) }); await new Promise((r) => setTimeout(r, 4)); };

it.each([["before", false], ["after", false], ["before", true], ["after", true]] as const)("the connection is cut %s the relay took the change (device keys %s): the next round brings it over, once", async (when, keys) => {
  const code = `relay-cut-${when}-${keys}-aaaa`, a = `Mac ${when} ${keys}`, b = `Phone ${when} ${keys}`;
  on(a);
  library.setSync({ relay, code });
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: ["one", "two", "three"].map((id) => ({ id, name: id })) });
  if (keys) await turnOn(cfg(), a, () => library.syncRelay()); else await sync(a);
  on(b); library.setSync({ relay, code });
  if (keys) {
    await library.syncRelay().catch(() => undefined);
    on(a); await approveDevice(cfg(), (await asks(cfg()))[0]!.id);
    on(b); await library.syncRelay().catch(() => undefined); await answerMatch(cfg(), "yes", () => library.syncRelay());
  }
  for (const d of [b, a, b]) await sync(d);
  expect(rows(b)).toEqual(["one=one", "three=three", "two=two"]);

  await change(a, (r) => [...r.filter((x) => x.id !== "two").map((x) => (x.id === "one" ? { ...x, name: "changed" } : x)), { id: "four", name: "four" }]);
  const want = ["four=four", "one=changed", "three=three"];
  cut = when; cuts = 0;
  await expect(sync(a)).rejects.toThrow();
  cut = "";
  expect(cuts).toBeGreaterThan(0);
  expect(rows(a), "nothing typed is gone").toEqual(want);
  await change(a, (r) => [...r, { id: "five", name: "five" }]);
  for (const d of [a, b, a]) await sync(d);
  for (const d of [a, b]) { expect(rows(d), d).toEqual(["five=five", ...want]); expect(library.conflicts(), d).toEqual([]); }
});

it("the connection is cut while device keys go on: the copy the code alone opens goes after a later good round, and not while a device without the key has something only there", async () => {
  const code = "relay-cut-old-copy-aaaa", old = space2(code), [a, b] = ["Mac old", "Phone old"];
  const readable = async () => { const { snap } = await httpIo(relay, old.id).pull!(0); try { return !!openFor(old, snap!.blob, snap!.rev); } catch { return false; } };
  on(a);
  library.setSync({ relay, code });
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: [{ id: "one", name: "one" }] });
  await sync(a);
  on(b); library.setSync({ relay, code }); await sync(b); await sync(a);
  on(a);
  await expect(turnOn(cfg(), a, async () => { await library.syncRelay(); cut = "after"; })).rejects.toThrow();
  cut = "";
  expect(await readable()).toBe(true);

  setRoot(code); // the other device has its own memory: it hasn't heard of the keys yet
  await change(b, (r) => [...r, { id: "two", name: "two" }]); await sync(b);
  await sync(a);
  expect([await readable(), store.has("utopia:oldCopy")]).toEqual([true, true]);

  on(b); store.delete("utopia:deviceKeysAt"); await library.syncRelay().catch(() => undefined);
  on(a); await approveDevice(cfg(), (await asks(cfg()))[0]!.id);
  on(b); await library.syncRelay().catch(() => undefined); await answerMatch(cfg(), "yes", () => library.syncRelay());
  let at = Date.now() + 40 * 864e5; // in a new month each device says anew what time it has; the clock runs on, as two stamps of one moment would be the same
  const clock = vi.spyOn(Date, "now").mockImplementation(() => ++at);
  try { await sync(a); } finally { clock.mockRestore(); }
  expect([await readable(), store.has("utopia:oldCopy")]).toEqual([false, false]);
  for (const d of [a, b]) expect(rows(d), d).toEqual(["one=one", "two=two"]);
});
