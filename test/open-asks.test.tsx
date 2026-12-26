// @vitest-environment jsdom
// Row 427: an app built into Utopia takes its update although it asks for more. What was allowed stays allowed, the app opens at once with its data, and what is new
// stays off, on the screen and without it, until the person says yes to that one thing.
import { act, cleanup, renderHook } from "@testing-library/react";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { useEffect } from "react";
import { View } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { keygen, rev, sign } from "@utopia/spec/sign";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: (f: () => void) => useEffect(f, [f]), useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let shipped: UtopiaPackage[] = [], starters: UtopiaPackage[] = [];
vi.doMock("@utopia/runtime/startersLoad", async (orig) => ({ ...(await orig<object>()), loadStarters: async () => starters, startersNow: () => starters }));
vi.doMock("@utopia/runtime/bundled", async (orig) => ({ ...(await orig<object>()), catalog: async () => shipped }));
vi.doMock("@utopia/ai/brain", async (orig) => ({ ...(await orig<object>()), smallAI: () => ({}) }));
const asked = vi.fn(async () => "an answer");
vi.doMock("@utopia/ai/ai", async (orig) => ({ ...(await orig<object>()), ask: asked }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

await import("@utopia/tools/register");
const { library, setAside } = await import("@utopia/device/device");
const { backupText, fileApps, parseBackup, restoreApp, restoreBackup } = await import("@utopia/device/backup");
const { tell } = await import("@utopia/util/changes");
const { answer, question } = await import("@utopia/device/askFirst");
const { perms } = await import("@utopia/runtime/perms");
const { runHeadless } = await import("@utopia/runner/headless");
const { runDue } = await import("@utopia/runner/schedule");
const { open: channel } = await import("@utopia/sync/channel");
const { mayCall } = await import("@utopia/native/toolUses");
const { useApp } = await import("../src/shell/useApp");

const key = keygen().secret, base = parsePackage(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8")));
type Meta = Partial<UtopiaPackage["utopia"]>;
const actions = {
  think: [{ ask: "hello", into: "/said" }], look: [{ native: "fetch", args: { url: "https://new.example.org/x" }, into: "/got" }],
  daily: [{ set: "/ran", to: 1 }], bring: [{ call: "fetchThem" }], fetchThem: [{ set: "/brought", to: { "@path": "/$apps/lender/notes" } }], plain: [{ set: "/plain", to: 1 }],
} as unknown as UtopiaPackage["utopia"]["actions"];
/** The steps that need something come with the version that asks for it: a file without the permission wouldn't be let in by a sync. */
const steps = (m: Meta) => Object.fromEntries(Object.entries(actions!).filter(([k]) => k === "daily" || k === "plain" || (k === "think" ? m.permissions?.includes("ai") : k === "look" ? m.hosts : m.uses))) as typeof actions;
const messages = [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: (base.messages[0] as unknown as { createSurface: { catalogId: string } }).createSurface.catalogId, dataModel: { notes: [], said: "", got: {}, ran: 0, brought: [], plain: 0 } } }, { version: "1.0", updateComponents: { surfaceId: "home", components: [{ id: "root", component: "Column", children: ["t"] }, { id: "t", component: "Text", text: "hi" }] } }] as unknown as UtopiaPackage["messages"];
/** A made-up app the app check lets in: one it refuses would be skipped by a sync, and the case never reached. */
function make(id: string, description: string, more: Meta = {}): UtopiaPackage {
  const p = { name: id, description, messages: structuredClone(messages), utopia: { v: 1, icon: "note", color: "#000000", category: "Tools", id, permissions: ["share"], hosts: undefined, uses: undefined, shares: undefined, schedule: undefined, actions: steps(more), ...more } } as UtopiaPackage;
  parsePackage(structuredClone(p), false, true); // throws, and says why
  return p;
}
/** Another device's copy arrives by sync, and is really here. */
const arrives = (snap: object, app: UtopiaPackage) => {
  library.apply({ ...snap, apps: { [app.utopia.id]: app } } as never);
  expect(library.inbox().map((n) => n.body)).toEqual([]); // nothing was skipped
  expect(library.get(app.utopia.id)).toEqual(app);
};
const signed = (p: UtopiaPackage) => sign(p, key);
const timed = [{ run: "daily", every: "day", at: "08:00" }] as UtopiaPackage["utopia"]["schedule"];
const NEW: Meta = { permissions: ["share", "ai", "web", "flows"], hosts: ["new.example.org"], uses: ["lender/notes", "data.filter"], shares: ["notes"], schedule: timed };
const OPEN = ["permissions:ai", "permissions:web", "permissions:flows", "hosts:new.example.org", "uses:lender/notes", "uses:data.filter", "shares:notes", `schedule:${JSON.stringify(timed![0])}`];
const wait = () => new Promise((r) => setTimeout(r, 60)); // the question comes a few turns after the tap
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 120))));
const start = async (id = "trial") => { const r = renderHook(() => useApp(id)); await settle(); return r.result; };
const text = () => JSON.stringify([...disk]);
/** The app as the last version left it, with a row of the person's; then this build's own newer file. */
async function updated(more: Meta = NEW) {
  library.install(signed(make("trial", "old"))); library.grant("trial"); library.save("trial", { notes: [{ id: "1", title: "mine" }] } as never);
  shipped = [signed(make("trial", "new", more))];
  const app = await start();
  expect(library.get("trial")!.description, "the update is in").toBe("new");
  return app;
}
const net = vi.fn(async () => new Response(JSON.stringify({ ok: 1 }), { headers: { "content-type": "application/json" } }));

