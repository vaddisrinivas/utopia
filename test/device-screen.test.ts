// @vitest-environment jsdom
// Settings › Devices, the managed half (ADR 0172, src/shell/sys/managed.ts) on a desk that only writes down what it is told.
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { localDay } from "@utopia/util/date";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const me = vi.hoisted(() => ({ ok: true, has: true }));
vi.doMock("expo-local-authentication", () => ({}));
vi.doMock("@utopia/sync/webPasskey", async (orig) => ({ ...(await orig<object>()), passkeyOn: () => me.has, webPasskeySupported: async () => true, webPasskey: async () => (me.ok ? "ok" : "failed") }));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn() }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
const { scope } = await import("../src/shell/capabilities");
await import("../src/shell/sys/devices");
const { flip, limitWords } = await import("../src/shell/sys/managed");
const { desk, setDesk, heardLog } = await import("@utopia/device/deviceDesk");
const { library } = await import("@utopia/device/device");
const { keygen, sign } = await import("@utopia/spec/sign");
const { shutApps, takeRules, onlineOn } = await import("@utopia/net/manage");
const { limitsProblem } = await import("@utopia/net/rules");
type Limits = import("@utopia/net/rules").Limits;

const { unwired } = await import("./support/wired");
const page = JSON.parse(readFileSync("apps/system/devices.utopia.json", "utf8")), caps = page.utopia.capabilities as string[];
const s = scope(caps, true), run = (op: string, a: Record<string, unknown> = {}) => s.run(`managed.${op}`, a) as Promise<string>, now = () => { expect(unwired(page, s.state())).toEqual([]); return s.state().managed as Record<string, any>; };
const did: unknown[][] = [];
const say = (what: string) => async (...a: unknown[]) => void did.push([what, ...a.map((x) => (x && typeof x === "object" && "id" in x && !("limits" in x) ? (x as { id: string }).id : x))]);
const tab = { id: "tab", ws: "shop", name: "Till tablet", group: "g1", report: { version: "2.8.8", synced: Date.now() - 5000, unsent: 3 } }, phone = { id: "ph", ws: "", name: "My phone" };
beforeEach(() => {
  localStorage.clear(); did.length = 0; me.ok = me.has = true; s.run("managed.close");
  setDesk({ places: () => [{ ws: "shop", name: "Shop" }], devices: () => [tab, phone, { ...tab, id: "old", old: true }], asking: () => [{ id: "new", name: "Second till", number: "12 34", group: "g1" }], letIn: say("letIn"), groups: () => [{ ws: "shop", id: "g1", name: "Counter", limits: { scope: "workspace", deny: ["camera"] } }], saveGroup: say("save"), invite: async () => "https://x.example/join#1", rename: say("rename"), move: say("move"), remove: say("remove"), order: say("order"), asked: () => null, agree: say("agree"), leave: say("leave") } as never);
});

