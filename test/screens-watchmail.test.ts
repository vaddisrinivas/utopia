// The relay forgets a mailbox room after a while and numbers a new one from 1 again: the phone must still hear the watch.
import { expect, it, vi } from "vitest";

const relay = vi.hoisted(() => ({ n: 0, q: [] as { n: number; blob: string }[] }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireOptionalNativeModule: () => ({ send: () => undefined, addListener: () => ({ remove: () => undefined }) }) }));
vi.mock("@utopia/util/store", async (orig) => ({ ...(await orig<object>()), ls: () => ({ getItem: () => null, setItem: () => undefined, removeItem: () => undefined }) }));
vi.mock("@utopia/net/secrets", () => ({ secret: () => JSON.stringify({ id: "w", relay: "https://relay.test" }), setSecret: () => undefined }));
vi.mock("@utopia/device/device", () => ({ library: { all: () => [], data: () => undefined, onSave: () => () => undefined, syncConfig: () => undefined, dropNotes: () => undefined, note: () => undefined } }));
vi.mock("@utopia/device/watchmail", () => ({ code: () => "c", decodePair: () => null, openFromWatch: (_: unknown, blob: string) => blob, pair: () => null, pairing: () => "", toWatch: (_: unknown, t: string) => t }));
vi.mock("@utopia/sync/live", async (orig) => ({ ...(await orig<object>()), httpMail: () => ({
  make: async () => undefined, post: async () => undefined,
  poll: async (_: string, after: number) => { await new Promise((r) => setTimeout(r, 10)); relay.q = relay.q.filter((l) => l.n > after); return [...relay.q]; }, // scripts/relay.mts
}) }));
const { startWatchMail } = await import("../packages/device/watchPost");

const ask = (id: string) => void relay.q.push({ n: ++relay.n, blob: JSON.stringify({ v: 1, t: "ask", id, do: "run", app: "water", action: "add" }) });

it("hears the watch after the room was made anew", async () => {
  const heard: string[] = [], stop = startWatchMail(async (a) => (heard.push(a.id), "ok"));
  ["1", "2", "3"].forEach(ask);
  await vi.waitFor(() => expect(heard).toEqual(["1", "2", "3"]));
  await new Promise((r) => setTimeout(r, 60));
  Object.assign(relay, { n: 0, q: [] });
  ask("4");
  await vi.waitFor(() => expect(heard).toEqual(["1", "2", "3", "4"]));
  stop();
});