beforeEach(() => { disk.clear(); shipped = []; starters = []; asked.mockClear(); net.mockClear(); vi.stubGlobal("fetch", net); });
afterEach(() => { answer(); cleanup(); });

describe("an update that asks for more, built into Utopia", () => {
  it("is taken, opens at once with the data, keeps what was allowed and switches nothing new on", async () => {
    const app = await updated();
    expect(library.get("trial")!.description).toBe("new");
    expect(app.current.runtime?.pkg.description).toBe("new");
    expect(library.data("trial")).toMatchObject({ notes: [{ id: "1", title: "mine" }] });
    expect(library.openAsks("trial")).toEqual(OPEN);
    expect(library.mayUse("trial")!.utopia).toMatchObject({ permissions: ["share"], hosts: [], uses: [], shares: [], schedule: [] });
    expect(app.current.runtime!.pkg.utopia).toMatchObject({ permissions: ["share"], hosts: [] });
    expect(question()).toBeUndefined(); // no pop-up at the start
  });
  it("two updates before any answer, and one in between that was partly answered: every question is still a question", async () => {
    await updated(); library.allowOne("trial", "permissions:ai"); cleanup();
    shipped = [signed(make("trial", "third", NEW))]; await start(); cleanup();
    expect(library.get("trial")!.description).toBe("third");
    shipped = [signed(make("trial", "fourth", { ...NEW, permissions: [...NEW.permissions!, "camera"] }))];
    const app = await start();
    expect(app.current.runtime?.pkg.description).toBe("fourth");
    expect(library.openAsks("trial")).toEqual([...OPEN.slice(1, 3), "permissions:camera", ...OPEN.slice(3)]);
  });
  it("AI: off until the yes, on the screen and in a run without it; the yes counts for that tap", async () => {
    const app = await updated();
    expect((await runHeadless("trial", "think")).ok).toBe(false);
    let done: Promise<unknown>;
    await act(async () => { done = app.current.runtime!.call("think"); await wait(); });
    expect(question()).toMatchObject({ id: "trial", things: ["permissions:ai"] });
    expect(asked).not.toHaveBeenCalled();
    await act(async () => { library.allowOne("trial", "permissions:ai"); answer(true); await done; });
    expect(asked).toHaveBeenCalledTimes(1);
    expect(app.current.runtime!.data).toMatchObject({ said: "an answer" });
    expect(library.openAsks("trial")).toEqual(OPEN.slice(1));
    expect((await runHeadless("trial", "think")).ok).toBe(true);
  });
  it("a new web address: nothing goes out before the yes, for the screen's pictures too; after it the screen has the host without starting over", async () => {
    const app = await updated(), { gen, runtime } = app.current;
    expect((await runHeadless("trial", "look")).ok).toBe(false);
    await act(async () => { const go = runtime!.call("look"); await wait(); answer(false); await go; });
    expect(net).not.toHaveBeenCalled();
    expect(library.saidNo("trial")).toEqual(["permissions:web", "hosts:new.example.org"]);
    await act(async () => void (await runtime!.call("look"))); // a remembered no: told where to switch it on, not asked again
    expect(question()).toBeUndefined();
    expect(net).not.toHaveBeenCalled();
    await act(async () => { library.allowOne("trial", "permissions:web"); library.allowOne("trial", "hosts:new.example.org"); tell(); });
    expect(app.current).toMatchObject({ gen, runtime });
    expect(runtime!.pkg.utopia.hosts).toEqual(["new.example.org"]);
    await act(async () => void (await runtime!.call("look")));
    expect(net).toHaveBeenCalledTimes(1);
  });
  it("a workflow's view of the other apps stays shut until the yes", async () => {
    const app = await updated(), of = () => Object.keys((app.current.runtime!.data as { $apps?: object }).$apps ?? {});
    expect(of()).not.toContain("$targets");
    await act(async () => { library.allowOne("trial", "permissions:flows"); tell(); });
    expect(of()).toContain("$targets");
  });
  it("a schedule doesn't run before the yes, and then only from there on", async () => {
    await updated();
    const day = 864e5, t = Date.now();
    await runDue(t); expect(await runDue(t + 2 * day)).toBe(0);
    expect(library.data("trial")).not.toMatchObject({ ran: 1 });
    library.allowOne("trial", OPEN.at(-1)!);
    await runDue(t + 2 * day); expect(await runDue(t + 4 * day)).toBe(1);
  });
  it("reading another app, a tool and lending a list: off, asked by the step that reads, the rest of the action goes on after a no", async () => {
    library.install(make("lender", "l", { shares: ["notes"] })); library.grant("lender"); library.save("lender", { notes: [{ id: "x" }] } as never);
    library.install(make("reader", "r", { uses: ["trial/notes"] })); library.grant("reader");
    const app = await updated(), rt = app.current.runtime!;
    expect(channel("trial").linked()).toEqual({}); expect(channel("reader").linked()).toEqual({});
    expect(mayCall("trial", "data.filter")).toBeTruthy();
    await act(async () => void (await rt.call("plain"))); expect(question()).toBeUndefined();
    await act(async () => { const go = rt.call("bring"); await wait(); expect(question()?.things).toEqual(["uses:lender/notes"]); library.allowOne("trial", "uses:lender/notes"); answer(true); await go; });
    expect(rt.data).toMatchObject({ brought: [{ id: "x" }] });
    library.allowOne("trial", "shares:notes"); expect(channel("reader").linked()).toMatchObject({ trial: { notes: [{ id: "1" }] } });
  });
  it("Not now to Unlock is asked again at the next tap: nobody is shut out of their own app", async () => {
    await updated({ permissions: ["share", "biometrics", "ai"] });
    const { mayNow } = await import("@utopia/device/askFirst");
    for (let i = 0; i < 2; i++) { const go = mayNow("trial", ["permissions:biometrics"]); await settle(); expect(question()).toBeTruthy(); answer(false); expect(await go).toContain("may not use"); }
  });
  it("ten syncs change nothing in the open app", async () => {
    const app = await updated(), { gen, runtime } = app.current;
    for (let i = 0; i < 10; i++) await act(async () => tell());
    expect(app.current).toMatchObject({ gen, runtime });
  });
});

