// @vitest-environment jsdom
// System screens that lost or gave away something on one tap (analysis SHELL1), each driven through its app's own events.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const copied: string[] = [];
let refused = false; // the browser says no to a copy: it answers false, it doesn't throw
vi.doMock("expo-clipboard", () => ({ setStringAsync: async (s: string) => (refused ? false : void copied.push(s)) }));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
vi.doMock("idb-keyval", async (real) => ({ ...(await real<object>()), del: async () => undefined }));
const said: string[] = [];
vi.doMock("@utopia/core/ui", () => ({ toast: (m: string) => said.push(m) }));
let shared = "shared"; // what the share sheet answers
vi.doMock("@utopia/sync/browser", async (real) => ({ ...(await real<object>()), giveFile: async () => shared }));
vi.doMock("@utopia/runtime/oauth", () => ({ signIn: vi.fn(), redirectUri: () => "" }));
(await import("@utopia/util/toast")).subscribe((x) => x && said.push(x.msg)); // core/ui hands on this channel; packages below it speak here
const { removed } = await import("../src/shell/sys/removed");
const { library } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { AppRuntime } = await import("@utopia/runtime/runtime");

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
/** A headless system app: events run its ops, as SysApp does. */
const open = (sys: typeof removed, route: Record<string, string> = {}) => {
  const rt = new AppRuntime(parsePackage(sys.app, true), undefined, {
    sys: () => sys.mount!(route),
    native: async (kind, args) => { try { return await sys.run!(kind.slice(4), (args ?? {}) as Record<string, unknown>, route); } finally { rt.relink(); } },
  });
  return { rt, press: (name: string, context: Record<string, unknown> = {}) => rt.onAction({ action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context } } as never) };
};

beforeEach(() => (localStorage.clear(), (said.length = 0), (shared = "shared"), library.ids().forEach(library.remove), library.emptyTrash()));

describe("removed apps", () => {
  it("SHELL1-1: deleting them for good asks first", async () => {
    library.install(load("habits"));
    library.remove("habits");
    const a = open(removed);
    await a.press("empty");
    expect(library.trash()).toHaveLength(1);
    await a.press("cancel");
    await a.press("empty");
    await a.press("confirm");
    expect(library.trash()).toHaveLength(0);
  });
});

describe("a closed share sheet", () => {
  it("SHELL1-7: Back up, then remove everything keeps every app when no file was saved, and asks before removing", async () => {
    const { privacy } = await import("../src/shell/sys/privacy");
    library.install(load("habits"));
    const a = open(privacy);
    shared = "cancelled";
    await a.press("deleteMine");
    expect(library.ids()).toEqual(["habits"]);
    expect(a.rt.data.ask).toBeFalsy();
    shared = "shared";
    await a.press("deleteMine");
    expect(library.ids()).toEqual(["habits"]); // a phone's sheet never says: the person does
    await a.press("confirm");
    expect(library.ids()).toEqual([]);
  });

  it("SHELL1-8: a closed share sheet is not recorded as a backup", async () => {
    const { backupNow, plan } = await import("@utopia/device/backups");
    library.install(load("habits"));
    shared = "cancelled";
    await expect(backupNow()).rejects.toThrow(/no new backup/);
    expect(plan().last).toBeUndefined();
    shared = "shared";
    await backupNow();
    expect(plan().last).toBeTruthy();
  });
});

describe("a ninth skill", () => {
  const skill = (i: number) => ({ name: `skill-${i}`, description: "d", body: "b" });
  const eight = [1, 2, 3, 4, 5, 6, 7, 8];
  it("SHELL1-2: an app's ninth skill is refused, not dropped; the same name still replaces", async () => {
    const { appsettings } = await import("../src/shell/sys/appsettings"), { ownLayer } = await import("@utopia/ai/layers");
    library.install(load("habits"));
    const add = async (i: number, body = "b") => appsettings.run!("appsettings.skillAdd", { ...skill(i), body }, { id: "habits" });
    for (const i of eight) await add(i);
    await expect(add(9)).rejects.toThrow(/8 skills/);
    await add(3, "new");
    expect(ownLayer("habits").skills!.map((k) => k.name).sort()).toEqual(eight.map((i) => `skill-${i}`));
  });
  it("SHELL1-2: your own ninth skill is refused, and the oldest stays; a name that would be dropped is refused too", async () => {
    const { ai } = await import("../src/shell/sys/ai"), { userLayer } = await import("@utopia/ai/layers");
    const add = async (a: object) => ai.run!("ai.skillAdd", a as never);
    for (const i of eight) await add(skill(i));
    await expect(add(skill(9))).rejects.toThrow(/8 skills/);
    await expect(add({ name: "Not A Name", body: "b" })).rejects.toThrow(/dashes/);
    expect(userLayer().skills![0].name).toBe("skill-1");
    expect(userLayer().skills).toHaveLength(8);
  });
});

