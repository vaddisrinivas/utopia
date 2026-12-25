// @vitest-environment jsdom
// The open app polls a share every 20 s: a round that started before the owner added a device must not undo that when its answer comes after it.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { View } from "react-native";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: () => undefined, useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const changed: (() => void)[] = [];
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: (f: () => void) => (changed.push(f), () => undefined) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { joinShare, shareText, slice, syncShare } = await import("@utopia/runtime/session/shared");

const { space } = await import("@utopia/runtime/session/sync");
const ID = "group-expenses";
let relay = "", close = () => {};
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-race-"));
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  close = () => void r.close();
});
afterAll(() => close());

/** Holds the answer to the first request `pick` says yes to, until `release`. */
function hold(pick: (url: string, init?: RequestInit) => boolean) {
  const real = globalThis.fetch;
  let release = () => {}, reached = () => {}, done = false;
  const gate = new Promise<void>((ok) => (release = ok)), at = new Promise<void>((ok) => (reached = ok));
  vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => {
    const res = await real(...a);
    if (done || !pick(String(a[0]), a[1])) return res;
    done = true;
    const body = await res.text();
    reached();
    if (a[1]?.method === "PUT") { await gate; return new Response(body, { status: res.status, headers: res.headers }); } // a write looks only at the status
    return new Response(new ReadableStream({ async start(c) { await gate; c.enqueue(new TextEncoder().encode(body)); c.close(); } }), { status: res.status, headers: res.headers });
  });
  return { at, release: () => release() };
}
const guests = new Map<string, ReturnType<typeof joinShare>>();
/** A share of its own with `n` people asking to join. */
async function asked(n: number) {
  if (library.shareOf(ID)) library.setShare(ID, null);
  library.install(parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8"))));
  library.grant(ID);
  const owner = await library.share(ID, relay, "Owner"), joined = Array.from({ length: n }, () => joinShare(shareText(owner)));
  for (const g of joined) guests.set(g.me, g);
  for (const g of joined) await syncShare(g, {}, slice({} as never, ID));
  await library.syncShared(ID);
  return { ids: joined.map((g) => g.me), space: space(owner.code).id };
}
const state = () => ({ members: Object.keys(library.sharedBase(ID).members!).length, asking: Object.keys(library.shareAsks(ID)) });

describe("two approvals, one after the other", () => {
  it("the first one's round ends after the second's: nobody is shown as asking again", async () => {
    const { ids: [one, two], space: at } = await asked(2);
    const slow = hold((url, init) => init?.method === "PUT" && !url.includes(at)); // the word to the first person, sent after the list itself
    const first = library.admit(ID, one!, "editor");
    await slow.at;
    await library.admit(ID, two!, "editor");
    expect(state()).toEqual({ members: 3, asking: [] });
    slow.release();
    await first;
    vi.unstubAllGlobals();
    expect(state()).toEqual({ members: 3, asking: [] });
  });
  it("an edit is sent while the approval is reading: the approval still goes through", async () => {
    const { ids: [one], space: at } = await asked(1);
    const slow = hold((url, init) => init?.method !== "PUT" && url.includes(at));
    const approval = library.admit(ID, one!, "editor");
    await slow.at;
    library.save(ID, { ...library.data(ID), people: [{ id: "p9", name: "Ann" }] } as never);
    await library.syncShared(ID);
    slow.release();
    await approval;
    vi.unstubAllGlobals();
    expect(state()).toEqual({ members: 2, asking: [] });
    expect(JSON.stringify(library.data(ID))).toContain("Ann");
  });
});

describe("a poll that overlaps an approval", () => {
  it("the approval stays: the device is a member and its ask is gone", async () => {
    library.install(parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8"))));
    library.grant(ID);
    const owner = await library.share(ID, relay, "Owner");
    const guest = joinShare(shareText(owner));
    await syncShare(guest, {}, slice({} as never, ID));
    await library.syncShared(ID);
    const who = Object.keys(library.shareAsks(ID))[0];
    expect(who).toBe(guest.me);
    const at = space(owner.code).id; // by its address, not its turn: any other request answered in between would take that turn
    const slow = hold((url, init) => init?.method !== "PUT" && url.includes(at)); // the space as it is before the approval, arriving late
    const poll = library.syncShared(ID);
    await slow.at;
    await library.admit(ID, who, "editor");
    expect(Object.keys(library.sharedBase(ID).members!)).toContain(who);
    slow.release();
    await expect(poll, "the late round is refused as an older copy, so it writes nothing").rejects.toThrow("older copy");
    vi.unstubAllGlobals();
    expect({ member: who in library.sharedBase(ID).members!, asking: who in library.shareAsks(ID) }).toEqual({ member: true, asking: false });
  });
});

describe("what is done here while a round is out", () => {
  /** The owner's share with one editor on it. */
  const withEditor = async (n = 1) => {
    if (!library.get(ID)) library.install(parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8"))));
    const { ids, space: at } = await asked(n);
    for (const id of ids) await library.admit(ID, id, "editor");
    library.save(ID, { ...library.data(ID), people: [{ id: "p1", name: "Ann" }] } as never);
    await library.syncShared(ID);
    return { ids, at };
  };
  /** What a device that only has the code finds in the space. */
  const inSpace = async (share = library.shareOf(ID)!) => JSON.stringify((await syncShare({ ...share }, { members: library.sharedBase(ID).members, head: library.sharedBase(ID).head }, { members: library.sharedBase(ID).members } as never)).data ?? {});
  it("the app is removed: it stays removed here, and nobody else's rows are deleted", async () => {
    const { at } = await withEditor(), share = library.shareOf(ID)!, base = library.sharedBase(ID);
    const slow = hold((url, init) => init?.method !== "PUT" && url.includes(at)), out = library.syncShared(ID);
    await slow.at;
    library.remove(ID);
    slow.release();
    await out;
    vi.unstubAllGlobals();
    for (let i = 0; i < 2; i++) await library.syncShared(ID);
    expect(library.get(ID)).toBeNull();
    const kept = await syncShare(share, base, base);
    expect(JSON.stringify(kept.data)).toContain("Ann");
  });
  it("a new version of the app is installed: it stays, and goes into the space", async () => {
    const { at } = await withEditor(), pkg = library.get(ID)!;
    library.install({ ...pkg, description: "The first version", utopia: { ...pkg.utopia, rev: undefined } } as never);
    await library.syncShared(ID);
    const slow = hold((url, init) => init?.method !== "PUT" && url.includes(at)), out = library.syncShared(ID);
    await slow.at;
    library.install({ ...pkg, description: "The second version", utopia: { ...pkg.utopia, rev: undefined } } as never);
    slow.release();
    await out;
    vi.unstubAllGlobals();
    for (let i = 0; i < 2; i++) await library.syncShared(ID);
    expect(library.get(ID)!.description).toBe("The second version");
    expect(library.sharedBase(ID).apps![ID]).toMatchObject({ description: "The second version" });
  });
  it("two people are removed one right after the other: neither has the code the share ends on", async () => {
    const { ids: [ben, cara, dan] } = await withEditor(3), was = library.shareOf(ID)!;
    await Promise.all([library.removeMember(ID, [ben!]), library.removeMember(ID, [cara!])]);
    expect(Object.keys(library.sharedBase(ID).members!).sort()).toEqual([was.me, dan!].sort());
    await library.syncShared(ID);
    expect(Object.keys(library.sharedBase(ID).members!).sort()).toEqual([was.me, dan!].sort());
    expect(library.shareOf(ID)!.role).toBe("owner");
    expect(await inSpace()).toContain("Ann");
    for (const [who, stays] of [[guests.get(ben!)!, false], [guests.get(cara!)!, false], [guests.get(dan!)!, true]] as const) {
      const end = await syncShare(who, {}, slice({} as never, ID)).then(() => who.code, (e) => String(e));
      expect(end === library.shareOf(ID)!.code).toBe(stays);
    }
  });
  it("someone is removed while the app asks the space as usual: the share goes on, with the owner", async () => {
    const { ids: [ben], at } = await withEditor(), slow = hold((url, init) => init?.method !== "PUT" && url.includes(at)), poll = library.syncShared(ID);
    await slow.at;
    const moved = library.removeMember(ID, [ben!]);
    slow.release();
    await Promise.allSettled([poll, moved]);
    vi.unstubAllGlobals();
    await library.syncShared(ID);
    expect(library.shareOf(ID)).toMatchObject({ role: "owner", code: (await moved).code });
    expect(Object.keys(library.sharedBase(ID).members!)).not.toContain(ben);
  });
});
describe("what is on one person's screen", () => {
  it("half-typed text and best scores stay on this device: the space holds neither, and neither is lost here", async () => {
    await asked(0);
    const mine = { draft: { name: "Half-typed secret" }, stats: { best: 12 }, ui: { editing: "" } };
    library.save(ID, { ...library.data(ID), ...mine, people: [{ id: "p1", name: "Ann" }] } as never);
    const base = JSON.parse(disk.get(`utopia:shareBase:${ID}`)!); // an earlier version kept the screen in the base, too
    disk.set(`utopia:shareBase:${ID}`, JSON.stringify({ ...base, data: { [ID]: { ...base.data[ID], ...mine } } }));
    await library.syncShared(ID);
    const seen = await syncShare(joinShare(shareText(library.shareOf(ID)!)), {}, slice({} as never, ID));
    expect(JSON.stringify(seen.data)).toContain("Ann");
    expect(JSON.stringify(seen)).not.toMatch(/Half-typed|"best"/);
    expect(JSON.stringify(seen.conflicts ?? [])).toBe("[]");
    expect(library.data(ID)).toMatchObject(mine);
  });
});