describe("what is off stays off, and only the whole file travels", () => {
  it("a switch turned off before stays off; the yes to the very thing turns it on", async () => {
    library.install(signed(make("trial", "old"))); perms.allow("trial", "share", false); perms.allow("trial", "ai", false);
    await updated();
    expect(perms.isDenied("trial", "share")).toBe(true);
    library.allowOne("trial", "permissions:ai");
    expect([perms.isDenied("trial", "ai"), perms.isDenied("trial", "share")]).toEqual([false, true]);
  });
  it("set aside, removed and put back, replaced: the questions stay open", async () => {
    await updated(); cleanup();
    library.remove("trial"); library.untrash(library.trash()[0]!.at);
    expect(library.openAsks("trial")).toEqual(OPEN);
    setAside("trial");
    expect([library.granted("trial-2"), library.openAsks("trial-2")]).toEqual([true, OPEN]);
    library.install(make("heir", "h", { ...NEW, replaces: ["trial-2"] } as Meta), undefined, true);
    expect(library.granted("heir")).toBe(false);
  });
  it("the narrowed copy is in no store, sync, share or backup, and the signature still fits what is stored", async () => {
    await updated();
    expect(library.get("trial")).toEqual(shipped[0]);
    const snap = library.snapshot() as unknown as { apps: Record<string, UtopiaPackage> };
    expect(snap.apps.trial).toEqual(shipped[0]);
    expect(JSON.stringify(snap)).not.toContain("utopia:had");
    expect(JSON.stringify(snap)).not.toContain("notnow");
    library.keep("trial", "x"); setAside("trial");
    expect(library.get("trial-2")!.utopia).toMatchObject(NEW);
    expect(text()).not.toContain('\\"permissions\\":[\\"share\\"],\\"hosts\\":[]');
  });
  it("a yes here is no yes on another device", async () => {
    await updated(); library.allowOne("trial", "permissions:ai");
    const snap = library.snapshot(); cleanup(); disk.clear();
    library.install(signed(make("trial", "old"))); library.grant("trial");
    arrives(snap, shipped[0]!);
    expect(library.granted("trial")).toBe(false); // asked there, as before
    await start();
    expect(library.openAsks("trial")).toEqual(OPEN);
  });
  it("a copy from anywhere else gets nothing: another file under the same name, or one that claims this build's revision", async () => {
    const mine = signed(make("trial", "new", NEW));
    library.install(signed(make("trial", "old"))); library.grant("trial");
    library.install(signed({ ...make("trial", "elsewhere", NEW), utopia: { ...make("trial", "", NEW).utopia, rev: mine.utopia.rev ?? "abc" } }));
    expect(library.hold("trial", [mine])).toBe(false);
    expect([library.granted("trial"), library.openAsks("trial")]).toEqual([false, []]);
    expect(library.addedAsks("trial")).not.toBeNull();
  });
  it("the assistant's or the home menu's Allow on an app that runs already doesn't answer what is open", async () => {
    await updated();
    const { COMMANDS } = (await import("../src/shell/commands")) as unknown as { COMMANDS: { id: string; run: (p: object) => unknown }[] };
    await COMMANDS.find((c) => c.id === "allow_app")!.run({ app: "trial" });
    expect(library.openAsks("trial")).toEqual(OPEN);
  });
});