describe("the assistant's limits", () => {
  it("a limit that isn't a number is refused, never saved as no limit; one written as people write it counts", async () => {
    const { ai } = await import("../src/shell/sys/ai"), { readConfig } = await import("@utopia/runtime/appsettingsConfig");
    const save = async (calls: string, cost: string) => ai.run!("ai.agent", { calls, cost, unattended: "" });
    await save("20", "$5");
    expect(readConfig("agent")).toMatchObject({ callsPerDay: 20, monthlyCost: 5 });
    for (const [calls, cost] of [["twenty", "5"], ["20", "five"], ["-1", "5"]] as const) await expect(save(calls, cost)).rejects.toThrow("Enter a number");
    expect(readConfig("agent")).toMatchObject({ callsPerDay: 20, monthlyCost: 5 });
    await save("", "");
    expect(readConfig("agent.callsPerDay")).toBeUndefined();
  });
  it("an agent with a limit that isn't a number isn't made without one, and 0 is a limit", async () => {
    const { workspaces: screen } = await import("../src/shell/sys/workspaces"), { agents, workspaces } = await import("@utopia/runtime/perms");
    const add = async (calls: string) => screen.run!("agents.add", { workspace: "team", name: "Weekly", grants: "notes.*", calls });
    workspaces.set({ id: "team", owner: "me", groups: {}, people: {}, devices: {}, name: "Team" });
    await expect(add("20 calls?")).rejects.toThrow("Enter a number");
    expect(agents.of("team")).toEqual([]);
    await add("0"); await add("");
    expect(agents.of("team").map((a) => a.budget?.callsPerDay).sort()).toEqual([0, undefined]);
  });
});

it("a copy the browser refuses says so: an agent's token, shown once, is never said to be copied", async () => {
  const { workspaces: screen } = await import("../src/shell/sys/workspaces"), { workspaces } = await import("@utopia/runtime/perms"), { current, toast } = await import("@utopia/util/toast");
  workspaces.set({ id: "team", owner: "me", groups: {}, people: {}, devices: {}, name: "Team" });
  await screen.run!("agents.add", { workspace: "team", name: "Weekly", grants: "notes.*", calls: "" });
  toast(""); said.length = 0; refused = true;
  try { await expect(screen.run!("agents.copy", {})).rejects.toThrow("Couldn't copy that"); } finally { refused = false; }
  expect([current(), said]).toEqual([null, []]);
  await screen.run!("agents.copy", {});
  expect(current()?.msg).toBe("Token copied");
});

it("a second tap on Restore, after the first brought the backup back, does nothing", async () => {
  const { backup } = await import("../src/shell/sys/backup");
  said.length = 0;
  for (const op of ["restore", "putback"]) await backup.run!(`backup.${op}`, { how: "merge" });
  expect(said).toEqual([]);
});

it("why something failed is read in the person's language, not in English", async () => {
  const { ai } = await import("../src/shell/sys/ai"), { setLang } = await import("../src/shell/strings"), { w } = await import("../src/shell/strings/localize"), { loadWords } = await import("../src/shell/strings/tables"), { hook } = await import("@utopia/util/say"), was = hook.w;
  await loadWords("de"); setLang("de"); hook.w = w; // as app/_layout.tsx does at start
  try {
    const toasts: string[] = [], rt = new AppRuntime(parsePackage(ai.app, true), undefined, { sys: () => ai.state!() as never, toast: (m) => void toasts.push(m), native: async (kind, args) => ai.run!(kind.slice(4), args as Record<string, unknown>) });
    rt.pkg.utopia.actions!.typed = [{ native: "sys.ai.agent", args: { calls: "zwanzig", cost: "", unattended: "" } }];
    await rt.onAction({ action: { name: "typed", surfaceId: "home", sourceComponentId: "x", timestamp: "", context: {} } } as never);
    expect(toasts).toEqual(["Gib eine Zahl ein"]);
  } finally { setLang(null); hook.w = was; }
});

it("the one box finds a setting by its name in the person's language", async () => {
  const { settingsHits } = await import("../src/shell/sys/sections"), { setLang } = await import("../src/shell/strings"), { loadWords } = await import("../src/shell/strings/tables");
  await loadWords("de"); setLang("de");
  try {
    expect(settingsHits("Sprache").map((h) => h.label)).toContain("Sprache");
    expect(settingsHits("language").map((h) => h.label)).toContain("Sprache"); // the English word still finds it
  } finally { setLang(null); }
});

