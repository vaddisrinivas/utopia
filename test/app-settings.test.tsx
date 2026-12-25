// @vitest-environment jsdom
// An app's settings page (ADR 0029): the sections in order, the app's own options (`utopia.settings`) with data that was there before still reading,
// the one approval and the switches that take something back, an update that asks for more, and the apps that moved their settings screen here.
import { cleanup } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { useEffect } from "react";
import { View } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lint, optionsOf, initialData, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { getAt, parsePointer, setAt } from "@utopia/a2ui";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, NativeModule: class {}, requireNativeModule: () => ({}), registerWebModule: (c: unknown) => c, EventEmitter: class {} }));
const push = vi.fn();
vi.doMock("expo-router", () => ({ router: { push, replace: vi.fn(), back: vi.fn(), canGoBack: () => true }, usePathname: () => "/", Stack: { Screen: () => null }, useLocalSearchParams: () => ({}), useFocusEffect: (f: () => void) => useEffect(() => f(), [f]) }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
const { library } = await import("@utopia/device/device");
const { optionValue, setOption, clean } = await import("@utopia/runtime/appsettings");
const { perms } = await import("@utopia/runtime/perms");
const { asked, summary } = await import("../src/shell/Consent");
const { SYSTEM } = await import("../src/shell/sys");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { runHeadless } = await import("@utopia/runner/headless");

const file = (id: string) => `apps/${id}.utopia.json`;
const load = (id: string) => parsePackage(JSON.parse(readFileSync(file(id), "utf8")));
const make = (u: object = {}): UtopiaPackage => parsePackage({ name: "Tiny", description: "d", utopia: { v: 1, id: "tiny", ...u }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { cfg: { mins: 25, remind: true, tag: ["Code"] } }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const FIELDS = [
  { label: "Focus minutes", type: "number", path: "/cfg/mins", min: 5, max: 90, step: 5 },
  { label: "Remind me", type: "switch", path: "/cfg/remind", default: true },
  { label: "Working on", type: "choice", path: "/cfg/tag", options: ["Code", "Writing"] },
  { label: "Starts at", type: "time", path: "/cfg/at", default: "07:30" },
  { label: "Name", type: "text", path: "/cfg/name", default: "" },
];

beforeEach(() => disk.clear());
afterEach(() => (cleanup(), push.mockClear()));

describe("utopia.settings: reading and writing the app's data", () => {
  it("shows what is saved, else the starting data, else the default; writes at the path and keeps the rest of the data", () => {
    const pkg = make({ settings: FIELDS });
    library.install(pkg);
    const [mins, remind, tag, at, name] = optionsOf(pkg);
    expect(optionValue(pkg, "tiny", mins)).toBe(25); // the app's own starting data
    expect(optionValue(pkg, "tiny", at)).toBe("07:30"); // nothing there: the default
    library.save("tiny", { ...initialData(pkg), notes: [{ id: "a" }] });
    expect(setOption(pkg, "tiny", mins, "45")).toBe(true);
    expect(setOption(pkg, "tiny", remind, false)).toBe(true);
    expect(setOption(pkg, "tiny", at, "6:05")).toBe(true);
    expect(setOption(pkg, "tiny", name, "Sam")).toBe(true);
    expect(library.data("tiny")).toMatchObject({ cfg: { mins: 45, remind: false, at: "06:05", name: "Sam" }, notes: [{ id: "a" }] });
    expect(optionValue(pkg, "tiny", mins)).toBe(45);
    expect(optionValue(pkg, "tiny", tag)).toBe("Code"); // a picker's one-item list reads as its item…
    expect(setOption(pkg, "tiny", tag, "Writing")).toBe(true);
    expect((library.data("tiny")?.cfg as { tag: unknown }).tag).toEqual(["Writing"]); // …and is written back as one, so the app still reads it
  });

  it("refuses what a field can't keep, and clamps a number into its range", () => {
    const pkg = make({ settings: FIELDS }), [mins, remind, tag, at] = optionsOf(pkg);
    expect(clean(mins, "500")).toBe(90);
    expect(clean(mins, "abc")).toBeUndefined();
    expect(clean(remind, "yes")).toBeUndefined();
    expect(clean(tag, "Nope")).toBeUndefined();
    expect(clean(at, "25:00")).toBeUndefined();
  });

  it("is checked: unknown keys, types and paths, and a run that isn't an action, are named", () => {
    const bad = make({ settings: [{ label: "", type: "dial", path: "cfg", colour: 1 }, { label: "X", type: "choice", path: "/a" }, { label: "Y", type: "switch", path: "/b", run: "nope" }] });
    const msg = lint(bad).join("\n");
    expect(msg).toMatch(/settings 0: unknown key "colour"/);
    expect(msg).toMatch(/settings 0: needs a label/);
    expect(msg).toMatch(/settings 0: type "dial" isn't known/);
    expect(msg).toMatch(/settings 0: path must be a data path/);
    expect(msg).toMatch(/settings 1: a choice needs options/);
    expect(msg).toMatch(/settings 2: run "nope" isn't one of its actions/);
    expect(optionsOf(bad)).toHaveLength(2); // the ones with a known type, a label and a path
    expect(lint(make({ settings: FIELDS }))).toEqual([]);
  });

  it("a field's default is the app's starting value where its screens don't start one", () => {
    expect(getAt(initialData(make({ settings: FIELDS })), ["cfg", "at"])).toBe("07:30");
    expect(getAt(initialData(make({ settings: FIELDS })), ["cfg", "mins"])).toBe(25); // not overwritten
  });

  it("runs the field's action without the screen after a change", async () => {
    const pkg = make({ settings: [{ label: "Remind me", type: "switch", path: "/cfg/remind", run: "mark" }], permissions: [], actions: { mark: [{ set: "/cfg/marked", to: true }] } });
    library.install(pkg);
    library.grant("tiny");
    setOption(pkg, "tiny", optionsOf(pkg)[0], false);
    expect(await runHeadless("tiny", "mark")).toMatchObject({ ok: true });
    expect(getAt(library.data("tiny"), ["cfg", "marked"])).toBe(true);
  });
});

describe("the apps that drew their own settings screen", () => {
  const MOVED = ["alcohol-free-days", "cycle-period-tracker", "cycle-symptom-notes", "deep-focus", "focus-pomo-rounds", "kid-bank", "med-daily-doses", "pill-organizer", "plant-watering", "pushup-counter", "sleep-log", "sleep-wind-down", "studio-os"];
  const sample = (f: ReturnType<typeof optionsOf>[number]): unknown => (f.type === "switch" ? false : f.type === "number" ? (f.max ?? 50) : f.type === "time" ? "05:45" : f.type === "choice" ? (typeof f.options![1] === "string" ? f.options![1] : (f.options![1] as { value: string }).value) : "old text");
  it.each(MOVED)("%s: options are declared, no screen is named settings, and the file still checks", (id) => {
    const pkg = load(id);
    expect(optionsOf(pkg).length).toBeGreaterThan(0);
    expect(check(pkg, true)).toEqual([]);
    const screens = pkg.messages.flatMap((m) => ("createSurface" in m ? [m.createSurface.surfaceId] : []));
    expect(screens).not.toContain("settings");
    expect(JSON.stringify(pkg.messages)).not.toMatch(/"to":\s*"settings"/);
  });
  it.each(MOVED)("%s: data saved before still reads, at the same paths, and the app sees it", async (id) => {
    const pkg = load(id), { AppRuntime } = await import("@utopia/runtime/runtime");
    for (const f of optionsOf(pkg)) {
      const seg = parsePointer(f.path)!, was = sample(f);
      expect(getAt(initialData(pkg), seg), `${id} ${f.path}: the app starts with a value there`).not.toBeUndefined();
      const old = setAt(initialData(pkg), seg, f.type === "choice" && Array.isArray(getAt(initialData(pkg), seg)) ? [was] : was); // what an earlier version saved
      disk.clear();
      library.install(pkg);
      library.save(id, old);
      expect(optionValue(pkg, id, f), `${id} ${f.path}`).toBe(was); // the page reads it
      expect(getAt(new AppRuntime(pkg, library.data(id)).data, seg)).toEqual(Array.isArray(getAt(old, seg)) ? [was] : was); // and so does the app
    }
  });
  it("the others keep their screens named for what they hold, not settings", () => {
    expect(readdirSync("apps").filter((f) => f.endsWith(".json")).filter((f) => /"surfaceId":\s*"settings"/.test(readFileSync(`apps/${f}`, "utf8")))).toEqual([]);
  });
});

describe("Permissions: one approval, one switch each, an update asks for just what's new", () => {
  const cam = (more: string[] = []) => make({ permissions: ["camera", ...more], hosts: more.includes("web") ? ["example.org"] : undefined, actions: { shoot: [{ native: "scan", args: {} }], ...(more.includes("location") ? { where: [{ native: "location", into: "/cfg/p" }] } : {}), ...(more.includes("web") ? { fetch: [{ native: "fetch", args: { url: "https://example.org" }, into: "/cfg/f" }] } : {}) } });
  it("allowing once covers all of it; revoking asks again; each switch refuses its own calls", () => {
    library.install(cam());
    expect(library.granted("tiny")).toBe(false);
    library.grant("tiny");
    expect(library.granted("tiny")).toBe(true);
    perms.allow("tiny", "camera", false);
    expect(perms.isDenied("tiny", "camera")).toBe(true);
    library.revoke("tiny");
    expect(library.granted("tiny")).toBe(false);
  });
  it("an update that adds a permission asks again, for only the new ones; allowing clears that", () => {
    library.install(cam());
    library.grant("tiny");
    library.install(cam(["location", "web"]));
    expect(library.granted("tiny")).toBe(false);
    expect(library.addedAsks("tiny")).toMatchObject({ permissions: ["location", "web"], hosts: ["example.org"] });
    const lines = asked(library.get("tiny")!, library.addedAsks("tiny")).join("|");
    expect(lines).toMatch(/location/i);
    expect(lines).not.toMatch(/camera/i);
    library.install(cam(["location", "web", "motion"])); // a second update before you answered: the first approval is what's compared
    expect(library.addedAsks("tiny")?.permissions).toEqual(["location", "web", "motion"]);
    library.grant("tiny");
    expect(library.addedAsks("tiny")).toBeNull();
  });
  it("an app that never had an approval, or lost it by hand, asks for everything", () => {
    library.install(cam());
    library.install(cam(["location"]));
    expect(library.addedAsks("tiny")).toBeNull();
    library.grant("tiny");
    library.install(cam(["location", "web"]));
    library.revoke("tiny"); // taken back by hand
    expect(library.addedAsks("tiny")).toBeNull();
    expect(asked(library.get("tiny")!).join("|")).toMatch(/camera/i);
  });
});

describe("the consent screen in three plain lines", () => {
  it("groups many asks into at most 3 short lines; the full list stays for Details", () => {
    library.install(make({ permissions: ["camera", "microphone", "files", "ai", "web"], hosts: ["example.org"], uses: ["money/rows", "tasks/list"], reads: ["food.log"], writes: ["food.new"], actions: {} }));
    const pkg = library.get("tiny")!, three = () => {
      const lines = summary(pkg);
      expect(lines.length).toBeLessThanOrEqual(3);
      expect(lines.join("|")).toMatch(/camera, microphone, files/);
      expect(lines.join("|")).toMatch(/AI with your key/);
      expect(asked(pkg).length).toBeGreaterThan(lines.length);
      return lines.join("|");
    };
    expect(three()).toContain("Can also read these apps if you add them later: Money, Tasks, Food."); // none of them here: never "your apps"
    library.install({ ...make({ actions: {} }), utopia: { ...make({ actions: {} }).utopia, id: "money" } }); // one here, two to come: the longest case
    expect(three()).toMatch(/1 of your apps.*Tasks, Food\..*add them later: Food\./);
  });
});

/** The system app `appsettings` for one app, headless: events run its ops through the registry, as SysApp does. */
const page = (id: string) => {
  const sys = SYSTEM.appsettings, params = { id };
  const rt = new AppRuntime(parsePackage(sys.app, true), undefined, { sys: () => sys.mount!(params), native: async (kind, args) => { try { return await sys.run!(kind.slice(4), (args ?? {}) as never, params); } finally { rt.relink(); } } });
  const d = () => (rt.data as unknown as { $sys: { appsettings: { page: Record<string, unknown[]>[] } } }).$sys.appsettings.page[0];
  return { rt, d, press: (name: string, context: Record<string, unknown> = {}) => rt.onAction({ action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context } } as never) };
};
const shown = (d: Record<string, unknown[]>) => Object.entries(d).filter(([, v]) => Array.isArray(v) && v.length).map(([k]) => k);

describe("the page", () => {
  it("leaves out a section that has nothing in it", () => {
    library.install(make({ settings: FIELDS, permissions: ["camera"], schedule: [{ run: "ring", every: "day", at: "07:00" }], actions: { ring: [{ set: "/cfg/x", to: 1 }] } }));
    expect(shown(page("tiny").d())).toEqual(expect.arrayContaining(["options", "switches", "bg"]));
    library.install(make());
    expect(shown(page("tiny").d())).not.toContain("options"); // no options, no schedule, no reminders
    expect(shown(page("tiny").d())).not.toContain("bg");
  });
  it("changes an option, and the app's data holds it", async () => {
    library.install(make({ settings: FIELDS }));
    const p = page("tiny");
    expect((p.d().options as { textOpts: unknown[] }[])[0].textOpts.map((o) => (o as { label: string }).label)).toContain("Focus minutes");
    await p.press("option", { path: "/cfg/mins", v: "60" });
    expect(getAt(library.data("tiny"), ["cfg", "mins"])).toBe(60);
    await expect(p.press("option", { path: "/cfg/mins", v: "abc" })).resolves.not.toThrow(); // a value it can't keep is refused with a toast, not a crash
    expect(getAt(library.data("tiny"), ["cfg", "mins"])).toBe(60);
  });
  it("turns logs and timings on for one app from its page: nothing is kept until then (ADR 0067)", async () => {
    const { enabled, traces, note, trace } = await import("@utopia/device/obs");
    library.install(make({ actions: { ring: [{ set: "/cfg/x", to: 1 }] } }));
    const p = page("tiny");
    expect((p.d().switches as { what: string; key: string }[]).filter((x) => x.what === "obs").map((x) => x.key)).toEqual(["logs", "crashes", "traces"]);
    expect([note("tiny", "x"), trace("tiny", "ring", 5)]).toEqual([false, false]);
    await p.press("toggle", { what: "obs", key: "traces", on: true });
    expect(enabled("tiny")).toEqual(["traces"]);
    const rt = new AppRuntime(library.get("tiny")!, library.data("tiny"), { timed: (n, ms) => void trace("tiny", n, ms) });
    await rt.onAction({ action: { name: "ring", context: {} } } as never);
    expect(traces("tiny").map((t) => t.name)).toEqual(["ring"]);
  });
  it("offers the system search only where the device has an index, off until turned on (ADR 0169)", async () => {
    const { registerOSIndexer, phoneFind } = await import("@utopia/sync/osSearch");
    library.install(make({ permissions: ["camera"] }));
    const find = () => (page("tiny").d().switches as { what: string; on: boolean }[]).filter((x) => x.what === "find");
    expect(find()).toEqual([]); // the web and Android: no switch
    const set = vi.fn();
    registerOSIndexer({ set });
    try {
      expect(find().map((x) => x.on)).toEqual([false]);
      await page("tiny").press("toggle", { what: "find", on: true });
      await vi.waitFor(() => expect(phoneFind().on).toEqual(["tiny"]));
      expect(find().map((x) => x.on)).toEqual([true]);
      await page("tiny").press("toggle", { what: "find", on: false });
      await vi.waitFor(() => expect(phoneFind().on).toEqual([]));
    } finally { registerOSIndexer(null); }
  });
  it("shows no permission switch ON before the app is allowed, and never says 'Not allowed yet'", () => {
    library.install(make({ permissions: ["camera"] }));
    const sw = (page("tiny").d().switches as { what: string; on: boolean; title: string }[]);
    expect(sw.filter((x) => x.what === "perm").map((x) => x.on)).toEqual([false]);
    expect(sw.find((x) => x.what === "grant")?.title).not.toMatch(/Not allowed yet/);
  });
  it("switches a permission off and the call is refused; the approval switch takes consent back", async () => {
    library.install(make({ permissions: ["camera"], actions: { shoot: [{ native: "scan", args: {} }] } }));
    library.grant("tiny");
    const p = page("tiny");
    await p.press("toggle", { what: "perm", key: "camera", on: false });
    expect(perms.isDenied("tiny", "camera")).toBe(true);
    const { checkNative } = await import("@utopia/runtime/perms");
    expect(checkNative("tiny", "scan")).toMatch(/may not use camera/);
    await p.press("toggle", { what: "grant", on: false });
    expect(library.granted("tiny")).toBe(false);
  });
  it("People: the Your name field is its own value (editable), and Start sharing shares under it, not under the app's name", async () => {
    library.install(make());
    const share = vi.spyOn(library, "share").mockResolvedValue({} as never), p = page("tiny");
    p.rt.write("/me", "Ann");
    p.rt.write("/relay", "http://pi:8787");
    expect(p.rt.data.me).toBe("Ann");
    await p.press("start");
    expect(share).toHaveBeenCalledWith("tiny", "http://pi:8787", "Ann");
    share.mockRestore();
  });
  it("asks before it resets or removes", async () => {
    library.install(make());
    library.save("tiny", { notes: [{ id: "a" }] });
    const p = page("tiny");
    await p.press("ask", { what: "reset" });
    expect(library.data("tiny")).toEqual({ notes: [{ id: "a" }] });
    await p.press("cancel");
    await p.press("ask", { what: "remove" });
    expect(library.get("tiny")).toBeTruthy();
    await p.press("confirm");
    expect(library.get("tiny")).toBeFalsy();
  });
});