it("an unsigned starter (Money): the start puts it in and it opens with its data; reading the two other apps stays off", async () => {
  library.install(make("trial", "old")); library.grant("trial"); library.save("trial", { notes: [{ id: "1" }] } as never);
  starters = [make("trial", "new", { uses: ["lender/notes"] })];
  library.install(starters[0]!); library.hold("trial", starters); // src/app/_layout.tsx, each start
  const app = await start();
  expect(app.current.runtime?.data).toMatchObject({ notes: [{ id: "1" }] });
  expect(library.openAsks("trial")).toEqual(["uses:lender/notes"]);
});

it("a starter that lost its yes on 2.8.7, because a sync brought the newer file first, opens on 2.8.8 with its data and everything off; one never opened here still asks first", async () => {
  const { offerMissing } = await import("@utopia/runtime/startersKept");
  starters = [make("trial", "new", { uses: ["lender/notes"] }), make("fresh", "new")];
  starters.forEach((p) => library.install(p)); library.save("trial", { notes: [{ id: "1" }] } as never); library.opened("trial"); // as 2.8.7 left it: the new file, the data, no yes and no note of one
  expect([library.granted("trial"), library.waits("trial")]).toEqual([false, false]);
  offerMissing(starters, false); // the first start of 2.8.8
  const app = await start();
  expect(app.current.runtime?.data).toMatchObject({ notes: [{ id: "1" }] });
  expect(library.mayUse("trial")!.utopia).toMatchObject({ permissions: [], uses: [] });
  expect(library.granted("fresh")).toBe(false);
  library.revoke("trial"); offerMissing(starters, false);
  expect(library.granted("trial")).toBe(false); // the person's own no is not undone at the next start
});
it("on 2.8.8 a sync that brings a starter this build doesn't have yet leaves it waiting; the build that ships it gives the earlier yes back", async () => {
  library.install(make("trial", "old")); library.grant("trial"); library.save("trial", { notes: [{ id: "1" }] } as never);
  const next = make("trial", "new", { uses: ["lender/notes"] }), snap = library.snapshot() as never as { apps: Record<string, UtopiaPackage> };
  arrives(snap, next);
  expect([library.granted("trial"), library.addedAsks("trial")]).toEqual([false, null]); // asks for everything, as today
  starters = [next]; library.hold("trial", starters);
  expect(library.openAsks("trial")).toEqual(["uses:lender/notes"]); // the earlier yes counts again
  expect((await start()).current.runtime?.data).toMatchObject({ notes: [{ id: "1" }] });
});

