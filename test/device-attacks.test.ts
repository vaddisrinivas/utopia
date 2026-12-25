// @vitest-environment jsdom
// What an attacker or bad luck can do to a managed device (ADR 0172): two texts with one number, a clock put back, damaged storage, a flood of history.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { localDay } from "@utopia/util/date";
import { keygen, sign } from "@utopia/spec/sign";
import { library } from "@utopia/device/device";
import { eraseAll, eraseWorkspace, goOnErasing } from "@utopia/native/erase";
import { logDevice, takeLog, deviceLog } from "@utopia/device/deviceLog";
import { heardLog } from "@utopia/device/deviceDesk";
import { managedApps, managers, mayGoOn, noteApps, onlineOn as rulesOnline, setHeld, takeRules } from "@utopia/net/manage";
import { heldBy, mayOpen, RULES } from "@utopia/net/rules";
import { permAllowed } from "@utopia/net/egress";
import { leave as leaveWs, others } from "@utopia/device/workspace";
import { workspaces } from "@utopia/runtime/perms";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const pkg = (id: string) => ({ name: id, description: "", utopia: { v: 1, id, lists: { rows: { title: "text" } } }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: { rows: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as never;
const add = (id: string, more = {}) => { library.install(pkg(id)); library.grant(id); library.save(id, { rows: [{ id: "a", title: `private to ${id}` }], ...more } as never); };
const ws = (id: string, apps: string[]) => workspaces.set({ id, owner: "o", groups: {}, people: {}, devices: {}, apps } as never);
const owner = keygen(), me = keygen();
const take = (n: number, limits: object = { scope: "all", deny: ["camera"] }, holds: string[] = []) => takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", by: "Asha", to: "me", n, group: "g", name: "G", holds, limits } as never, owner.secret), owner.key, "me");
const all = () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).sort().map((k) => [k, localStorage.getItem(k)!]));
beforeEach(() => { localStorage.clear(); });

describe("rules", () => {
  it("1 two texts with one number (two owner devices, same moment): the relay can't switch between them", () => {
    ws("shop", []); take(1); expect(permAllowed("camera")).toBe(false);
    take(1, { scope: "all" });
    expect(permAllowed("camera")).toBe(false);
  });
  it("2 an old text isn't taken after the kept one was damaged", () => {
    ws("shop", []); take(5); localStorage.setItem(RULES("shop"), "{cut");
    expect(take(2, { scope: "all" })).not.toBe("");
  });
  it("3 the clock switched between two days doesn't make 30 days", () => {
    ws("shop", []); take(1);
    for (let i = 0; i < 40; i++) rulesOnline({ shop: localDay(1_800_000_000_000 + (i % 2) * 864e5) });
    expect(mayGoOn("shop")).toBe(false);
  });
  it("4 the ordinary way to leave a workspace refuses a managed one: its apps don't stay behind as Personal, its limits hold until it is left the managed way", () => {
    add("till"); ws("shop", ["till"]); take(1);
    expect(() => leaveWs("shop")).toThrow("Settings › Devices");
    expect([permAllowed("camera"), managedApps().has("till"), others().length]).toEqual([false, true, 1]);
  });
  it("5 an app an editor took out of the shared list doesn't become the person's own", () => {
    add("till"); ws("shop", ["till"]); take(1, { scope: "workspace", deny: ["camera"] });
    ws("shop", []); // what workspaceShare.settle writes when the list no longer names it
    expect([permAllowed("camera", "till"), managedApps().has("till")]).toEqual([false, true]);
  });
});
describe("rules, whichever way it goes wrong", () => {
  it("1b two texts with one number end the same in either order, and it shows; a higher number clears it", () => {
    const strict = { scope: "all", deny: ["camera"] }, other = { scope: "all", deny: ["location"] }, end = () => [permAllowed("camera"), permAllowed("location"), managers()[0].twice, localStorage.getItem(RULES("shop"))];
    ws("shop", []); take(1, strict); take(1, other); const one = end();
    localStorage.clear(); ws("shop", []); take(1, other); take(1, strict); take(1, other);
    expect(end()).toEqual(one);
    expect(one.slice(0, 3)).toEqual([false, false, true]);
    take(2, { scope: "all" });
    expect(end().slice(0, 3)).toEqual([true, true, false]);
  });
  it("2b with the rules and the record both damaged, the workspace's apps are still known as its own", () => {
    add("till"); ws("shop", ["till"]); take(5);
    localStorage.setItem(RULES("shop"), "{cut"); localStorage.setItem("utopia:ws:shop", "{cut");
    expect([managedApps().has("till"), mayOpen("till"), take(5)]).toEqual([true, false, ""]);
    expect([managedApps().has("till"), mayOpen("till")]).toEqual([true, true]);
  });
  it("3b the 30 days end on the 30th different day", () => {
    ws("shop", []); take(1);
    const onlineOn = (at: number) => rulesOnline({ shop: localDay(at) });
    for (let i = 0; i < 29; i++) onlineOn(1_800_000_000_000 + i * 864e5);
    expect(mayGoOn("shop")).toBe(false);
    onlineOn(1_800_000_000_000 + 29 * 864e5);
    expect(mayGoOn("shop")).toBe(true);
  });
  it("5b the app that was taken out is erased once the owner's own list no longer names it; the person's own stays, also under an id the workspace has too", async () => {
    add("diary"); add("stock"); // both the person's own, before the workspace came
    take(1, { scope: "workspace" }, ["till", "stock"]); add("till"); ws("shop", ["till"]); noteApps();
    ws("shop", []); await goOnErasing();
    expect(library.ids()).toContain("till"); // an editor alone deletes nothing
    take(2, { scope: "workspace" }, ["stock"]); await goOnErasing();
    expect(library.ids().sort()).toEqual(["diary", "stock"]);
    expect(managedApps().size).toBe(0);
    await eraseWorkspace("shop");
    expect((library.data("stock") as { rows: { title: string }[] }).rows[0].title).toBe("private to stock");
  });
});
describe("erase a workspace", () => {
  it.each(["trash", "conflicts", "requests", "folder"])("6 Personal's %s that hold a word equal to a managed app's id stay byte for byte", async (what) => {
    add("diary", { tags: ["stock", "milk"] });
    if (what === "trash") { add("old", { tags: ["stock", "milk"] }); library.remove("old"); }
    if (what === "conflicts") localStorage.setItem("utopia:conflicts", JSON.stringify([{ id: "c", app: "diary", path: "tags", other: ["stock", "milk"], keep: ["milk"], at: 1 }]));
    if (what === "requests") localStorage.setItem("utopia:requests", JSON.stringify([{ id: "r", app: "diary", args: { stock: 3, tags: ["stock"] } }]));
    if (what === "folder") localStorage.setItem("utopia:folders", JSON.stringify([{ id: "stock", name: "My stock", apps: ["diary"] }]));
    const before = all();
    add("stock"); ws("shop", ["stock"]); take(1, { scope: "workspace" });
    for (const k of ["utopia:folders", "utopia:conflicts", "utopia:requests"]) if (before[k]) localStorage.setItem(k, before[k]!);
    await eraseWorkspace("shop");
    const after = all();
    for (const k of ["utopia:trash", "utopia:conflicts", "utopia:requests", "utopia:folders", "utopia:data:diary"]) expect([k, after[k]]).toEqual([k, before[k]]);
  });
});
describe("lock and erase", () => {
  it("7b a workspace that was half erased is finished at the next start, with nothing else but its marker left to know it by", async () => {
    add("diary"); const before = all(); add("till"); ws("shop", ["till"]); take(1, { scope: "workspace" }, ["till"]);
    const drop = vi.spyOn(workspaces, "drop").mockImplementationOnce(() => { throw new Error("the app was closed"); });
    await expect(eraseWorkspace("shop")).rejects.toThrow("closed");
    drop.mockRestore();
    localStorage.removeItem("utopia:ws:shop");
    await goOnErasing();
    const { "utopia:wsLeft": _, "utopia:wsIds": ids, "utopia:stayOut": out, ...after } = all(); // the first two name workspaces, not what was in them; the third holds a hash of each app
    expect(after).toEqual(before); expect(out).toMatch(/^{"shop":{"apps":\["[0-9a-f]{64}"\]}}$/);
  });
  const place = (name: string, fails = false) => ({ name, erase: () => { if (fails) throw new Error("busy"); }, left: () => 0 });
  it.each([["lock", { by: "B", at: 2 }], ["unlock", null]])("7 an erase stopped halfway goes on though another device's %s comes in", async (_n, h) => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    add("diary"); await eraseAll({ by: "A", at: 1 }, [place("keys"), place("files", true)]);
    setHeld(h);
    expect(heldBy()?.erase).toBe(true);
  });
  it("8 a lock that couldn't be stored isn't silent (else the device answers done)", () => {
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); });
    let threw = false, r: unknown; try { r = setHeld({ by: "A", at: 1 }) as unknown; } catch { threw = true; }
    set.mockRestore();
    expect([threw || r === false, !!heldBy()]).not.toEqual([false, false]);
  });
});
describe("history", () => {
  const member = keygen(), from = { ws: "shop", owner: "me", keyOf: (id: string) => ({ kid: member.key, me: me.key })[id] }, e = (x: object, k = member) => sign({ v: 1 as const, id: "1", ws: "shop", did: "left", device: { id: "kid", name: "Kid" }, by: { id: "kid", name: "Kid" }, at: 5, ...x }, k.secret);
  it("9 a member can't write into the history of the owner's own devices", () => {
    expect(heardLog([e({ ws: "", did: "locked", device: { id: "mac", name: "My Mac" } })], from)).toEqual([]);
  });
  it("9b nor say that another device was removed", () => {
    expect(takeLog([e({ id: "2", did: "removed", device: { id: "x", name: "Other" } })], from)).toEqual([]);
  });
  it("10 one member can't push out the owner's entries", () => {
    logDevice({ ws: "shop", did: "added", device: { id: "x", name: "X" }, by: { id: "me", name: "me" } }, me.secret);
    takeLog(Array.from({ length: 500 }, (_, i) => e({ id: `f${i}`, at: 9e15 })), from);
    expect(deviceLog("shop").some((x) => x.did === "added")).toBe(true);
  });
  it("11 an entry that fell out isn't news again", () => {
    const l = Array.from({ length: 510 }, (_, i) => e({ id: `n${i}`, at: i + 1 }));
    takeLog(l, from);
    expect(takeLog(l, from)).toHaveLength(0);
  });
});
