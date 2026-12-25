// What the watch sent while Utopia was closed is kept by the phone, run once at the next start, and only then forgotten; a resend is ignored.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { once } from "@utopia/device/watch";

const phone = vi.hoisted(() => ({ held: [] as string[], sent: [] as string[], store: new Map<string, string>() }));
vi.mock("expo", async () => ({
  ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined,
  requireOptionalNativeModule: () => ({ send: (j: string) => phone.sent.push(j), addListener: () => ({ remove: () => undefined }), held: () => [...phone.held], forget: (n: number) => void phone.held.splice(0, n) }),
}));
vi.mock("@utopia/util/store", async (orig) => ({ ...(await orig<object>()), ls: () => ({ getItem: (k: string) => phone.store.get(k) ?? null, setItem: (k: string, v: string) => void phone.store.set(k, v), removeItem: (k: string) => void phone.store.delete(k) }) }));
vi.mock("@utopia/net/secrets", () => ({ secret: () => "", setSecret: () => undefined }));
vi.mock("@utopia/device/device", () => ({ library: { all: () => [], data: () => undefined, onSave: () => () => undefined, syncConfig: () => undefined, dropNotes: () => undefined, note: () => undefined } }));

const ask = JSON.stringify({ v: 1, t: "ask", id: "41", do: "run", app: "water", action: "add" });
const { startWatchMail } = await import("../packages/device/watchPost");
const { askSeen } = await import("@utopia/device/watch");

beforeEach(() => void (phone.sent.length = 0, phone.store.clear()));

describe("watch letters kept while Utopia was closed", () => {
  it("runs a kept ask once, answers it, then forgets it", async () => {
    phone.held = [ask];
    const answer = vi.fn(async () => "Added");
    const stop = startWatchMail(once(answer));
    await vi.waitFor(() => expect(phone.held).toEqual([]));
    expect(answer).toHaveBeenCalledTimes(1);
    expect(phone.sent.map((s) => JSON.parse(s))).toContainEqual({ v: 1, t: "done", id: "41", text: "Added" });
    stop();
  });
  it("ignores an ask resent after a restart, by its id", async () => {
    const store = { get: (k: string) => phone.store.get(k) ?? null, set: (k: string, v: string) => void phone.store.set(k, v) };
    const answer = vi.fn(async () => "Added");
    const a = { id: "41", do: "run" as const, app: "water", action: "add" };
    await once(answer, askSeen(store))(a);
    expect(await once(answer, askSeen(store))(a)).toBe("");
    expect(answer).toHaveBeenCalledTimes(1);
  });
});
