// An app's own lock (a switch in its settings that asks for Face ID): while it is shut nothing outside the app shows its rows, and only the person's check opens it or turns it off.
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import type { UtopiaPackage } from "@utopia/runtime/package";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const asked = vi.hoisted(() => ({ ok: true, n: 0 }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "ios" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } })) }));
vi.mock("expo-router", () => ({ router: { push: () => {} }, useFocusEffect: () => {}, useNavigation: () => ({}) }));
vi.mock("expo-local-authentication", () => ({ hasHardwareAsync: async () => true, isEnrolledAsync: async () => true, getEnrolledLevelAsync: async () => 3, authenticateAsync: async () => (asked.n++, { success: asked.ok }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo-notifications", () => ({ setNotificationHandler: () => {}, SchedulableTriggerInputTypes: { DATE: "date" }, requestPermissionsAsync: async () => ({ granted: true }), getAllScheduledNotificationsAsync: async () => [], addNotificationReceivedListener: () => ({ remove() {} }), getExactAlarmPermissionsAsync: async () => ({ granted: true }) }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
const { library } = await import("@utopia/device/device");
const { comingUp, find, homeCards, linked, linkProblems, lists, rowsOf, widget } = await import("@utopia/device/home");
const { open, startChannel } = await import("@utopia/sync/channel");
const { restoreInto } = await import("@utopia/device/useResume");
const { parked, saveResume } = await import("@utopia/device/resume");
const { dataFor, findWidget, widgetPackage } = await import("@utopia/device/widgets");
const { setOptionAsked, unlockFirst } = await import("@utopia/device/ownLock");
const { dataOf, mcp, shown } = await import("@utopia/ai/agent");
const { hereText } = await import("@utopia/ai/here");
const { buildIndex, indexApp } = await import("@utopia/runtime/search");
const { setOption } = await import("@utopia/runtime/appsettings");
const { isLocked, isShut, setOwnOpen, setShutCheck } = await import("@utopia/runtime/shut");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { optionsOf, ownData, parsePackage } = await import("@utopia/runtime/package");
const { reminders, startReminders, veiled } = await import("@utopia/native/reminders");
const { ymd } = await import("@utopia/util/date");

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))) as UtopiaPackage;
const ID = "course-progress", app = load(ID), list = Object.keys(app.utopia.lists!)[0], shape = app.utopia.lists![list] as Record<string, string>;
const title = Object.keys(shape).find((k) => shape[k] === "text")!, date = Object.keys(shape).find((k) => shape[k] === "date")!;
const start = (rt: InstanceType<typeof AppRuntime>) => rt.run(app.utopia.actions!.unlock as never, {});
const runtime = () => new AppRuntime(app, library.data(ID) as never, { save: (d) => void library.save(ID, d), native: async () => asked.ok });
beforeEach(() => {
  localStorage.clear(); asked.ok = true; asked.n = 0; setOwnOpen(ID, false);
  library.install(app); library.grant(ID);
  library.save(ID, { [list]: [{ id: "a", [title]: "Secret course", [date]: ymd(new Date()) }], settings: { lock: true } } as never);
});

it("a shut app is in no search, Coming up, widget, assistant answer or index", () => {
  expect([isShut(ID), isLocked(ID)]).toEqual([true, true]);
  expect(lists(app)).toEqual([]); expect(comingUp([app])).toEqual([]); expect(find("secret", [app]).hits).toEqual([]);
  expect(JSON.stringify(widget(app))).toContain("Locked");
  expect(buildIndex([app])).toEqual([]);
  expect(JSON.stringify(dataFor({ id: "w", title: "w", sizes: ["s"], components: [], sources: [] } as never, app))).not.toContain("Secret");
  expect(JSON.stringify(mcp.tools())).not.toContain(`${ID}.`);
  expect(hereText({ path: `/app/${ID}`, app: ID, draft: { [title]: "Secret course" } })).not.toContain("Secret");
});

it("opened, its words are still not on Home, in its widgets or in search, nor once it is shut again or after a restart", async () => {
  saveResume(ID, ["home", "edit"], "Secret note"); expect(parked()).toMatchObject([{ app: ID }]);
  const page = () => JSON.stringify([lists(app), rowsOf(ID, list), comingUp([app]), find("secret", [app]).hits, widget(app), homeCards([{ ...app, utopia: { ...app.utopia, contributes: { home: { lines: [{ label: "Next", value: `/${list}/0/${title}` }] } } } } as never]), parked(),
    dataFor({ id: "w", title: "w", sizes: ["s"], components: [], sources: [] } as never, app), dataFor({ id: "w", title: "w", sizes: ["s"], components: [], sources: [{ app: ID, paths: [`/${list}`] }] } as never, app)]);
  setOwnOpen(ID, true); expect(isShut(ID)).toBe(false); expect(page()).not.toContain("Secret"); expect(page()).toContain("Open it to see");
  setOwnOpen(ID, false); expect(page()).not.toContain("Secret");
  setOwnOpen(ID, true); setShutCheck(() => false, (id) => id === ID); // Utopia's own lock, open
  library.save(ID, { ...library.data(ID), settings: { lock: false } } as never); expect(page()).not.toContain("Secret");
  setShutCheck(() => true, (id) => id === ID); expect(page()).not.toContain("Secret");
  const lock = await import("@utopia/sync/applock"); setShutCheck(lock.sealedShut, lock.isLocked); expect(page()).toContain("Secret");
});

it("open, its words are in no widget or card of another app it shares a list with, which has them on its own screen; without the lock they are back at once", () => {
  const giver = { ...app, utopia: { ...app.utopia, shares: [list] } } as UtopiaPackage, line = { label: "Next", value: `/$apps/${ID}/${list}/0/${title}` };
  library.install(giver); library.grant(ID);
  for (const asks of [{ uses: [`${ID}/${list}`] }, { reads: [`${ID}.${list}`] }]) {
    const reader = { name: "Reader", utopia: { v: 2, id: "reader", ...asks, widget: [line], contributes: { home: { lines: [line] } } }, messages: [] } as unknown as UtopiaPackage;
    library.install(reader); library.grant("reader"); library.save("reader", { own: [] } as never);
    const page = () => JSON.stringify([widget(reader), homeCards([reader])]), lock = (on: boolean) => library.save(ID, { ...library.data(ID), settings: { lock: on } } as never);
    setOwnOpen(ID, true);
    lock(false); expect(page().match(/Secret/g)).toHaveLength(2);
    lock(true); expect(isShut(ID)).toBe(false); expect(page()).not.toContain("Secret"); expect(JSON.stringify(linked(reader))).toContain("Secret");
    lock(false); expect(page().match(/Secret/g)).toHaveLength(2);
  }
});

it("with the lock off, all of that is there as before", () => {
  library.save(ID, { ...library.data(ID), settings: { lock: false } } as never);
  expect(isShut(ID)).toBe(false); expect(lists(app)[0][1]).toHaveLength(1); expect(find("secret", [app]).hits).toHaveLength(1); expect(comingUp([app])).toHaveLength(1);
});

it("a person's check opens it; a rebuild while it is open keeps it open, leaving it shuts it", async () => {
  const rt = runtime(); expect((rt.data as any).view.locked).toBe(true);
  asked.ok = false; await start(rt); expect(isShut(ID)).toBe(true);
  asked.ok = true; await start(rt); expect(isShut(ID)).toBe(false);
  expect(JSON.stringify(library.data(ID))).not.toContain("$open");
  const again = runtime(); expect((again.data as any).view.locked).toBe(false); // a sync landed: the app starts again under the person's hands
  again.write("/$open", false); expect(isShut(ID)).toBe(true); expect((again.data as any).view.locked).toBe(true);
  rt.write("/ui/q", "x"); expect(isShut(ID)).toBe(true); // an older copy still running does not open it again
});

it("nothing of a shut app is reopened", () => {
  saveResume(ID, ["home", "edit"]);
  expect(restoreInto(ID, runtime())).toBeNull();
  setOwnOpen(ID, true); expect(restoreInto(ID, runtime())).not.toBeNull();
});

it("the switch goes off only after the check", async () => {
  const f = optionsOf(app).find((x) => x.path === "/settings/lock")!, off = () => setOptionAsked(app, ID, f, false);
  expect(() => setOption(app, ID, f, false)).toThrow(/Unlock/);
  asked.ok = false; await expect(off()).rejects.toThrow(/check/); expect(isLocked(ID)).toBe(true);
  asked.ok = true; expect(await off()).toBe(true); expect(isLocked(ID)).toBe(false);
  asked.ok = false; await expect(setOptionAsked(app, ID, f, true)).rejects.toThrow(/check/); expect(isLocked(ID)).toBe(false); // on needs it too
  asked.ok = true; expect(await setOptionAsked(app, ID, f, true)).toBe(true); expect(isShut(ID)).toBe(true);
});

it("an app closed by whoever manages this device doesn't open with the person's own check", async () => {
  const run = vi.fn(() => "the data"); localStorage.setItem("utopia:held", JSON.stringify({ by: "Work", at: 1 }));
  await expect(unlockFirst(ID, run)).rejects.toThrow("turned off here"); expect(run).not.toHaveBeenCalled(); expect(asked.n).toBe(0);
});

it("its widget says it is locked, and Home still opens (a widget reading a formula had nothing to read and took Home down)", () => {
  const log = parsePackage(JSON.parse(readFileSync("apps/allergy-log.utopia.json", "utf8"))), id = log.utopia.id, drawn = () => { const w = findWidget(log)!, d = dataFor(w, log); return new AppRuntime(widgetPackage(w, log, d), d, { save: () => undefined, toast: () => undefined } as never) && JSON.stringify(w.components); };
  library.install(log); library.grant(id); library.save(id, { settings: { lock: false }, reactions: [] } as never); expect(drawn()).toContain("/view/shown");
  library.save(id, { settings: { lock: true }, reactions: [] } as never); expect(isShut(id)).toBe(true); expect(drawn()).toContain("This app is locked.");
});

it("shut, it gives its shared lists to no other app, which hears that it is locked; its own reads and removals still work", () => {
  const giver = { ...app, utopia: { ...app.utopia, shares: [list] } } as UtopiaPackage, day = load("my-day"), reader = { ...day, utopia: { ...day.utopia, reads: undefined, uses: [`${ID}/${list}`] } } as UtopiaPackage;
  library.install(giver); library.grant(ID); library.install(reader); library.grant("my-day"); setOwnOpen(ID, true);
  library.save(ID, { settings: { lock: true }, [list]: [{ id: "x", [title]: "Secret" }, { id: "y", [title]: "Other" }] } as never);
  const heard: unknown[] = [], stop = startChannel(), off = open("my-day").subscribe(`${ID}.${list}`, (m) => heard.push(m.data));
  expect(JSON.stringify(linked(reader))).toContain("Secret");
  setOwnOpen(ID, false);
  expect(linked(reader)).toEqual({ [ID]: { [list]: null } });
  expect(open("my-day").read(`${ID}.${list}`)).toBeNull();
  expect(linkProblems(reader)[`${ID}/${list}`]).toContain("is locked");
  open(ID).remove(`${ID}.${list}`, "x");
  expect((library.data(ID) as Record<string, unknown[]>)[list]).toEqual([expect.objectContaining({ id: "y" })]);
  expect(heard).toEqual([]);
  off(); stop();
});

it("a reminder set before the lock went on tells nothing", () => {
  const r = { app: ID, id: "r", title: "Secret course", body: "due", image: "file:x", start: 0, at: 1, v: "v" };
  expect(JSON.stringify(veiled(r as never))).not.toMatch(/Secret|due|file:x/);
  const at = Date.now() - 1000; // read once: with a start after `at`, by even a millisecond, it rings for both
  localStorage.setItem("utopia:reminders", JSON.stringify([{ ...r, at, start: at }]));
  const notes: unknown[] = []; startReminders((n) => void notes.push(n))();
  expect(notes).toHaveLength(1); expect(JSON.stringify(notes)).not.toContain("Secret"); expect(reminders()).toEqual([]);
});

it("a locked note or journal entry stays out of search and the assistant, its neighbours do not", () => {
  for (const id of ["notes", "notes-quick-pad", "daily-journal", "mood-journal"]) {
    const p = load(id), l = Object.keys(p.utopia.lists!).find((k) => "locked" in p.utopia.lists![k])!, t = Object.keys(p.utopia.lists![l]).find((k) => ["text", "longtext"].includes(p.utopia.lists![l][k] as string))!;
    library.install(p); library.grant(id);
    library.save(id, { [l]: [{ id: "a", [t]: "Secret page", locked: true }, { id: "b", [t]: "Open page", locked: false }] } as never);
    expect(find("page", [p]).hits.map((h) => h.id), id).toEqual(["b"]);
    expect(indexApp(p).map((i) => i.id), id).toEqual(["b"]);
    expect(JSON.stringify(shown(id)), id).not.toContain("Secret"); expect(JSON.stringify(dataOf(id))).toContain("Secret"); // what is saved keeps it
    expect(JSON.stringify(widget(p) ?? ""), id).not.toContain("Secret");
  }
});

it("the two cycle apps ask at every opening and show nothing before it", async () => {
  for (const id of ["cycle-period-tracker", "cycle-symptom-notes"]) {
    const p = load(id), today = ymd(new Date()); let kept: any;
    const rt = new AppRuntime(p, { settings: { lock: true }, ui: { open: today }, periods: [{ id: "p", date: today, days: 5, flow: "Light", name: "" }], entries: [] } as never, { save: (d) => { kept = d; }, native: async () => true });
    expect((rt.data as any).view.locked, id).toBe(true);
    for (const m of p.messages) {
      const cs = (m as any).createSurface.components as any[], at = (i: string) => cs.find((c) => c.id === i);
      for (const k of [...at("root").children, ...(at("head_btns")?.children ?? [])]) if (!["head", "title", "lock", "pred_lock"].includes(k)) expect(JSON.stringify(at(k).visible ?? ""), `${id} ${(m as any).createSurface.surfaceId} ${k}`).toContain("/view/locked");
    }
    await rt.run(p.utopia.actions!.lock_toggle as never, {}); expect((rt.data as any).view.locked, id).toBe(false);
    setOwnOpen(id, false);
    expect((new AppRuntime(p, ownData(kept) as never, {}).data as any).view.locked, id).toBe(true);
  }
});