it("without a desk there is nothing to manage and no dead button", () => {
  setDesk(null);
  expect(now()).toMatchObject({ by: [], asked: [], places: [], open: [], isOpen: false });
});
it("an erase asks twice, then for the sender's own check; no is no", async () => {
  await run("open", { id: "tab", ws: "shop" });
  expect(now().open[0].facts.map((f: { text: string }) => f.text)).toEqual(expect.arrayContaining(["Changes not sent yet: 3", "No good backup"]));
  await run("ask", { what: "erase" });
  await run("go");
  expect(did).toEqual([]);
  await run("sure");
  expect(now().open[0].ask[0]).toMatchObject({ first: [], second: [{ text: "Yes, erase it" }], note: expect.stringMatching(/can't be undone/) });
  me.ok = false;
  expect(await run("go")).toMatch(/^✗/);
  expect(did).toEqual([]);
  me.ok = true;
  expect(await run("go")).toMatch(/next time Utopia runs there/);
  expect(did).toEqual([["order", "tab", "erase"]]);
});
it("erasing one's own device without a recovery key says so, offers to make one and isn't held up by it; a lock says that only this device can lift it, as there is no third", async () => {
  await run("open", { id: "ph" }); await run("ask", { what: "erase" }); await run("sure");
  expect(now().open[0].ask[0]).toMatchObject({ key: [{}], first: [], second: [{}] });
  await run("go");
  expect(did).toEqual([["order", "ph", "erase"]]);
  did.length = 0;
  await run("ask", { what: "lock" });
  expect(now().open[0].ask[0]).toMatchObject({ key: [{ text: expect.stringMatching(/^Only this device can unlock it again/) }], first: [{}] });
  await run("go");
  expect(did).toEqual([["order", "ph", "lock"]]);
});
it("each order asks for this device's own unlock, an unlock too; where there is none, none is given", async () => {
  await run("open", { id: "ph" });
  me.ok = false;
  expect(await run("unlock")).toMatch(/^✗/);
  me.ok = true; me.has = false;
  await run("ask", { what: "lock" });
  expect(await run("go")).toMatch(/no unlock of its own/);
  expect(await run("unlock")).toMatch(/no unlock of its own/);
  expect(did).toEqual([]);
  me.has = true;
  await run("go"); await run("unlock");
  expect(did).toEqual([["order", "ph", "lock"], ["order", "ph", "unlock"]]);
});
it("removing from a browser without an unlock doesn't go through: it takes the recovery key, and the screen has no field for it yet", async () => {
  await run("open", { id: "ph" });
  me.has = false;
  await run("ask", { what: "remove" });
  expect(await run("go")).toMatch(/no unlock of its own/);
  expect(did).toEqual([]);
});
it("a device on an older Utopia gets one sentence and no orders", async () => {
  await run("open", { id: "old", ws: "shop" });
  expect(now().open[0]).toMatchObject({ state: "Update Utopia on this device first.", can: [] });
  expect(await run("ask", { what: "lock" })).toMatch(/Update Utopia/);
});
it("both sides are told, before a group is made and before they agree, that what is open can be copied, printed, shared and exported", () => {
  expect(JSON.stringify(page)).toContain("the person can copy, print, share and export what they see");
  setDesk({ places: () => [], devices: () => [], asked: () => ({ by: "Asha", wsName: "Shop", name: "Counter", limits: { scope: "workspace" } }) } as never);
  expect(JSON.stringify(now().asked)).toContain("you can copy, print, share and export what you see");
});
it("before they agree, people read what stays shut when the owner locked it and is gone; with limits on the whole of Utopia, how they get back to their own", () => {
  const reads = (scope: string) => { setDesk({ places: () => [], devices: () => [], asked: () => ({ by: "Asha", wsName: "Shop", name: "Counter", limits: { scope } }) } as never); return (now().asked[0].limits as { text: string }[]).map((x) => x.text); };
  expect(reads("workspace")).toContain("If Asha locks the workspace's apps here and is then gone for good, they can stay shut.");
  const all = reads("all"); expect(all).toContain("If Asha locks this device and is then silent for 30 days, you can open your own things again. If you sync with a sync code, you need it for that. The workspace's apps stay shut."); expect(all.join(" ")).not.toContain("can stay shut");
  const order = page.messages[0].createSurface.components.find((c: { id: string }) => c.id === "mAskedIn").children as string[]; expect(order.indexOf("mAskedLims")).toBeGreaterThan(-1); expect(order.indexOf("mAskedLims")).toBeLessThan(order.indexOf("mAskedR"));
});
it("before they agree, people read that an erase tells the owner whether they have the workspace elsewhere too, and that it stands above the button", () => {
  for (const scope of ["workspace", "all"]) {
    setDesk({ places: () => [], devices: () => [], asked: () => ({ by: "Asha", wsName: "Shop", name: "Counter", limits: { scope } }) } as never);
    expect((now().asked[0].limits as { text: string }[]).map((x) => x.text)).toContain("If Asha erases this device, they are told whether you have the workspace on another device too. They aren't told which one or how many.");
  }
  const order = page.messages[0].createSurface.components.find((c: { id: string }) => c.id === "mAskedIn").children as string[]; expect(order.indexOf("mAskedLims")).toBeGreaterThan(-1); expect(order.indexOf("mAskedLims")).toBeLessThan(order.indexOf("mAskedR"));
});
it("beside the AI switches it says what they don't cover", () => {
  const all = page.messages[0].createSurface.components as { id: string; text?: string; children?: string[] }[], form = all.find((c) => c.id === "mDraftIn")!.children!;
  expect(form[form.indexOf("mDSws") + 1]).toBe("mDAi"); expect(all.find((c) => c.id === "mDAi")!.text).toMatch(/not an app's own web calls. OpenRouter passes requests on/);
});
it("the question before a whole device is erased says that its public pages stay online; that of a workspace, which takes them down, doesn't", async () => {
  await run("open", { id: "ph", ws: "" }); await run("ask", { what: "erase" }); expect(JSON.stringify(now().open)).toContain("public pages stay online");
  await run("open", { id: "tab", ws: "shop" }); await run("ask", { what: "erase" }); expect(JSON.stringify(now().open)).not.toContain("public pages stay online");
});
it("whoever erases a managed device reads before the yes that what the person already had stays there; one of their own is erased whole", async () => {
  const stays = "What they already had themselves before you managed this device stays on it too.";
  await run("open", { id: "tab", ws: "shop" }); await run("ask", { what: "erase" }); expect(now().open[0].ask[0].note).toContain(stays); expect(did).toEqual([]);
  await run("open", { id: "ph", ws: "" }); await run("ask", { what: "erase" }); expect(JSON.stringify(now().open)).not.toContain(stays);
});
it("a group starts from a ready-made set, every switch gives valid limits, and it is saved", async () => {
  await run("edit", { ws: "shop", set: "kids" });
  for (const x of now().draft[0].switches as { key: string }[]) { s.run("managed.flip", { key: x.key }); s.run("managed.flip", { key: x.key }); }
  for (const set of ["scope", "ai", "hosts", "sources", "quiet", "deny:camera"]) for (const scopeOf of ["all", "workspace"] as const) if (!(scopeOf === "workspace" && ["sources", "quiet"].includes(set))) expect(limitsProblem(flip({ scope: scopeOf, deny: ["ai", "camera"].slice(scopeOf === "all" ? 1 : 0) }, set)), `${scopeOf} ${set}`).toBe("");
  expect(flip({ scope: "all", ai: [] }, "scope")).toEqual({ scope: "workspace", deny: ["ai"] }); // AI stays off on both sides
  expect(flip({ scope: "workspace", deny: ["ai"] }, "scope")).toEqual({ scope: "all", ai: [] });
  for (const scopeOf of ["all", "workspace"] as const) { // which AI providers may answer
    const only = ["Gemini", "OpenRouter", "OpenAI"].reduce((l, n) => flip(l, `from:${n}`), { scope: scopeOf } as Limits), off = flip(only, "from:Claude");
    expect(only).toEqual({ scope: scopeOf, ai: ["Claude"] }); expect(limitsProblem(only)).toBe(""); expect(["Gemini", "OpenRouter", "OpenAI"].reduce((l, n) => flip(l, `from:${n}`), only), "all on again").toEqual({ scope: scopeOf });
    for (const x of [off, flip(only, "ai")]) expect([x, limitsProblem(x)]).toEqual([expect.objectContaining(scopeOf === "all" ? { ai: [] } : { deny: ["ai"] }), ""]);
    expect(flip(only, "scope")).toEqual({ scope: scopeOf === "all" ? "workspace" : "all", ai: ["Claude"] });
  }
  await run("save", { name: "My kids" });
  expect(did[0]).toMatchObject(["save", { ws: "shop", name: "My kids", limits: { scope: "all" } }]);
});
it("the sheet of a managed device tells when it was last heard as its sync, and says it once while an order is asked about", async () => {
  const words = (l: { text: string }[]) => l.map((f) => f.text);
  setDesk({ ...desk()!, devices: () => [{ ...tab, seen: Date.now(), report: { version: "2.8.8", unsent: 0 } }] }); // its person's own sync is off
  await run("open", { id: "tab", ws: "shop" });
  expect(words(now().open[0].facts).join()).toMatch(/Last sync/); expect(words(now().open[0].facts).join()).not.toMatch(/Never synced/);
  await run("ask", { what: "erase" });
  expect(now().open[0].facts).toEqual([]); expect(words(now().open[0].ask[0].facts).join()).toMatch(/Last sync/);
});
it("limits for a workspace's apps offer only those apps, and no 'Only this', which is for the whole of Utopia", async () => {
  for (const id of ["till", "diary"]) library.install({ name: id, description: "", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components: [{ id: "root", component: "Text", text: id }] } }] } as never);
  localStorage.setItem("utopia:wsIds", '["shop"]'); localStorage.setItem("utopia:ws:shop", '{"id":"shop","apps":["till"]}');
  const on = () => (now().draft[0].apps as { id: string; only: unknown[] }[]).map((x) => [x.id, x.only.length]);
  await run("edit", { ws: "shop", set: "staff" }); expect(on()).toEqual([["till", 0]]);
  await run("flip", { key: "scope" }); expect(on().sort()).toEqual([["diary", 1], ["till", 1]]);
});
it("a locked device says so beside its limits", () => {
  const owner = keygen(), rules = { v: 1 as const, ws: "shop", wsName: "Shop", holds: ["a"], by: "Asha", to: "me", n: 1, group: "g", name: "Staff", limits: { scope: "workspace" as const, apps: ["a"] } };
  localStorage.setItem("utopia:wsIds", '["shop"]'); localStorage.setItem("utopia:ws:shop", '{"id":"shop","apps":["a"]}'); library.setShare("ws-shop", { relay: "http://127.0.0.1:9", code: "x" } as never); // without a share it is a device that said no
  takeRules(sign(rules, owner.secret), owner.key, "me"); const said = () => now().by[0].limits.map((l: { text: string }) => l.text);
  expect(said()).not.toContain("Locked"); shutApps("shop", "Asha"); expect(said()[0]).toBe("Locked"); shutApps("shop", ""); expect(said()).not.toContain("Locked");
});
it("the managed person sees who, and every limit in words, and can go on after 30 silent days", async () => {
  const owner = keygen();
  localStorage.setItem("utopia:wsIds", '["shop"]');
  localStorage.setItem("utopia:ws:shop", '{"id":"shop","apps":[]}');
  takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["a"], by: "Asha", to: "me", n: 1, group: "g", name: "Shop counter", limits: { scope: "all" as const, deny: ["camera"], ai: [], quiet: true as const } }, owner.secret), owner.key, "me");
  expect(now().by[0]).toMatchObject({ line: "Managed by Asha · Shop counter", go: [] });
  expect(now().by[0].limits.map((l: { text: string }) => l.text)).toEqual(["They apply to the whole of Utopia on this device, your Personal apps too.", "Off: the camera", "Off: AI", "Notifications are quiet."]);
  for (let i = 0; i < 30; i++) onlineOn({ shop: localDay(1e12 + i * 864e5) });
  expect(now().by[0].go).toHaveLength(1);
  await run("goOn", { ws: "shop" });
  expect(now().by[0]).toMatchObject({ line: "Without a manager", limits: [{ text: "The limits on your own things are off. The workspace's apps stay usable here, with their limits. If Asha comes back, everything is as before." }], go: [] });
});
it("every kind of limit has its sentence", () => {
  const full = { scope: "all", apps: ["a"], one: "a", deny: ["camera"], hosts: ["x.org"], ai: ["Claude"], sources: ["y.org"], quiet: true, plain: true, look: { theme: "dark" } } as const;
  expect(limitsProblem(full)).toBe("");
  expect(limitWords(full as never)).toHaveLength(Object.keys(full).length);
});
it("a lock on one of my devices is said at once on the others, with who ordered it", () => {
  const k = keygen(), e = sign({ v: 1 as const, id: "e1", ws: "", did: "locked", device: { id: "ph", name: "My phone" }, by: { id: "mac", name: "My Mac" }, at: 5 }, k.secret);
  const from = { ws: "", keyOf: (id: string) => (id === "mac" ? k.key : undefined) };
  heardLog([e], from); heardLog([e], from);
  expect(library.inbox().map((n) => [n.title, n.body])).toEqual([["My phone was locked", "From My Mac. If that wasn't you, unlock it in Settings › Devices."]]);
});
it("every part of the screen hangs on the page, and every button on it does something", () => {
  const app = JSON.parse(readFileSync("apps/system/devices.utopia.json", "utf8")), all = app.messages[0].createSurface.components as Record<string, any>[], by = new Map(all.map((c) => [c.id, c])), seen = new Set<string>();
  const walk = (id: string) => { if (seen.has(id)) return; seen.add(id); const c = by.get(id); expect(c, id).toBeTruthy(); [c!.child, c!.content, c!.children?.componentId, ...(Array.isArray(c!.children) ? c!.children : [])].filter(Boolean).forEach(walk); };
  walk("root");
  expect(all.map((c) => c.id).filter((id) => !seen.has(id))).toEqual([]);
  const actions = Object.keys(app.utopia.actions), used = all.flatMap((c) => [c.action, c.onClose]).map((a) => a?.event?.name).filter(Boolean);
  expect(used.filter((n) => !actions.includes(n))).toEqual([]); expect(actions.filter((n) => !used.includes(n))).toEqual([]);
});
it("the screen's file is valid and calls only what it declares", async () => {
  const { parsePackage } = await import("@utopia/runtime/package"), raw = readFileSync("apps/system/devices.utopia.json", "utf8");
  expect(() => parsePackage(JSON.parse(raw), true)).not.toThrow();
  const called = [...raw.matchAll(/"sys\.((?:managed|removal|over)\.\w+)"/g)].map((m) => m[1]);
  expect(called.filter((c) => !caps.includes(c))).toEqual([]);
  expect(caps.filter((c) => /^(managed|removal|over)\./.test(c) && !called.includes(c))).toEqual([]);
});

it("turning the phone mounts the screen anew: the open sheet and unsaved limits stay, a question under way does not", async () => {
  await run("edit", { ws: "shop", id: "g1" }); await run("flip", { key: "deny:location" }); await run("open", { id: "tab", ws: "shop" }); await run("ask", { what: "erase" });
  s.reset({}); s.reset(); // the new one is there before the old one goes
  expect(now()).toMatchObject({ isDraft: true, isOpen: true });
  expect(now().draft[0].switches.find((x: { key: string }) => x.key === "deny:location").on).toBe(false);
  expect(now().open[0].ask).toEqual([]);
  s.reset(); expect(now(), "the page is left").toMatchObject({ isDraft: false, isOpen: false });
  await run("open", { id: "tab", ws: "shop" }); await run("close"); expect(now()).toMatchObject({ isDraft: false, isOpen: false });
});
