// The three switches a release ships with (packages/util/switches.json): off, every way in is refused, what arrives is neither carried out nor answered, and what is saved stays as it is.
// Over a relay on this machine, a storage for each device.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import switches from "@utopia/util/switches.json";
import { parseV1 } from "./support/v1";

const erase = vi.hoisted(() => ({ all: 0 }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", async (orig) => ({ ...(await orig<object>()), secret: (n: string) => globalThis.localStorage.getItem(`secret:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`secret:${n}`, v) : globalThis.localStorage.removeItem(`secret:${n}`)), secretStays: async () => false, dropSecret: async () => undefined }));
vi.mock("@utopia/sync/applock", async (orig) => ({ ...(await orig<object>()), canCheck: async () => true, check: async () => true }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.mock("@utopia/native/erase", async (orig) => ({ ...(await orig<object>()), eraseAll: async () => { erase.all++; store.clear(); return []; } }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo-local-authentication", () => ({}));
vi.doMock("@utopia/sync/webPasskey", async (orig) => ({ ...(await orig<object>()), passkeyOn: () => true, webPasskeySupported: async () => true, webPasskey: async () => "ok" }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
const disks = new Map<string, Map<string, string>>();
let store = new Map<string, string>();
const on = (d: string) => { setHardware({ name: d }); return (store = disks.get(d) ?? disks.set(d, new Map()).get(d)!); };
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
vi.setConfig({ testTimeout: 300_000 });
const { setHardware } = await import("@utopia/runtime/descriptor");
const { library } = await import("@utopia/device/device");
const { scope } = await import("../src/shell/capabilities");
await import("../src/shell/sys/devices");
await import("../src/shell/sys/workspaces");
await import("../src/shell/sys/people");
await import("../src/shell/sys/storage");
const { desk } = await import("@utopia/device/deviceDesk");
const R = await import("@utopia/device/managedRounds");
const { eraseToo, giveOrder, orderOn } = await import("@utopia/device/orderRounds");
const ws = await import("@utopia/device/workspace");
const team = await import("@utopia/device/workspaceShare");
const { door } = await import("@utopia/device/shareDoor");
const { followCode } = await import("@utopia/device/asks");
const { shareCode, joinCode } = await import("@utopia/device/shareScope");
const { answerMatch, answerRemoval, approveDevice, asks, info, joining, turnOn } = await import("@utopia/sync/devicesync");
const { heldBy, limitsFor, mayOpen } = await import("@utopia/net/rules");
const { workspaces } = await import("@utopia/runtime/perms");
const { shareText } = await import("@utopia/runtime/session/shared");
const lock = await import("@utopia/sync/applock");
const backup = await import("@utopia/device/backup");
const O = await import("@utopia/device/startOver");
const { notesOf } = await import("@utopia/device/ownNotes");
const { deedsOf } = await import("@utopia/device/deviceDeeds");
library.syncSoon = (() => undefined) as never;

let relay = "", server: { close(): void }, n = 0;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-managed-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());
type Name = keyof typeof switches;
/** What a build ships, for the rest of this test. */
const off = (...s: Name[]) => s.forEach((x) => { switches[x] = false; });
beforeEach(() => { disks.clear(); erase.all = 0; Object.assign(switches, { erase: true, managed: true, workspaceShareAndHandOver: true }); });

const app = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Column", children: [] }] } }] } as never);
const put = (id: string, ...text: string[]) => { if (!library.get(id)) library.install(app(id)); library.save(id, { items: text.map((t) => ({ id: t, text: t })) }); };
const sync = async (...ds: string[]) => { for (const d of ds) { on(d); await library.sync().catch(() => false); } };
const cfg = () => library.syncConfig()!, OFF = /switched off in this version/;
/** A device's own apps, data, shares and workspaces, and what it keeps of rules, groups and locks: everything but what any round of sync brings up to date (the merge record, the list its owner signs) and its marks. */
const kept = (d: string) => new Map([...disks.get(d)!].filter(([k]) => /^utopia:(pkg|data|apps|order|ws|wsIds|share|ruled|held|manage|trash|inbox|locks|erasing|packet)(:|$)/.test(k)).map(([k, v]) => [k, k === "utopia:manage" ? v.replace(/,?"passed":\[[^\]]*\]/g, "") : v]));
/** Every value inside the merge record (without its stamps) and inside each share's last copy and each manager's limits, by its path. */
function inside(d: string) {
  const out = new Map<string, string>(), walk = (x: unknown, at: string) => { if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) walk(v, `${at}/${k}`); else out.set(at, JSON.stringify(x) ?? ""); };
  const [[tables] = [{}]] = JSON.parse(disks.get(d)!.get("utopia:crdt") ?? "[[{}]]") as [[Record<string, [Record<string, [Record<string, [unknown, string]>]>]>]];
  for (const [t, [rows]] of Object.entries(tables)) for (const [r, [cells]] of Object.entries(rows)) for (const [c, [v]] of Object.entries(cells)) out.set(`crdt/${t}/${r}/${c}`, JSON.stringify(v));
  for (const [k, v] of disks.get(d)!) if (/^utopia:(shareBase|rules):/.test(k)) walk(JSON.parse(v), k.slice(7).replace(/ws-.*/, "index"));
  return out;
}
const changedIn = (d: string, was: Map<string, string>, now = kept(d)) => [...new Set([...was.keys(), ...now.keys()])].filter((k) => was.get(k) !== now.get(k)).map((k) => `${k}: ${was.get(k)?.slice(0, 60)} > ${now.get(k)?.slice(0, 60)}`).sort();
/** What a round of sync may change inside them, each by name and with its reason. */
const ROUND = [
  /^crdt\/d\/[^/]+\/t: /, // the device's own mark of how far it has synced
  /^crdt\/j\/\["data","notes","items",\["never sent"\]\]\/(id|text): undefined > "\\?"?never sent/, // the note the person wrote on this device, taken into the merge record when it is sent
  /^crdt\/j\/\["data","notes","items"\]\/.o: /, // the place of that note in its list
  /^shareBase:index\/head\/(n|prev|sig): /, // the owner signed the list of members anew: its number, the one before, the signature
  /^rules:\w+\/days?: /, // when the owner was last heard; the limits themselves are compared
  /^shareBase:index\/members\/[^/]+\/order: /, // the order's id, which the owner writes into that signed list; the order itself is neither followed nor answered
];
const insideOf = (d: string, was: Map<string, string>) => changedIn(d, was, inside(d)).filter((x) => !ROUND.some((r) => r.test(x)));
/** Each way in is refused in words, and the device's storage is byte for byte what it was, but for the logs of connections. */
async function refused(d: string, ways: Record<string, () => unknown>) {
  on(d); const now = () => [...store].filter(([k]) => !/^utopia:(log|syncDiag|egress)$/.test(k)), was = JSON.stringify(now()), bad: string[] = [];
  for (const [name, f] of Object.entries(ways)) {
    const said = await (async () => f())().then((x) => String(x ?? ""), (e: Error) => e.message);
    if (!OFF.test(said)) bad.push(`${name}: ${said.slice(0, 120) || "went through"}`);
    if (JSON.stringify(now()) !== was) { bad.push(`${name}: changed ${now().filter(([k, v]) => !was.includes(JSON.stringify([k, v]))).map(([k]) => k).join()}`); break; }
  }
  expect(bad).toEqual([]);
}
const screen = (caps: string[]) => scope(caps, true);
/** One's own devices, all on the list. */
async function family(...names: string[]) {
  const code = `switch-test-code-${++n}`, [first, ...rest] = names as [string, ...string[]], ids: Record<string, string> = {};
  on(first); library.setSync({ relay, code }); put("notes", "one"); await turnOn(cfg(), first, () => library.syncRelay());
  for (const d of rest) {
    on(d); library.setSync({ relay, code }); await sync(d);
    on(first); await approveDevice(cfg(), (await asks(cfg()))[0]!.id);
    await sync(d); on(d); await answerMatch(cfg(), "yes", async () => undefined); await sync(d);
  }
  await sync(...names, ...names);
  for (const d of names) { on(d); ids[d] = info(cfg()).me; }
  return ids;
}
/** The shop's workspace with one app, shared; `asks`: a till that asked through the group's QR; `agreed`: let in, and it agreed. */
async function shop(as: "asks" | "invited" | "agreed" = "agreed") {
  on("shop"); put("stock", "tea"); const w = ws.create("Shop"); workspaces.set({ ...workspaces.get(w)!, apps: ["stock"] });
  await team.share(w, relay);
  const group = (await desk()!.saveGroup({ ws: w, id: "", name: "Counter", limits: { scope: "workspace", hosts: ["shop.example"] } })) as string, link = await desk()!.invite(w, group);
  on("till"); put("diary", "private"); await library.join(link, "Till").catch(() => undefined); await sync("shop"); on("shop");
  const m = desk()!.asking(w)[0]!.id;
  if (as !== "asks") { await desk()!.letIn({ ws: w, id: m }); await sync("till", "shop", "till"); }
  if (as === "agreed") { on("till"); await desk()!.agree(true); await sync("shop", "till", "shop", "till", "shop", "till", "shop", "till"); on("till"); expect(library.get("stock")).toBeTruthy(); }
  return { w, m, group, index: team.indexId(w) };
}

it("erase off: no way to erase a device from afar, and an order that arrives erases, locks and answers nothing", async () => {
  const f = await family("Mac", "Phone", "Tablet"), t = await shop(); on("Phone"); put("notes", "one", "never sent");
  on("Mac"); await giveOrder(f.Phone!, "erase"); // from a device that still has it on
  on("shop"); await desk()!.order({ ws: t.w, id: t.m }, "erase");
  off("erase");
  const own = screen(["managed", "managed.open", "managed.ask", "managed.close", "managed.sure", "managed.go", "removal", "removal.had", "removal.go", "devices.remove", "over", "over.begin"]);
  on("Mac"); await own.run("devices.remove", { id: f.Tablet }); await own.run("removal.had", { answer: "no" }); expect(JSON.stringify((own.state({}) as any).removal.ask)).toContain('"erase":[]');
  const words = () => JSON.stringify(own.state({})), had = async (answer: string) => { await own.run("devices.remove", { id: f.Tablet }); await own.run("removal.had", { answer }); return (own.state({}) as any).removal.ask[0]; };
  expect((await had("no")).plain).toEqual([{ erase: [], text: expect.stringMatching(/What is on it stays there\. This can't be undone here\.$/) }]); expect(words()).not.toMatch(/erase it|Remove and erase/i); // "Remove and erase it", and the line above it
  expect((await had("yes")).over[0]).toMatchObject({ acts: [{ erase: false, text: "Remove and start over" }], waits: [] }); expect(words()).not.toMatch(/erase it/i); // "Remove, erase it and start over", and the line below it
  await own.run("managed.open", { id: f.Tablet, ws: "" }); expect((own.state({}) as any).managed.open[0].can[0]).toMatchObject({ erase: [], remove: [] }); await own.run("managed.close"); await had("no"); // More > Erase
  await refused("Mac", {
    "order to one's own": () => giveOrder(f.Tablet!, "erase"), "the desk": () => desk()!.order({ ws: "", id: f.Tablet! }, "erase"), "along with a removal": () => eraseToo([f.Tablet!]),
    "Remove and erase it": () => own.run("removal.go", { erase: true }), "Remove, erase it and start over": () => own.run("over.begin", { erase: true }),
    "Erase on a device's page": async () => { await own.run("managed.open", { id: f.Tablet, ws: "" }); return own.run("managed.ask", { what: "erase" }); },
  });
  await refused("shop", {
    "order to a managed device": () => R.orderTo(t.w, t.m, "erase"), "the desk": () => desk()!.order({ ws: t.w, id: t.m }, "erase"), "removing a managed device": () => desk()!.remove({ ws: t.w, id: t.m }),
    "Remove on its page": async () => { await own.run("managed.open", { id: t.m, ws: t.w }); return own.run("managed.ask", { what: "remove" }); },
  });
  const phone = kept("Phone"), till = kept("till"), inPhone = inside("Phone"), inTill = inside("till"); expect([...phone.values()].join()).toContain("never sent"); expect([...till.values()].join()).toContain("tea");
  await sync("Phone"); expect(erase.all).toBe(0); on("Phone"); expect(heldBy()).toBeNull(); expect(store.has("utopia:packet")).toBe(false); expect(JSON.stringify(library.data("notes"))).toContain("never sent");
  expect(changedIn("Phone", phone)).toEqual([]); expect(insideOf("Phone", inPhone)).toEqual([]);
  await sync("Mac"); on("Mac"); expect(orderOn(f.Phone!)).toMatchObject({ what: "erase", did: "" }); expect(JSON.stringify(library.data("notes"))).toContain("never sent"); // it syncs on
  await sync("till", "till"); expect(changedIn("till", till)).toEqual([]); expect(insideOf("till", inTill)).toEqual([]); on("till"); expect(library.get("stock")).toBeTruthy();
  await sync("shop"); on("shop"); expect(desk()!.devices().find((d) => d.id === t.m)!.order).toMatchObject({ what: "erase", done: false, did: "" });
  const said = (d: string) => (on(d), library.inbox().map((x) => x.title).join()), before = [said("Phone"), said("till"), said("Tablet")]; await sync("Tablet"); expect([said("Phone"), said("till"), said("Tablet")]).toEqual(before); // nothing is shown
  switches.erase = true; await sync("Phone", "till", "Phone", "till"); // the update that switches it on: an order from before is not carried out
  expect(erase.all).toBe(0); on("Phone"); expect(heldBy()).toBeNull(); on("till"); expect(library.get("stock")).toBeTruthy();
  await sync("Mac", "shop"); on("Mac"); expect(orderOn(f.Phone!)).toMatchObject({ did: "" }); on("shop"); expect(desk()!.devices().find((d) => d.id === t.m)!.order).toMatchObject({ did: "" });
  switches.erase = false; team.takeOut(t.w, "stock"); await sync("shop", "till", "till"); on("till"); expect(library.get("stock")).toBeTruthy(); // taken out, or the device taken off the people's list: its copy stays
  on("shop"); await library.removeMember(t.index, [t.m]); await sync("till", "till"); on("till"); expect(library.get("stock")).toBeTruthy(); expect(library.get("diary")).toBeTruthy(); expect(heldBy()).toBeNull();
});

it("managed off: no manager, group, invitation, lock or limit, and what arrives is neither followed nor answered", async () => {
  const f = await family("Mac", "Phone"), t = await shop();
  on("Mac"); await giveOrder(f.Phone!, "lock");
  on("shop"); await desk()!.order({ ws: t.w, id: t.m }, "lock"); await desk()!.saveGroup({ ws: t.w, id: t.group, name: "Counter", limits: { scope: "workspace", hosts: [] } });
  off("managed");
  const own = screen(["managed", "managed.open", "managed.ask", "managed.unlock", "managed.edit", "managed.save", "managed.invite", "managed.letIn", "managed.agree", "managed.rename", "managed.move", "managed.close"]);
  await refused("Mac", {
    "lock one's own": () => giveOrder(f.Phone!, "lock"), "unlock one's own": () => giveOrder(f.Phone!, "unlock"), "the desk": () => desk()!.order({ ws: "", id: f.Phone! }, "lock"),
    "Lock on its page": async () => { await own.run("managed.open", { id: f.Phone, ws: "" }); return own.run("managed.ask", { what: "lock" }); }, "Unlock on its page": () => own.run("managed.unlock"),
  });
  const d = { ws: t.w, id: t.m };
  await refused("shop", {
    "lock": () => R.orderTo(t.w, t.m, "lock"), "unlock": () => R.orderTo(t.w, t.m, "unlock"), "erase": () => R.orderTo(t.w, t.m, "erase"), "the desk": () => desk()!.order(d, "lock"), "a group": () => desk()!.saveGroup({ ws: t.w, id: "", name: "New", limits: { scope: "all" } }),
    "a group's QR": () => desk()!.invite(t.w, t.group), "let in": () => desk()!.letIn(d), "rename": () => desk()!.rename(d, "x"), "move": () => desk()!.move(d, t.group), "remove": () => desk()!.remove(d),
    "save on the page": async () => { await own.run("managed.edit", { ws: t.w, set: "none" }); return own.run("managed.save", { name: "New" }); }, "QR on the page": () => own.run("managed.invite", { ws: t.w, group: t.group }), "let in on the page": () => own.run("managed.letIn", d),
  });
  await own.run("managed.close"); on("shop"); expect((own.state({}) as any).managed).toMatchObject({ places: [], by: [], asked: [] });
  const phone = kept("Phone"), till = kept("till"), inPhone = inside("Phone"), inTill = inside("till");
  await sync("Phone"); on("Phone"); expect(heldBy()).toBeNull(); expect(changedIn("Phone", phone)).toEqual([]); expect(insideOf("Phone", inPhone)).toEqual([]);
  await sync("Mac"); on("Mac"); expect(orderOn(f.Phone!)).toMatchObject({ what: "lock", did: "" });
  await sync("till", "till"); expect(changedIn("till", till)).toEqual([]); expect(insideOf("till", inTill)).toEqual([]); on("till"); expect(mayOpen("stock")).toBe(true); expect(limitsFor("stock")).toEqual([]); expect(JSON.stringify(library.nearWire())).not.toContain("stock");
  put("stock", "tea", "from the till"); await sync("till", "shop"); on("shop"); expect(JSON.stringify(library.data("stock"))).toContain("from the till"); // the workspace itself syncs on
  switches.managed = true; expect(desk()!.devices().find((x) => x.id === t.m)!.order).toMatchObject({ what: "lock", did: "" });
  await sync("till", "Phone", "till", "Phone"); on("till"); expect(mayOpen("stock")).toBe(true); on("Phone"); expect(heldBy()).toBeNull(); // the update that switches it on: a lock from before is not carried out
  await sync("shop", "Mac"); on("shop"); expect(desk()!.devices().find((x) => x.id === t.m)!.order).toMatchObject({ did: "" }); on("Mac"); expect(orderOn(f.Phone!)).toMatchObject({ did: "" });
  await giveOrder(f.Phone!, "lock"); on("shop"); await desk()!.order(d, "lock"); await sync("till", "Phone"); on("till"); expect(mayOpen("stock")).toBe(false); on("Phone"); expect(heldBy()).not.toBeNull(); // a new one is
});
it("managed off: a lock that is here opens, and a question to be managed isn't asked", async () => {
  const f = await family("Mac", "Phone"); on("Mac"); await giveOrder(f.Phone!, "lock"); await sync("Phone"); on("Phone"); expect(heldBy()).not.toBeNull();
  const t = await shop("invited"); on("till"); expect(desk()!.asked()).toMatchObject({ wsName: "Shop" });
  off("managed");
  on("Phone"); expect(heldBy()).toBeNull(); await sync("Phone"); switches.managed = true; expect(heldBy()).toBeNull(); await sync("Phone"); on("Phone"); expect(heldBy()).toBeNull(); switches.managed = false;
  on("till"); expect(desk()!.asked()).toBeNull(); await expect(desk()!.agree(true)).rejects.toThrow(); expect(limitsFor()).toEqual([]); expect(t.m).toBeTruthy();
});

it("workspaceShareAndHandOver off: no workspace is shared, joined or grown by any way, and one that is shared syncs on and can be left", async () => {
  const t = await shop("asks"); on("shop");
  const plain = await door.invite(t.index), old = shareText(library.shareOf(t.index)!), other = ws.create("Second"); put("extra", "x"); put("solo", "s"); await library.share("solo", relay); put("fresh", "f");
  on("ann"); await library.join(old, "Ann"); await sync("shop", "ann"); on("shop"); const a = Object.entries(library.shareAsks(t.index)).find(([, x]) => x.name === "Ann")![0];
  await library.admit(t.index, a, "editor"); await sync("shop", "ann", "shop", "ann"); on("shop"); expect(library.sharedBase(t.index).members?.[a]).toBeTruthy();
  team.takeOut(t.w, "stock"); await sync("shop", "ann");
  off("workspaceShareAndHandOver");
  const own = screen(["workspaces", "workspace.switch", "workspace.share", "workspace.assign", "workspace.putBack", "people", "people.start", "people.admit", "people.invite", "people.offer", "people.standIn", "people.yes"]);
  const p = { id: t.index }, run = (op: string, x: object = {}) => own.run(op, x as Record<string, unknown>);
  on("shop"); await run("workspace.switch", { id: other }); expect((own.state({}) as any).workspaces.share).toEqual([]);
  await refused("shop", {
    "share a workspace": () => team.share(other, relay), "Share this workspace": () => run("workspace.share"), "its list as an app": () => library.share(team.indexId(other), relay), "invite": () => door.invite(t.index), "a group's QR": () => desk()!.invite(t.w, t.group),
    "let in who asked": () => library.admit(t.index, t.m, "editor"), "add an app": () => team.add(t.w, "extra"), "Add on the page": () => run("workspace.assign", { id: t.w, app: "extra", on: true }), "move an app in": () => team.moveIn(t.w, "solo"), "put back": () => team.putBack(t.w, "stock"),
    "offer it": () => door.offer(t.index, a), "name a stand-in": () => door.standIn(t.index, a),
  });
  on("shop"); await run("workspace.switch", { id: t.w });
  await refused("shop", { "Invite someone": () => own.run("people.invite", {}), "Let in on the page": () => own.run("people.admit", { m: t.m, role: "editor" }), "Make owner": async () => { await own.run("people.offer", { m: a }); return own.run("people.yes"); }, "Make stand-in": () => own.run("people.standIn", { m: a }) });
  const { putShort, shortMail, shortLink } = await import("@utopia/sync/shortcode");
  const code = await putShort(shortMail(relay), [old]), code2 = await putShort(shortMail(relay), [old]);
  on("ben"); put("mine", "m");
  await refused("ben", { "a link": () => library.join(old), "an ask-first link or QR": () => followCode("share", plain.link.split("#")[1]!), "a link typed or scanned": () => followCode("share", old), "a short code": () => joinCode(code, relay), "a short code's link": () => joinCode(shortLink("utopia.test", code2), relay) });
  on("ann"); await expect(team.anew(t.index)).rejects.toThrow(OFF); expect(library.shareOf(t.index)?.role).toBe("editor");
  on("shop"); library.change(t.index, () => ({ name: "Renamed" })); await sync("shop", "ann"); on("ann"); expect(library.data(t.index)?.name).toBe("Renamed"); // it syncs on
  await team.leave(t.w); expect(team.shareOf(t.w)).toBeNull(); on("shop"); await team.leave(t.w); expect(team.shareOf(t.w)).toBeNull(); // and the ways out are open
});

it("the same switch, for one shared app: nobody is offered it, asks to take it over or stands in, also when a yes arrives; sharing it goes on", async () => {
  const f = await family("Mac", "Phone"); on("Mac"); put("trip", "Rome"); await library.share("trip", relay); const link = shareText(library.shareOf("trip")!);
  on("Ann"); await library.join(link, "Ann"); await sync("Mac"); on("Mac"); const a = Object.keys(library.shareAsks("trip"))[0]!; await library.admit("trip", a, "editor"); await sync("Ann", "Mac", "Ann");
  on("Mac"); await door.offer("trip", a); await sync("Ann"); on("Ann"); await door.answer("trip", true); // said while it was on
  off("workspaceShareAndHandOver");
  const page = screen(["people"]);
  await refused("Mac", { "offer": () => door.offer("trip", a), "stand-in": () => door.standIn("trip", a), "hand over": () => library.handOver("trip", a) });
  await refused("Ann", { "accept": () => door.answer("trip", true), "take over": () => door.takeOver("trip") });
  on("Mac"); expect(JSON.stringify((page.state({ id: "trip" }) as any).people ?? {})).not.toContain("Make stand-in");
  await sync("Mac", "Phone", "Mac", "Phone", "Ann"); on("Mac"); expect(library.shareOf("trip")?.role).toBe("owner"); expect(f.Phone).toBeTruthy();
  on("Ann"); expect(library.shareOf("trip")?.role).toBe("editor"); put("trip", "Rome", "Oslo"); await sync("Ann", "Mac"); on("Mac"); expect(JSON.stringify(library.data("trip"))).toContain("Oslo");
  switches.workspaceShareAndHandOver = true; await sync("Mac", "Ann", "Mac", "Mac"); on("Mac"); expect(library.shareOf("trip")?.role).toBe("owner"); switches.workspaceShareAndHandOver = false; // a yes from before moves nothing later either
  await door.offer("trip", null); on("Ann"); await sync("Ann"); await library.leave("trip"); expect(library.shareOf("trip")).toBeNull(); expect(library.get("trip")).toBeTruthy(); // the ways out are open
});

it("the same switch, two of one's own devices and a shared app: neither asks in, what is typed stays, and after Remove the page says that the share stays with the removed one; it can be shared anew", async () => {
  off("erase", "managed", "workspaceShareAndHandOver");
  const f = await family("Phone", "Tablet"); on("Phone"); put("trip", "Rome"); await sync("Phone", "Tablet"); on("Phone"); await library.share("trip", relay); const link = shareText(library.shareOf("trip")!);
  on("Ann"); await library.join(link, "Ann"); await sync("Phone"); on("Phone"); await library.admit("trip", Object.keys(library.shareAsks("trip"))[0]!, "editor");
  for (let i = 0; i < 3; i++) await sync("Phone", "Tablet", "Ann");
  on("Tablet"); expect(library.shareOf("trip")).toBeNull(); put("trip", "Rome", "Oslo"); for (let i = 0; i < 3; i++) await sync("Tablet", "Phone");
  on("Tablet"); expect(library.shareOf("trip")).toBeNull(); expect(JSON.stringify(library.data("trip"))).toContain("Oslo");
  on("Phone"); expect(library.shareAsks("trip")).toEqual({}); expect(Object.values(library.sharedBase("trip").members ?? {}).some((x) => x.heir)).toBe(false); expect([...notesOf("heir/"), ...notesOf("share/")]).toEqual([]);
  on("Tablet"); const own = screen(["devices.remove", "removal", "removal.had", "removal.go"]); await own.run("devices.remove", { id: f.Phone }); await own.run("removal.had", { answer: "no" }); expect(await own.run("removal.go", {})).toContain("Removed Phone");
  const { deeds } = await deedsOf(f.Phone!); expect(deeds.find((d) => d.what === "share")).toMatchObject({ undone: false, undo: "no", why: expect.stringContaining("share it anew") });
  await sync("Tablet", "Tablet"); on("Tablet"); expect(library.shareOf("trip")).toBeNull(); expect(JSON.stringify(library.data("trip"))).toContain("Oslo");
  await library.share("trip", relay); const anew = shareText(library.shareOf("trip")!); on("Bea"); await library.join(anew, "Bea"); expect(JSON.stringify(library.data("trip"))).toContain("Oslo");
});
it("an erase that has begun goes to its end with the switch off: its keys are gone already", async () => {
  const f = await family("Mac", "Phone"); on("Phone"); store.set("utopia:held", JSON.stringify({ by: "Mac", at: 1, erase: true }));
  off("erase", "managed"); expect(heldBy()).toMatchObject({ erase: true }); const { heldNow } = await import("@utopia/device/orderRounds");
  await heldNow(); expect(erase.all).toBe(1); expect(f.Phone).toBeTruthy(); on("Mac"); expect(library.get("notes")).toBeTruthy();
});

it("all three off: Remove, starting over, sync, backups, the app lock and sharing one app work as before", async () => {
  off("erase", "managed", "workspaceShareAndHandOver");
  const f = await family("Mac", "Phone", "Tablet");
  on("Phone"); put("notes", "one", "two"); await sync("Phone", "Mac"); on("Mac"); expect(JSON.stringify(library.data("notes"))).toContain("two"); // sync
  const file = backup.backupText(); put("notes"); expect(JSON.stringify(library.data("notes"))).not.toContain("two"); backup.restoreBackup(backup.parseBackup(file), "replace"); expect(JSON.stringify(library.data("notes"))).toContain("two"); // backups
  put("safe", "s"); await lock.newLock("safe"); expect(lock.isLocked("safe")).toBe(true); lock.relock("safe"); expect(lock.isShut("safe")).toBe(true); expect(await lock.unlock("safe")).toBe(true); expect(JSON.stringify(library.data("safe"))).toContain('"s"'); // the app lock
  put("trip", "Rome"); const { code } = await shareCode("trip", relay); on("friend"); expect(await joinCode(code, relay)).toEqual(["trip"]); const m = library.shareOf("trip")!.me; // one app, by its code
  await sync("Mac"); on("Mac"); await library.admit("trip", m, "editor"); await sync("friend"); on("friend"); put("trip", "Rome", "Oslo"); await sync("friend", "Mac"); on("Mac"); expect(JSON.stringify(library.data("trip"))).toContain("Oslo");
  const own = screen(["removal", "removal.had", "removal.go", "devices.remove"]); // Remove, with its question here and on the removed device
  await own.run("devices.remove", { id: f.Phone }); expect((own.state({}) as any).removal).toMatchObject({ isAsk: true }); await own.run("removal.had", { answer: "no" }); expect(await own.run("removal.go", {})).toContain("Removed Phone");
  on("Mac"); expect(info(cfg()).devices.map((d) => d.name)).not.toContain("Phone");
  await sync("Phone"); on("Phone"); expect(joining(cfg()).held).toHaveLength(1); expect(JSON.stringify(library.data("notes"))).toContain("two");
  await sync("Tablet"); on("Tablet"); for (const q of joining(cfg()).held) await answerRemoval(cfg(), q.id, true, q.outs, async () => undefined); await sync("Tablet");
  on("Mac"); const was = cfg().code; O.startOver([f.Tablet!]); expect(O.startingOver()!.step).toBe("code"); expect(await O.takeNewCode()).toBe(true); expect(cfg().code).not.toBe(was); await sync("Mac"); on("Mac"); expect(JSON.stringify(library.data("notes"))).toContain("two"); // starting over
});
it("off means off in the words too: no screen sends anybody to a workspace they can't share", () => {
  off("erase", "managed", "workspaceShareAndHandOver"); on("Words");
  const at = (n: string) => scope([n], true).state()[n] as Record<string, any>, said = [at("devices").warn, at("storage").pairWarn, at("workspaces").personalNote[0].text];
  expect(said).toEqual(["Whoever holds this device can see, change and share everything of yours.", "Whoever scans this can see, change and share everything of yours.", "Personal is the default workspace: it can't be renamed or deleted. It is only yours."]);
  for (const f of ["devices", "storage", "workspaces"]) expect(readFileSync(`apps/system/${f}.utopia.json`, "utf8")).not.toMatch(/to a workspace instead|make a workspace/);
});
