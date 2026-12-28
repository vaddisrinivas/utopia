// Your Google account's key (google.ts): your sync code by default; opt-in, a synced passkey's PRF output unlocks that code
// on a new device. The code sealed under the passkey sits in Google; the key never does. No PRF: the code, as before.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bytesToHex } from "@noble/hashes/utils.js";

const m = vi.hoisted(() => ({ files: new Map<string, string>(), down: (): boolean => false }));
vi.mock("@utopia/runtime/session/drive", async (real) => ({
  ...(await real<object>()),
  appData: async () => ({ name: "Google Drive", list: async () => [...m.files.keys()], read: async (n: string) => { if (m.down()) throw new Error("Google can't be reached"); return m.files.get(n) ?? null; }, write: async (n: string, t: string) => void m.files.set(n, t) }),
}));
const g = globalThis as Record<string, unknown>, cred = { create: vi.fn(), get: vi.fn() };
Object.defineProperty(globalThis, "navigator", { value: { credentials: cred }, configurable: true });
g.location = { hostname: "apps.example.test" };
const { prfKey, passkeyPrf } = await import("@utopia/sync/webPasskey");
const { googleOpens, googleFile, lockWithPasskey, unlockWithPasskey } = await import("@utopia/sync/google");
const { syncOnce } = await import("./folderRound");
const { space2 } = await import("@utopia/runtime/session/sync");

const OUT = new Uint8Array(32).fill(7); // what the passkey's PRF gives for Utopia's salt: the same on every device it syncs to
const pk = (id: number, prf: object) => ({ rawId: new Uint8Array([id]).buffer, getClientExtensionResults: () => ({ prf }) });
const avail = (v: boolean) => (g.PublicKeyCredential = { isUserVerifyingPlatformAuthenticatorAvailable: async () => v });

describe("passkey PRF as the key to your sync code", () => {
  beforeEach(() => (m.files.clear(), vi.clearAllMocks(), avail(true), cred.create.mockResolvedValue(pk(9, { enabled: true })), cred.get.mockResolvedValue(pk(9, { results: { first: OUT.buffer } }))));

  it("the key is stable: the same PRF output gives the same key, as bytes or a view; another output another key", () => {
    const k = prfKey(OUT.buffer);
    expect(k).toHaveLength(32);
    expect(bytesToHex(prfKey(new Uint8Array([0, ...OUT]).subarray(1)))).toBe(bytesToHex(k));
    expect(bytesToHex(prfKey(new Uint8Array(32).fill(8)))).not.toBe(bytesToHex(k));
    expect(bytesToHex(k)).not.toBe(bytesToHex(OUT)); // never the raw PRF output itself
  });

  it("makes a discoverable passkey asking for PRF, then signs in with it for the output", async () => {
    const p = await passkeyPrf();
    expect(bytesToHex(p!.key)).toBe(bytesToHex(prfKey(OUT)));
    const o = cred.create.mock.calls[0][0].publicKey;
    expect(o.authenticatorSelection).toEqual({ residentKey: "required", userVerification: "required" });
    expect(o.extensions.prf.eval.first).toBeInstanceOf(Uint8Array);
    expect(cred.get.mock.calls[0][0].publicKey.allowCredentials[0].id).toEqual(new Uint8Array([9]));
  });

  it("locks the code in Google on one device and unlocks it on another: the key itself never goes to Google", async () => {
    expect(await lockWithPasskey("abcd-efgh")).toBe(true);
    const kept = m.files.get("utopia-keys.json")!;
    expect(Object.keys(JSON.parse(kept))).toEqual(["CQ=="]);
    expect(kept).not.toContain("abcd-efgh");
    expect(kept).not.toContain(bytesToHex(prfKey(OUT)));
    cred.create.mockClear();
    expect(await unlockWithPasskey()).toBe("abcd-efgh"); // a new device: its synced passkey answers
    expect(cred.create).not.toHaveBeenCalled();
  });

  it("a read that fails stops it: the other passkeys' codes stay in Google, and a started-over account takes no new one", async () => {
    await lockWithPasskey("abcd-efgh");
    const kept = m.files.get("utopia-keys.json");
    for (const failing of [1, 2]) { // the first read, then the one after the passkey was made
      let n = 0;
      m.down = () => ++n === failing;
      if (failing === 2) cred.create.mockResolvedValueOnce(pk(5, { enabled: true })), cred.get.mockResolvedValueOnce(pk(5, { results: { first: OUT.buffer } }));
      await expect(lockWithPasskey("abcd-efgh")).rejects.toThrow("can't be reached").finally(() => (m.down = () => false));
      expect(m.files.get("utopia-keys.json")).toBe(kept);
    }
  });

  it("falls back to the code: no PRF on the passkey, no platform authenticator, a cancel, or no passkey in Google", async () => {
    cred.create.mockResolvedValueOnce(pk(9, {}));
    expect(await lockWithPasskey("abcd-efgh")).toBe(false);
    expect(m.files.has("utopia-keys.json")).toBe(false);
    expect(await unlockWithPasskey()).toBeNull(); // nothing to unlock
    expect(await lockWithPasskey("abcd-efgh")).toBe(true);
    cred.get.mockRejectedValueOnce(Object.assign(new Error("x"), { name: "NotAllowedError" }));
    expect(await unlockWithPasskey()).toBeNull();
    avail(false);
    expect(await unlockWithPasskey()).toBeNull();
  });

  it("tells whether a code opens what's in Google: any code on a first device, only the right one after", async () => {
    expect(await googleOpens("abcd-efgh")).toBe(true);
    await syncOnce((await googleFile(false, "abcd-efgh"))!, "abcd-efgh", {}, { apps: { notes: {} } }, space2("abcd-efgh"));
    expect(await googleOpens("abcd-efgh")).toBe(true);
    expect(await googleOpens("other-code")).toBe(false);
  });
});
