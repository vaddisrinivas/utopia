// Lost every device: a brand-new one gets apps, data, connectors and secrets back from what survives — your Google account
// (with the sync code or a synced passkey), the relay (with the code), a folder, or a backup file. docs/guide/storage.md
// "Lost all your devices". Device A sets up and syncs or backs up; every bit of its local state is wiped; device B restores.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import type { Store } from "@utopia/sync/folder";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));

/** What outlives every device: files in your Google account, a relay, a synced folder, and a passkey Apple or Google keeps. */
const cloud = vi.hoisted(() => {
  const mem = () => {
    const files = new Map<string, string>();
    return { files, store: { name: "mem", list: async () => [...files.keys()], read: async (n: string) => files.get(n) ?? null, write: async (n: string, t: string) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n: string) => void files.delete(n), url: async () => "" } };
  };
  return { google: mem(), folder: mem(), relay: new Map<string, { rev: number; blob: string }>() };
});
vi.doMock("@utopia/runtime/session/drive", async () => {
  const real = await vi.importActual<typeof import("@utopia/runtime/session/drive")>("@utopia/runtime/session/drive");
  return { ...real, appData: async () => cloud.google.store, storeIo: (s: Store, n?: string) => real.storeIo(s, n, 0) };
});
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => cloud.folder.store, forgetFolder: async () => undefined }));
vi.stubGlobal("fetch", async (url: string, init?: { method?: string; body?: string }) => { // the HTTP relay (scripts/relay.mts): rev bumps, 409 when it moved on
  const id = url.split("/s/")[1], had = cloud.relay.get(id);
  if (init?.method !== "PUT") return { ok: true, status: 200, json: async () => had ?? { rev: 0 } };
  const { rev, blob } = JSON.parse(init.body!);
  if ((had?.rev ?? 0) !== rev) return { ok: false, status: 409 };
  cloud.relay.set(id, { rev: rev + 1, blob });
  return { ok: true, status: 200, json: async () => ({ rev: rev + 1 }) };
});
const PRF = new Uint8Array(32).fill(7), cred = { create: vi.fn(async () => ({ rawId: new Uint8Array([9]).buffer, getClientExtensionResults: () => ({ prf: { enabled: true } }) })), get: vi.fn(async () => ({ rawId: new Uint8Array([9]).buffer, getClientExtensionResults: () => ({ prf: { results: { first: PRF.buffer } } }) })) };
Object.defineProperty(globalThis, "navigator", { value: { credentials: cred }, configurable: true });
Object.assign(globalThis, { location: { hostname: "apps.example.test" }, PublicKeyCredential: { isUserVerifyingPlatformAuthenticatorAvailable: async () => true } });

/** One device = its localStorage and its Keychain. `wipe` is a lost device: nothing of it is left. */
let disk = new Map<string, string>(), keychain = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => keychain.get(n) ?? "", setSecret: (n: string, v: string) => void keychain.set(n, v) }));
const newDevice = () => ((disk = new Map()), (keychain = new Map()));

const { library } = await import("@utopia/device/device");
const { backupText, makeBackup: makeBackupObj, parseBackup, restoreBackup } = await import("@utopia/device/backup");
const { backupTo, listBackups, readBackup } = await import("@utopia/device/backups");
const { googleOpens, lockWithPasskey, unlockWithPasskey } = await import("@utopia/sync/google");
const { secret, setSecret } = await import("@utopia/net/secrets");