it("the yes to one app doesn't pass to a publisher's other app under the same id, however it is opened", async () => { // ATTACK4
  const ASKS = { permissions: ["share", "camera"] } as Meta, theirs = signed(make("trial", "a publisher's other app", ASKS));
  library.install(make("trial", "my own", ASKS)); library.grant("trial");
  const snap = library.snapshot() as never as { apps: Record<string, UtopiaPackage> };
  shipped = [theirs]; arrives(snap, theirs);
  expect(library.granted("trial")).toBe(false);
  for (const _ of [0, 1]) { const app = await start(); expect([app.current.runtime, library.granted("trial"), library.addedAsks("trial")]).toEqual([null, false, null]); cleanup(); } // asks for everything
});
it.each([
  ["a built-in file that a publisher has signed here", signed(make("trial", "new", { uses: ["lender/notes"] }))],
  ["a copy the person changed, on no list of shipped files", make("trial", "changed by hand", { uses: ["lender/notes"] })],
])("%s gets nothing from the earlier yes", async (_, file) => {
  library.install(make("trial", "old")); library.grant("trial");
  const snap = library.snapshot() as never as { apps: Record<string, UtopiaPackage> };
  arrives(snap, file);
  starters = [make("trial", "new", { uses: ["lender/notes"] })]; shipped = [file];
  expect([library.hold("trial", starters), library.hold("trial", [file]), library.hold("trial", starters, true)]).toEqual([false, false, false]);
  await start();
  expect([library.granted("trial"), library.addedAsks("trial")]).toEqual([false, null]);
});
it("a sync that comes before this build's starters are loaded doesn't cost the yes", async () => {
  library.install(make("trial", "old")); library.grant("trial");
  const next = make("trial", "new", { uses: ["lender/notes"] }), snap = library.snapshot() as never as { apps: Record<string, UtopiaPackage> };
  starters = []; arrives(snap, next); // not loaded yet
  starters = [next]; library.hold("trial", starters);
  expect([library.granted("trial"), library.openAsks("trial"), library.mayUse("trial")!.utopia.permissions]).toEqual([true, ["uses:lender/notes"], ["share"]]);
});
it("another app that came by sync under the name gets nothing from the earlier yes", () => {
  library.install(make("trial", "old")); library.grant("trial");
  const snap = library.snapshot() as never as { apps: Record<string, UtopiaPackage> };
  arrives(snap, make("trial", "someone else's"));
  expect([library.hold("trial", [make("trial", "new")]), library.granted("trial"), library.addedAsks("trial")]).toEqual([false, false, null]);
});
describe("a backup put back brings an older built-in app", () => {
  const IDS = ["notes", "money", "business-card", "habits", "food", "my-day"];
  const of287 = (id: string) => parsePackage(JSON.parse(execFileSync("git", ["show", `v2.8.7:apps/${id}.utopia.json`], { encoding: "utf8", maxBuffer: 1 << 26 }))), today = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
  const backup = (...apps: UtopiaPackage[]) => JSON.stringify({ utopia: "backup", v: 1, at: 1, order: apps.map((p) => p.utopia.id), apps: fileApps(Object.fromEntries(apps.map((p) => [p.utopia.id, p]))), data: Object.fromEntries(apps.map((p) => [p.utopia.id, { note287: "from the backup" }])), grants: Object.fromEntries(apps.map((p) => [p.utopia.id, true])), folders: [], pinned: [] });
  /** Utopia starts, as src/app/_layout.tsx has it. */
  const starts = async () => {
    const { asKept, noteKept, offerMissing } = await import("@utopia/runtime/startersKept");
    for (const p of asKept(starters)) { const have = library.get(p.utopia.id); if (have && rev(have) !== rev(p) && !library.signer(p.utopia.id)) library.install(p); if (have) library.hold(p.utopia.id, starters); }
    noteKept(starters); offerMissing(starters, false);
  };
  /** A device on this version that was given its built-in apps, with a yes to all of each. */
  const has = async (...ids: string[]) => { starters = ids.map(today); starters.forEach((p) => library.install(p)); await starts(); for (const id of ids) { library.revoke(id); library.grant(id); expect(library.openAsks(id)).toEqual([]); } };
  const current = (id: string) => rev(library.get(id)!) === rev(starters.find((p) => p.utopia.id === id)!);

  it("a release with a changed built-in app doesn't install it over a copy the person edited; an unedited one still updates", async () => {
    await has("habits", "money");
    library.install({ ...today("habits"), name: "My own" });
    await starts();
    starters = starters.map((p) => ({ ...p, description: "from the next release" }));
    await starts();
    expect(library.get("habits")!.name).toBe("My own");
    expect(library.get("money")!.description).toBe("from the next release");
  });
  it("an unedited copy an earlier release left, with no note of what was brought, takes this build's", async () => {
    starters = [today("habits")]; library.install(of287("habits")); await starts();
    expect(current("habits")).toBe(true);
  });
  it("all six of a 2.8.7 backup with Replace: after a start each is in its current form with the backup's data", async () => {
    await has(...IDS);
    restoreBackup(parseBackup(backup(...IDS.map(of287))), "replace"); await starts();
    expect(IDS.filter((id) => !current(id))).toEqual([]);
    for (const id of IDS) expect(library.data(id), id).toMatchObject({ note287: "from the backup" });
  });
  it("Money then opens at once, and what is new asks once", async () => {
    await has("money");
    restoreBackup(parseBackup(backup(of287("money"))), "replace"); await starts();
    const app = await start("money");
    expect(app.current.runtime?.data).toMatchObject({ note287: "from the backup" });
    const open = library.openAsks("money");
    expect(open.length).toBeGreaterThan(0);
    for (const t of open) library.allowOne("money", t);
    await starts();
    expect([library.granted("money"), library.openAsks("money")]).toEqual([true, []]); // not asked again
  });
  it("on a device that never said yes to it, Money comes in its current form and asks before it opens", async () => {
    starters = [today("money")]; library.install(starters[0]!); await starts();
    restoreBackup(parseBackup(backup(of287("money"))), "replace"); await starts();
    expect([current("money"), library.granted("money")]).toEqual([true, false]);
    expect(library.data("money")).toMatchObject({ note287: "from the backup" });
  });
  it.each(["merge", "one app"])("the same when the app was gone and comes back by %s", async (how) => {
    await has("money"); library.remove("money");
    const b = parseBackup(backup(of287("money")));
    if (how === "merge") restoreBackup(b, "merge"); else restoreApp(b, "money");
    await starts();
    expect(current("money")).toBe(true);
    expect(library.data("money")).toMatchObject({ note287: "from the backup" });
  });
  it.each(["money", "habits"])("%s as the person changed it on 2.8.7 stays as they made it and opens at once with its data; everything it asks for is off until they say so", async (id) => {
    await has(id);
    const mine = { ...of287(id), name: "My own" } as UtopiaPackage;
    restoreBackup(parseBackup(backup(mine)), "replace");
    for (const _ of [0, 1, 2]) {
      const app = await start(id); // before a start, and after each
      expect(app.current.runtime?.data).toMatchObject({ note287: "from the backup" });
      expect([library.get(id)!.name, library.mayUse(id)!.utopia.permissions ?? []]).toEqual(["My own", []]);
      cleanup(); await starts();
    }
    for (const t of library.openAsks(id)) library.allowOne(id, t);
    await starts();
    expect([library.get(id)!.name, library.granted(id), library.openAsks(id)]).toEqual(["My own", true, []]); // asked once
  });
  it("Utopia's own older copy opens right after Replace too, with everything off; the next start brings today's and the earlier yes", async () => {
    await has("habits", "money");
    restoreBackup(parseBackup(backup(of287("habits"), of287("money"))), "replace");
    for (const id of ["habits", "money"]) { expect((await start(id)).current.runtime?.data).toMatchObject({ note287: "from the backup" }); expect(library.mayUse(id)!.utopia.permissions ?? []).toEqual([]); cleanup(); }
    const asked287 = of287("habits").utopia.permissions ?? [];
    await starts();
    expect([current("habits"), current("money")]).toEqual([true, true]);
    expect(library.openAsks("habits").filter((t) => asked287.includes(t.slice("permissions:".length) as never))).toEqual([]);
  });
  it("one the person changed on this version stays too, from a backup of this version", async () => {
    await has("money");
    library.install({ ...library.get("money")!, name: "My own" } as UtopiaPackage); await starts();
    const text = backupText();
    library.install(starters[0]!);
    restoreBackup(parseBackup(text), "replace"); await starts(); await starts();
    expect(library.get("money")!.name).toBe("My own");
  });
  it("a changed copy goes when the data here is already in the newer form, and is in History then", async () => {
    await has("money");
    library.save("money", { ...library.data("money"), $version: 3 } as never);
    library.install({ ...of287("money"), name: "My own" } as UtopiaPackage); await starts();
    expect(current("money")).toBe(true);
    expect(library.history("money").map((h) => h.pkg?.name)).toContain("My own");
  });
  it("a changed copy that lost its data number stays, also over data that has one", async () => {
    await has("money");
    library.save("money", { ...library.data("money"), $version: 3 } as never);
    const now = library.get("money")!;
    library.install({ ...now, name: "My own", utopia: { ...now.utopia, dataVersion: undefined, migrations: undefined, rev: undefined } } as UtopiaPackage); await starts(); await starts();
    expect(library.get("money")!.name).toBe("My own");
  });
  it("packages/runtime/shippedBefore.json holds every built-in file an earlier release shipped (run: npx tsx scripts/shipped-before.mts)", async () => {
    const { shippedBefore } = (await import("../scripts/shipped-before.mts" as string)) as { shippedBefore: () => Record<string, string[]> };
    expect((await import("../packages/runtime/shippedBefore.json")).default, "npx tsx scripts/shipped-before.mts").toEqual(shippedBefore());
  });
});
it("Food: a step that reads another app's list asks for it, whichever way the file names it (`uses` or `reads`)", async () => {
  const { readsOpen } = await import("@utopia/runtime/openAsks"), food = parsePackage(JSON.parse(readFileSync("apps/food.utopia.json", "utf8")));
  library.install(food); library.opened("food"); library.hold("food", [food], true);
  const open = library.openAsks("food"), steps = Object.values(food.utopia.actions!).filter((a) => JSON.stringify(a).includes("/$apps/nutri-recipe-box/recipes"));
  expect(open).toEqual(expect.arrayContaining(["reads:nutri-recipe-box.recipes", "reads:grocery-run.items"]));
  expect(steps.length).toBeGreaterThan(0);
  for (const ops of steps) { expect(readsOpen(ops, food.utopia.actions, open, () => true)).toContain("reads:nutri-recipe-box.recipes"); expect(readsOpen(ops, food.utopia.actions, open, () => false)).toEqual([]); }
});
it("a moved follow-up: the old day's reminder goes, and the right one is asked for on the screen, or said in the inbox", async () => {
  const { followEntries, followed } = await import("@utopia/native/follow"), { reminders } = await import("@utopia/native/reminders"), { setHere } = await import("@utopia/ai/here");
  vi.stubGlobal("Notification", class { static permission = "granted"; static requestPermission = async () => "granted"; close() { /* */ } });
  const card = parsePackage(JSON.parse(readFileSync("apps/business-card.utopia.json", "utf8"))), day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const stop = followEntries(), row = { id: "a", name: "Asha", remind: true }, mine = () => reminders().filter((r) => r.app === "business-card");
  const settled = async () => { await followed(); await settle(); await followed(); };
  library.install(card); library.grant("business-card"); library.save("business-card", { cards: [{ ...row, follow: day(3) }] } as never); await settled();
  const [was] = mine(); expect(was).toBeTruthy();
  disk.delete("utopia:grant:business-card"); library.opened("business-card"); library.hold("business-card", [card], true); // the yes was lost
  library.save("business-card", { cards: [{ ...row, follow: day(3) }], other: 1 } as never); await settled();
  expect([mine().map((r) => r.at), question()]).toEqual([[was!.at], undefined]); // nothing moved: it goes on ringing, nobody is asked
  library.save("business-card", { cards: [{ ...row, follow: day(10) }] } as never); await settled(); // not on the screen
  expect(mine()).toEqual([]);
  expect(library.inbox().filter((n) => n.key === "business-card/reminder")).toHaveLength(1);
  setHere(() => ({ path: "/app/business-card", app: "business-card" }) as never);
  library.save("business-card", { cards: [{ ...row, follow: day(11) }] } as never); await settled();
  expect(question()?.things).toEqual(["permissions:notify"]);
  library.allowOne("business-card", "permissions:notify"); answer(true); await settled();
  expect(mine()).toHaveLength(1);
  if (typeof stop === "function") (stop as () => void)();
});
it("a workflow the person switched on keeps running; a step that needs AI, a web address or another app's data stops there and says why", async () => {
  library.install(make("lender", "l", { shares: ["notes"] }));
  await updated(); library.setFlows("trial", true);
  const { run } = await import("@utopia/runtime/capabilities"), step = (a: string) => run({ cap: `trial.${a}`, args: {}, caller: { kind: "flow", id: "f" } });
  expect(await step("plain")).toMatchObject({ ok: true });
  for (const [a, why] of [["think", "AI"], ["look", "web"], ["bring", "lender/notes"]] as const) { const r = await step(a); expect(r.ok, a).toBe(false); expect(r.text, a).toContain(why); }
  expect([asked.mock.calls.length, net.mock.calls.length]).toEqual([0, 0]);
});

it("no reader takes an app's rights from the whole file: they go through library.mayUse or library.narrow", async () => {
  const { execFileSync } = await import("node:child_process");
  const hits = execFileSync("git", ["grep", "-nE", "library\\.get\\([^)]*\\)[!?]*\\.utopia\\.(permissions|hosts|uses|reads|writes|subscribes|shares|schedule|connectors)", "--", "src", "packages/*.ts", "packages/*.tsx"], { encoding: "utf8" }).trim().split("\n").map((l) => l.split(":")[0]);
  expect(hits.sort()).toEqual(["packages/sync/channel.ts", "src/shell/sys/publish.ts"]); // an outside caller may not write over a list, asked for or allowed; the lists offered for publishing
});