it("notes for the assistant that are too long are refused, so their end isn't lost: your own, an app's, and a skill's guide", async () => {
  const { ai } = await import("../src/shell/sys/ai"), { appsettings } = await import("../src/shell/sys/appsettings"), { ownLayer, userLayer } = await import("@utopia/ai/layers");
  library.install(load("habits"));
  const long = "x".repeat(4001), skill = (body: string) => ({ name: "one", description: "d", body }), at = { id: "habits" };
  for (const go of [(t: string) => ai.run!("ai.notes", { prompt: t } as never), (t: string) => ai.run!("ai.skillAdd", skill(t) as never), (t: string) => appsettings.run!("appsettings.notes", { prompt: t }, at), (t: string) => appsettings.run!("appsettings.skillAdd", skill(t), at)]) {
    await go("kept"); await expect((async () => go(long))()).rejects.toThrow(/4000 characters/); await go(long.slice(1));
  }
  for (const l of [userLayer(), ownLayer("habits")]) expect([l.prompt?.length, l.skills?.find((k) => k.name === "one")?.body.length]).toEqual([4000, 4000]);
});

describe("the WebDAV field", () => {
  const login = { url: "https://nas.example/dav/", user: "ann", pass: "p#w?1" };
  const saved = async () => (await import("@utopia/net/secrets")).secret("dav");
  const set = async (v: object) => (await import("@utopia/net/secrets")).setSecret("dav", JSON.stringify(v));
  const dav = async (url: string) => (await import("../src/shell/sys/storage")).storage.run!("storage.dav", { url });
  beforeEach(() => vi.stubGlobal("fetch", async () => { throw new Error("offline"); }));

  it("SHELL1-5: the field opens on the address alone, and pressing the button on it keeps the password", async () => {
    await set(login);
    const { storage } = await import("../src/shell/sys/storage");
    const field = (storage.app as { messages: { createSurface: { dataModel: { dav: string } } }[] }).messages[0].createSurface.dataModel.dav;
    expect(field).toBe(login.url);
    await dav(field);
    expect(JSON.parse(await saved())).toEqual(login);
  });
  it("a server set up after a folder: the folder's name goes, so the screen names what is in use", async () => {
    await set({});
    localStorage.setItem("utopia:folderName", "Holiday");
    await dav(login.url);
    expect(localStorage.getItem("utopia:folderName")).toBeNull();
    expect(JSON.stringify((await import("../src/shell/sys/storage")).storage.mount!({}))).not.toContain("Holiday");
  });
  it("SHELL1-6: an address that does not parse, or an empty field over a connector, erases nothing", async () => {
    await set(login);
    await dav("nas.local/x");
    expect(JSON.parse(await saved())).toEqual(login);
    await dav("");
    expect(await saved()).toBe("");
    const conn = { url: "https://s3.example/", user: "", pass: "k", connector: { id: "x" } };
    await set(conn);
    await dav("");
    expect(JSON.parse(await saved())).toEqual(conn);
  });
});

describe("a change request for a locked app", () => {
  it("SHELL1-10: Accept leaves it open instead of declining it", async () => {
    const { requests, addRequest } = await import("../src/shell/sys/requests"), { makeRequests } = await import("@utopia/sync/requests");
    library.install(load("habits"));
    addRequest({ id: "r1", app: "habits", record: "a", from: "Bo", at: 1, base: {}, change: { name: "x" }, status: "open" } as never);
    const shut = vi.spyOn(library, "data").mockReturnValue({ $locked: true } as never);
    const out = (await requests.run!("requests.accept", { id: "r1" })) as { msg: string }[];
    shut.mockRestore();
    expect(out[0].msg).toMatch(/Unlock/);
    expect(makeRequests(localStorage).list()[0].status).toBe("open");
  });
});

describe("the doctor's fixes", () => {
  it("SHELL1-11: every fix it offers does something and says so", async () => {
    const { doctor, refused } = await import("../src/shell/sys/doctor"), { LIMITS } = await import("@utopia/runtime/package");
    for (const seen of [{ text: '[{"a":1}]' }, { text: "[" + "x".repeat(LIMITS.fileKB * 1024) + "]" }, { text: "<html>", source: "https://drive.google.com/file/d/abc/view" }]) {
      refused(seen);
      const fixes = (doctor.state!() as { fixes: { id: string }[] }).fixes;
      for (const f of fixes) {
        copied.length = said.length = 0;
        await doctor.run!("doctor.fix", { id: f.id });
        expect([f.id, copied.length, said.length]).toEqual([f.id, 1, 1]);
      }
    }
  });
});

describe("Check for new devices", () => {
  it("SHELL1-12: says when it could not ask", async () => {
    vi.doMock("@utopia/sync/devicesync", async (real) => ({ ...(await real<object>()), asks: async () => { throw new Error("offline"); } }));
    const { devices } = await import("../src/shell/sys/devices");
    await expect(async () => devices.run!("devices.asks", {})).rejects.toThrow("offline");
  });
});