const app = (f: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const MCP = '[{"id":"mcp-mine","name":"Mine","transport":"mcp","base":"https://mcp.example.test/mcp","auth":{"type":"bearer"},"ops":{}}]';
const habits = { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Read" }] };

/** Device A: two apps with data, an AI key and server, an MCP server with its token, a connected account, a WebDAV login. */
function setUpA() {
  newDevice();
  library.install(app("habits"));
  library.install(app("bird-sightings"));
  library.save("habits", habits);
  library.setKey("sk-test-ai-key");
  library.setAiUrl("https://ai.example.test/v1");
  library.setModel("some-model");
  localStorage.setItem("utopia:mcpServers", MCP);
  setSecret("conn", JSON.stringify({ "mcp-mine": { token: "mcp-token" }, notion: { token: "notion-token" } }));
  setSecret("dav", JSON.stringify({ url: "https://dav.example.test/", user: "u", pass: "dav-pass" }));
  return library.vaultCode();
}
const apps = () => library.ids().slice().sort();
/** What A had that travels, on B: apps and data. Keys, logins and tokens stay on A (ADR secrets, proposed): B holds none, and adds them again. */
function expectAll() {
  expect(apps()).toEqual(["bird-sightings", "habits"]);
  expect(library.data("habits")).toEqual(habits);
  expect(library.key()).toBe("");
  expect(secret("conn")).toBe("");
  expect(secret("dav")).toBe("");
}
/** B joins with a code the way Settings does it (setSync), then pulls. */
const join = async (relay: string, code: string) => (library.setSync({ relay, code }), relay ? library.syncRelay(true) : library.syncFolder(true));

beforeEach(() => {
  vi.spyOn(library, "syncSoon").mockImplementation(() => 0 as never); // the 1.5 s debounced sync is device A's: slow runs let it fire mid-test, and its round on the wiped disk (a deletion of A's apps to the cloud) beats B's join. Every sync here is called by the test
  cloud.google.files.clear();
  cloud.folder.files.clear();
  cloud.relay.clear();
});

describe("lost all your devices", () => {
  it("your Google account + the sync code you wrote down: apps and data; keys and logins stay behind", async () => {
    const code = setUpA();
    library.setSync({ relay: "google", code });
    await library.syncRelay(true);
    expect(JSON.stringify([...cloud.google.files.values()])).not.toMatch(/sk-test-ai-key|mcp-token|dav-pass|Run|mcp\.example/); // Google holds ciphertext only
    newDevice(); // A is gone
    expect(await googleOpens(library.vaultCode())).toBe(false); // B's own fresh code can't open it: Settings asks for yours
    expect(await googleOpens(code)).toBe(true);
    await join("google", code);
    expectAll();
  });

  it("your Google account + a passkey Apple or Google synced (web): no code typed", async () => {
    const code = setUpA();
    library.setSync({ relay: "google", code });
    await library.syncRelay(true);
    expect(await lockWithPasskey(code)).toBe(true);
    newDevice();
    const back = await unlockWithPasskey();
    expect(back).toBe(code);
    await join("google", back!);
    expectAll();
  });

  it("the relay (Nostr or your own) + the sync code: apps and data; keys and logins stay behind", async () => {
    const code = setUpA();
    library.setSync({ relay: "https://relay.example.test", code });
    await library.syncRelay();
    newDevice();
    await join("https://relay.example.test", code);
    expectAll();
  });

  it("a synced folder (iCloud, Dropbox, WebDAV…) + the sync code: apps and data from the files, no secrets in them", async () => {
    const code = setUpA();
    await library.syncFolder(true);
    expect(JSON.stringify([...cloud.folder.files.values()])).not.toMatch(/sk-test-ai-key|mcp-token|dav-pass/);
    newDevice();
    await expect(library.syncFolder(true)).rejects.toThrow(/another sync code/); // the folder is sealed: B needs the code first
    expect(apps()).toEqual([]);
    await join("", code);
    expectAll();
  });

  it("a backup in a folder or account + the sync code: apps and data; keys and logins stay behind", async () => {
    const code = setUpA();
    await backupTo(cloud.folder.store, backupText());
    const text = cloud.folder.files.get((await listBackups(cloud.folder.store))[0])!;
    for (const s of ["sk-test-ai-key", "mcp-token", "dav-pass", "notion-token", code]) expect(text).not.toContain(s);
    newDevice();
    library.setSync({ relay: "", code }); // Settings → Storage: type the code (sync can stay off)
    restoreBackup(await readBackup(cloud.folder.store, (await listBackups(cloud.folder.store))[0]), "replace");
    expectAll();
  });

  it("a backup encrypted with the sync code: opens only with that code, then everything", async () => {
    const code = setUpA(), text = backupText(true);
    newDevice();
    expect(() => parseBackup(text)).toThrow(/another sync code/);
    library.setSync({ relay: "", code });
    restoreBackup(parseBackup(text), "replace");
    expectAll();
  });

  it("a plain backup file and no code: apps and data come back; keys and logins are not in the file", async () => {
    setUpA();
    const text = backupText();
    newDevice();
    restoreBackup(parseBackup(text), "merge");
    expect(apps()).toEqual(["bird-sightings", "habits"]);
    expect(library.data("habits")).toEqual(habits);
    expect(library.key()).toBe("");
    expect(secret("conn")).toBe("");
  });

  it("a backup from before secrets rode along still restores", () => {
    setUpA();
    const old = JSON.parse(backupText());
    delete old.vault;
    newDevice();
    restoreBackup(parseBackup(JSON.stringify(old)), "replace");
    expect(apps()).toEqual(["bird-sightings", "habits"]);
  });
});

describe("secrets stay on the device (ADR secrets, proposed)", () => {
  const S = ["SENTINEL-AI-KEY", "SENTINEL-CONN-TOKEN", "SENTINEL-DAV-PASS", "SENTINEL-DRIME", "SENTINEL-HOOK", "SENTINEL-SHARE", "SENTINEL-GOOGLE-CLIENT"];
  function withSecrets() {
    const code = setUpA();
    library.setKey(S[0]);
    setSecret("conn", JSON.stringify({ notion: { token: S[1] } }));
    setSecret("dav", JSON.stringify({ url: "https://dav.example.test/", user: "u", pass: S[2] }));
    setSecret("drime", S[3]);
    setSecret("hook", S[4]);
    setSecret("share", S[5]);
    setSecret("google", JSON.stringify({ client_id: S[6], type: "web" }));
    return code;
  }
  const none = (text: string) => { for (const x of S) expect(text).not.toContain(x); expect(text).not.toContain('"vault"'); };

  it("the snapshot, a backup (plain and sealed) and every cloud copy hold no secret and no vault key", async () => {
    const code = withSecrets();
    none(JSON.stringify(library.snapshot()));
    none(backupText());
    none(JSON.stringify(makeBackupObj()));
    library.setSync({ relay: "https://relay.example.test", code });
    await library.syncRelay();
    await library.syncFolder(true);
    library.setSync({ relay: "google", code });
    await library.syncRelay(true);
    none(JSON.stringify([...cloud.relay.values(), ...cloud.folder.files.values(), ...cloud.google.files.values()]));
  });

  it("a snapshot from an older device that carries a vault is ignored; local secrets stay untouched", () => {
    withSecrets();
    const old = { ...library.snapshot(), vault: { "s:key": { at: Date.now() + 1000, blob: "from-an-older-device" }, "s:dav": { at: Date.now() + 1000, blob: "x" } } };
    expect(() => library.apply(old as never)).not.toThrow();
    expect(library.key()).toBe(S[0]);
    expect(JSON.parse(secret("dav")).pass).toBe(S[2]);
    expect("vault" in library.snapshot()).toBe(false);
  });

  it("a backup file from an older Utopia that carries a vault restores its apps and ignores the vault", () => {
    withSecrets();
    const old = { ...JSON.parse(backupText()), vault: { "s:key": { at: Date.now() + 1000, blob: "from-an-older-file" } } };
    restoreBackup(parseBackup(JSON.stringify(old)), "merge");
    expect(library.key()).toBe(S[0]);
    expect(parseBackup(JSON.stringify(old))).not.toHaveProperty("vault");
  });
});
