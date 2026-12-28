// A share nothing arrives from offers "Share my copy anew" only where that can work: a workspace can't be shared while that is switched off.
import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => globalThis.localStorage.setItem(`utopia:${n}`, v) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
const { library } = await import("@utopia/device/device");
const { peopleState } = await import("@utopia/device/sharePeople");
const { newShare } = await import("@utopia/runtime/session/shared");

describe("a share that is stuck", () => {
  it.each([["ws-0123456789abcdef", 0], ["notes", 1]] as const)("%s, with workspace sharing switched off", (id, buttons) => {
    library.setShare(id, { ...newShare("http://127.0.0.1:1", id), role: "editor" });
    disk.set(`utopia:shareHeard:${id}`, JSON.stringify({ quiet: { days: 31 } }));
    const [stuck] = peopleState({ id }).shared[0].stuck as { text: string; anew: unknown[] }[];
    expect(stuck.anew).toHaveLength(buttons);
    expect(stuck.text.includes("anew")).toBe(!!buttons);
  });
});
