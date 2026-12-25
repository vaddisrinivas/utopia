// Start sharing with no relay answering: neither the app's settings page, a QR nor a short code may offer a link that opens nothing.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { shareLinkOf, shareCode } = await import("@utopia/device/shareScope");
await import("../src/shell/sys/people");
const { scope } = await import("../src/shell/capabilities");
const page = () => (scope(["people"], true).state({ id: "habits" }) as unknown as { people: { shared: { role: string; link: string; copy: unknown[]; wait: { text: string }[] }[] } }).people.shared[0];

let up = false, relay = "", server: { close(): void };
const real = globalThis.fetch;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-so-"));
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
  globalThis.fetch = ((...a: Parameters<typeof fetch>) => (up ? real(...a) : Promise.reject(new TypeError("offline")))) as typeof fetch;
});
afterAll(() => { globalThis.fetch = real; server.close(); });

it("a share that never reached its relay has no link anywhere, and gets one once it has", async () => {
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  await expect(library.share("habits", relay, "")).rejects.toThrow();
  expect(page()).toMatchObject({ role: "", link: "", copy: [] });
  expect(page().wait[0].text).toMatch(/no working link/);
  await expect(shareLinkOf("habits")).rejects.toThrow();
  await expect(shareCode("habits", relay)).rejects.toThrow();
  up = true;
  await library.syncShared("habits");
  expect(page().role).toMatch(/You own this share/);
  expect(page().link).toMatch(/^https:/);
  expect(page()).toMatchObject({ copy: [{}], wait: [] });
  expect(await shareLinkOf("habits")).toMatch(/^https:/);
});