describe("Undo on Home", () => {
  it("SHELL1-13: takes back the typing first, then the move before it", async () => {
    await import("../src/shell/sys/page");
    const { scope } = await import("../src/shell/capabilities"), { page } = await import("@utopia/device/page");
    const run = scope(["page.edit", "page.move", "page.text", "page.undo"], true).run;
    page.set([{ id: "h", type: "heading", text: "one" }, { id: "t", type: "text", text: "" }]);
    const now = () => page.get().map((b) => `${b.id}:${(b as { text: string }).text}`);
    run("page.edit", { on: true });
    run("page.move", { id: "t", to: "h" });
    for (const text of ["a", "ab", "abc"]) run("page.text", { id: "t", text });
    run("page.undo");
    expect(now()).toEqual(["t:", "h:one"]);
    run("page.undo");
    expect(now()).toEqual(["h:one", "t:"]);
  });
});

describe("sharing and devices", () => {
  it("SHELL1-14: Stop sharing, removing a person and removing a device each ask first", async () => {
    const actions = (id: string) => JSON.parse(readFileSync(`apps/system/${id}.utopia.json`, "utf8")).utopia.actions;
    const sent: [string, unknown][] = [];
    const run = async (id: string) => {
      const p = parsePackage(JSON.parse(readFileSync(`apps/system/${id}.utopia.json`, "utf8")), true);
      return new AppRuntime(p, undefined, { native: async (k, a) => void sent.push([k, a]) });
    };
    expect(actions("appsettings").leave ?? actions("appsettings").removeMember).toBeUndefined(); // no one-tap road is left
    const s = await run("appsettings"), ask = async (context: object) => {
      sent.length = 0;
      await s.call("ask", context as never);
      expect(sent).toEqual([]);
      await s.call("confirm");
      return sent;
    };
    expect(await ask({ what: "leave", yes: "Stop sharing" })).toMatchObject([["sys.people.leave", undefined]]);
    expect(await ask({ what: "member", m: "m1", yes: "Bo" })).toMatchObject([["sys.people.remove", { m: "m1" }]]);
    const d = await run("devices");
    sent.length = 0;
    await d.call("remove", { id: "d1" });
    expect(sent).toEqual([["sys.devices.remove", { id: "d1" }]]); // only opens the question
    await d.call("removeGo");
    expect(sent.map(([k]) => k)).toEqual(["sys.devices.remove", "sys.removal.go"]);
  });
});

describe("sharing into Utopia", () => {
  it("NET-10: a save that was refused says so, notes nothing and keeps the shared text", async () => {
    const { share } = await import("../src/shell/sys/share"), { router } = await import("expo-router");
    library.install(load("habits"));
    const refused = vi.spyOn(library, "save").mockReturnValue(false as never), notes = library.inbox().length;
    await expect(async () => share.run!("share.save", { app: "habits", key: "habits" }, { text: "keep me" })).rejects.toThrow(/wasn't saved/);
    refused.mockRestore();
    expect(library.inbox()).toHaveLength(notes);
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("what an app asks for", () => {
  it("NET-11: a tool it uses is not listed as another app's data", async () => {
    const { open: screen } = await import("../src/shell/sys/open"), { take } = await import("../src/shell/incoming");
    const habits = load("habits");
    library.install(habits);
    take({ pkg: { ...habits, name: "Other", utopia: { ...habits.utopia, uses: ["data.filter", "food/meals"] } } } as never, "replace");
    const { router } = await import("expo-router"), to = vi.mocked(router.replace).mock.lastCall![0] as unknown as { params: { k: string } };
    screen.reset!({ k: to.params.k });
    const asks = JSON.stringify(screen.state!());
    expect(asks).toContain("Can also read these apps if you add them later: Food."); // not installed, so never "your Food"
    expect(asks).not.toContain("Read your");
    expect(asks).not.toContain("data.filter");
  });
});

describe("saving what was shared or answered, with the real library", () => {
  it("a stored save is not reported as a failure; a refused write is", async () => {
    const { share } = await import("../src/shell/sys/share"), { saveNote } = await import("@utopia/device/saveAnswer"), { router } = await import("expo-router");
    library.install(load("habits"));
    const app = library.get("habits")!, rows = () => (library.data("habits")!.habits as unknown[]).length;
    await share.run!("share.save", { app: "habits", key: "habits" }, { text: "shared" });
    expect(router.replace).toHaveBeenCalled();
    const n = rows();
    expect(saveNote(app, "habits", "answered")).toBe(app.name);
    expect(rows()).toBe(n + 1);
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    try {
      expect(() => saveNote(app, "habits", "lost")).toThrow(/wasn't saved/);
      await expect(async () => share.run!("share.save", { app: "habits", key: "habits" }, { text: "lost" })).rejects.toThrow(/wasn't saved/);
    } finally { full.mockRestore(); }
    expect(rows()).toBe(n + 1);
  });
});
