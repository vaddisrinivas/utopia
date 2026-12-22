import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ os: { OS: "web" } }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireNativeView: () => () => null, ...(({ requireOptionalNativeModule: () => null })) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: m.os })) }));
vi.mock("expo-local-authentication", () => ({ hasHardwareAsync: async () => false, isEnrolledAsync: async () => false, authenticateAsync: async () => ({ success: false }) }));

const store = new Map<string, string>();
globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as Storage;
const cred = { create: vi.fn(), get: vi.fn() };
const g = globalThis as Record<string, unknown>;
const setAvail = (v: boolean | undefined) => (g.PublicKeyCredential = v === undefined ? undefined : { isUserVerifyingPlatformAuthenticatorAvailable: async () => v });
Object.defineProperty(globalThis, "navigator", { value: { credentials: cred }, configurable: true });
g.location = { hostname: "apps.example.test" };
const { webPasskey, renewPasskey, setPasskeyOn } = await import("@utopia/sync/webPasskey");
const { lockTo, pass, relock } = await import("@utopia/device/lock");
const made = (id: number[]) => ({ rawId: new Uint8Array(id).buffer });
const abort = (name: string) => Object.assign(new Error(name), { name });
const lastId = () => [...cred.get.mock.calls.at(-1)![0].publicKey.allowCredentials[0].id];

describe("web passkey", () => {
  beforeEach(() => (store.clear(), setPasskeyOn(true), relock(), vi.clearAllMocks(), setAvail(true), cred.create.mockResolvedValue(made([1, 2, 3])), cred.get.mockResolvedValue({})));

  it("first use makes a platform passkey with user verification and keeps only its id", async () => {
    expect(await webPasskey()).toBe("ok");
    const o = cred.create.mock.calls[0][0].publicKey;
    expect(o.authenticatorSelection).toEqual({ authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" });
    expect(o.rp.id).toBe("apps.example.test");
    expect(o.user.name).toBe("Utopia");
    expect([...store.keys()].sort()).toEqual(["utopia:passkey", "utopia:passkey:on"]); // the id and the switch, nothing else
    expect(cred.get).not.toHaveBeenCalled();
  });

  it("later uses ask for that id with user verification required", async () => {
    await webPasskey();
    expect(await webPasskey()).toBe("ok");
    expect(cred.get.mock.calls[0][0].publicKey.userVerification).toBe("required");
    expect(lastId()).toEqual([1, 2, 3]);
  });

  it("no platform authenticator: none, and nothing is asked", async () => {
    setAvail(false);
    expect(await webPasskey()).toBe("none");
    setAvail(undefined);
    expect(await webPasskey()).toBe("none");
    expect(cred.create).not.toHaveBeenCalled();
  });

  it("a cancelled prompt is failed, never a throw, and the exit code still works", async () => {
    cred.create.mockRejectedValue(abort("NotAllowedError"));
    expect(await webPasskey()).toBe("failed");
    lockTo("notes", "2468");
    expect(await pass()).toBe(false);
    expect(await pass("2468")).toBe(true);
  });

  it("a passkey removed from the device is made again after the code", async () => {
    await webPasskey();
    cred.get.mockRejectedValue(abort("InvalidStateError"));
    lockTo("notes", "2468");
    expect(await pass()).toBe(false);
    cred.create.mockResolvedValue(made([9, 9]));
    expect(await pass("2468")).toBe(true);
    await vi.waitFor(() => expect(cred.create).toHaveBeenCalledTimes(2));
    cred.get.mockResolvedValue({});
    await webPasskey();
    expect(lastId()).toEqual([9, 9]);
  });

  it("a cancelled check keeps the passkey the device still has", async () => {
    await webPasskey();
    cred.get.mockRejectedValue(abort("NotAllowedError"));
    lockTo("notes", "2468");
    expect(await pass()).toBe(false);
    cred.create.mockRejectedValue(abort("InvalidStateError")); // excludeCredentials matched: it's still there
    expect(await pass("2468")).toBe(true);
    await vi.waitFor(() => expect(cred.create).toHaveBeenCalledTimes(2));
    expect(cred.create.mock.calls[1][0].publicKey.excludeCredentials.map((c: { id: Uint8Array }) => [...c.id])).toEqual([[1, 2, 3]]);
    cred.get.mockResolvedValue({});
    expect(await webPasskey()).toBe("ok");
    expect(lastId()).toEqual([1, 2, 3]); // the kept id is still the one asked for
  });

  it("the exit check uses the passkey when there is one", async () => {
    lockTo("notes", "2468");
    expect(await pass()).toBe(true);
  });

  it("is off until turned on: no passkey is made or asked for, and the code works as before", async () => {
    setPasskeyOn(false);
    expect(await webPasskey()).toBe("none");
    lockTo("notes", "2468");
    expect(await pass()).toBe(false);
    expect(await pass("2468")).toBe(true);
    expect(cred.create).not.toHaveBeenCalled();
    expect(cred.get).not.toHaveBeenCalled();
  });

  it("turning it off forgets the passkey id", async () => {
    await webPasskey();
    expect(store.has("utopia:passkey")).toBe(true);
    setPasskeyOn(false);
    expect(store.has("utopia:passkey")).toBe(false);
  });

  it("renew does nothing when the last check was fine", async () => {
    await webPasskey();
    await renewPasskey();
    expect(cred.create).toHaveBeenCalledTimes(1);
  });
});
