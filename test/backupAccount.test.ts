// Google Drive as a backup target (BKUP2): the sign-in Sync uses, a pasted client id, no baked id, and any account listed as a target.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
const secrets = new Map<string, string>();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void secrets.set(n, v) }));

const ls = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k), clear: () => ls.clear() } });
const drive = { id: "", signedIn: false, store: null as Store | null, asked: [] as boolean[] };
vi.doMock("@utopia/runtime/session/drive", async () => ({
  ...(await vi.importActual<object>("@utopia/runtime/session/drive")),
  googleClientId: () => drive.id,
  googleOn: () => drive.signedIn,
  signInGoogle: async (id: string) => void ((drive.id = id), (drive.signedIn = true)),
  appData: async (ask = false) => (drive.asked.push(ask), drive.signedIn ? drive.store : null),
}));
const mem = (): Store => {
  const f = new Map<string, string>();
  return { name: "Mock", list: async () => [...f.keys()], read: async (n) => f.get(n) ?? null, write: async (n, t) => void f.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void f.delete(n), url: async () => "" };
};
const { accountName, accountOn, clientOf, connectAccount, forgetAccount, isAccount, openTarget, plan, setPlan, TARGETS, targetName } = await import("@utopia/device/backups");

beforeEach(() => {
  ls.clear();
  Object.assign(drive, { id: "", signedIn: false, store: mem(), asked: [] });
});

describe("Google Drive as a backup target", () => {
  it("is a listed target next to the other accounts, and file and folder are not accounts", () => {
    expect(TARGETS).toEqual(["file", "folder", "onedrive", "dropbox", "google"]);
    expect(TARGETS.filter(isAccount)).toEqual(["onedrive", "dropbox", "google"]);
    expect(accountName("google")).toBe("Google Drive");
    expect(targetName("google")).toBe("Google Drive");
  });
  it("no client id is built in: with none pasted and none known, connecting says to enter one", async () => {
    expect(clientOf("google")).toBe("");
    await expect(connectAccount("google", "  ")).rejects.toThrow(/client id/);
    expect(accountOn("google")).toBe(false);
  });
  it("a pasted client id signs in, and is the one used", async () => {
    expect(await connectAccount("google", " my-client ")).toBe("Google Drive");
    expect(drive.id).toBe("my-client");
    expect(accountOn("google")).toBe(true);
  });
  it("opens the account's app folder only when signed in, and asks (a tap) only when told to", async () => {
    expect(await openTarget("google")).toBeNull();
    drive.signedIn = true;
    expect(await openTarget("google", true)).not.toBeNull();
    expect(drive.asked).toEqual([false, true]);
  });
  it("forgetting Google moves the plan back to this device and leaves the Google sign-in for Sync", () => {
    setPlan({ to: "google" });
    drive.signedIn = true;
    forgetAccount("google");
    expect(plan().to).toBe("file");
    expect(drive.signedIn).toBe(true);
  });
});
