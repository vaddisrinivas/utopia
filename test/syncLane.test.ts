// A sync round that never ends is given up on; finishing late, it writes nothing. A fake relay, no network.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
let disk = new Map<string, string>(), keychain = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => keychain.get(n) ?? "", setSecret: (n: string, v: string) => void keychain.set(n, v) }));
const relay = new Map<string, { rev: number; blob: string }>(), calls: string[] = [];
let hang: ((url: string) => boolean) | undefined, release = () => {};
vi.stubGlobal("fetch", async (url: string, init?: { method?: string; body?: string }) => {
  const id = url.split("/s/")[1]?.split("?")[0] ?? "", had = relay.get(id), method = init?.method ?? "GET";
  calls.push(method);
  if (method !== "PUT") {
    if (!hang?.(url)) return { ok: true, status: 200, json: async () => had ?? { rev: 0 } };
    return { ok: true, status: 200, json: () => new Promise((r) => { release = () => r({ rev: 0 }); }) }; // headers, then nothing
  }
  const { rev, blob } = JSON.parse(init!.body!);
  if ((had?.rev ?? 0) !== rev) return { ok: false, status: 409 };
  relay.set(id, { rev: rev + 1, blob });
  return { ok: true, status: 200, json: async () => ({ rev: rev + 1 }) }; // as scripts/relay.mts answers
});
const { library, laneLimit } = await import("@utopia/device/device");
const { space } = await import("@utopia/runtime/session/sync");
const { parsePackage } = await import("@utopia/runtime/package");
const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));

// saves ask for a background round 1.5 s later (syncSoon); on a busy machine it ran inside the window below, and its reads were counted against the dead round
vi.spyOn(library, "syncSoon").mockImplementation(() => undefined as never);

it.each([
  ["the first read", (url: string) => url.endsWith(space(library.vaultCode()).id)], // the v1 space, read first inside the round
  ["the delta read", (url: string) => url.includes("?since=")],
])("a round stalled at %s releases the lane, the next one syncs, and the late finish does nothing", async (_at, at) => {
  library.install(habits);
  library.save("habits", { habits: [{ id: "a", name: "Run" }] });
  library.setSync({ relay: "http://relay.test", code: library.vaultCode() });
  laneLimit.ms = 300;
  hang = at;
  release = () => { throw new Error("the stall was never reached"); };
  await expect(library.syncRelay()).rejects.toThrow(/took too long/);
  hang = undefined;
  library.save("habits", { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Read" }] });
  laneLimit.ms = 60_000;
  await expect(library.syncRelay()).resolves.toBe(true);
  const kept = () => JSON.stringify([disk.get("utopia:crdt"), disk.get("utopia:syncBase"), library.data("habits"), [...relay]]);
  const before = kept(), made = calls.length;
  release();
  await new Promise((r) => setTimeout(r, 1700)); // longer than syncSoon waits: nothing else may be reading either
  expect(calls.slice(made)).toEqual([]);
  expect(kept()).toBe(before);
}, 30_000);
