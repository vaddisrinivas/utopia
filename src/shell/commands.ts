// Shell commands: everything a person can do by hand in Utopia's own screens (Settings, the app menu, Data, Inbox), registered once
// with typed params and a `destructive` flag. The assistant's tools (packages/ai/agent.ts), Siri / Shortcuts / Spotlight and Google
// Assistant / Gemini (packages/device/voice.ts, as the "Utopia" entry of the voice index) and `utopia://voice/run?app=utopia&action=<id>`
// links all read this list; the screens call `command()` too where that is cheap. Apps' own actions stay in registry.ts.
// A destructive command always waits for a person: the chat's Allow, or the confirm screen (src/app/voice/[do].tsx) naming it.
// Heavy modules load when a command runs, so the list itself is cheap to read (tests, the voice index).
import { endedWell } from "@utopia/native/updates";
import { parseText } from "@utopia/blocks/yaml";
import { fixedLook } from "@utopia/net/manage";
import { WEEK_START_KEY } from "@utopia/util/week";
import { dismiss, forgetDismissed, undismissed } from "@utopia/device/dismissed";
import { GROUPS, keepTrial, reset, revertTrial, startTrial } from "@utopia/core/trial";
import { ACCENTS, ACCENT_KEY, DENSITIES, DENSITY_KEY, FONTS, FONT_KEY, HIGH_CONTRAST_KEY, LOOK_KEY, LOOKS, REDUCE_MOTION, REDUCE_MOTION_KEY, TEXT_SCALES, TEXT_SCALE_KEY, THEME_KEY, THEME_PACK_KEY, setTextScale, themePacks } from "@utopia/theme/theme";
import { BRAND } from "@utopia/util/brand";
import { consent, newPublisher, offered } from "@utopia/ai/offer";
import { yours } from "@utopia/device/shipped";
import { takesOver } from "@utopia/runtime/toolload";
import { asked } from "./Consent";
import { ran } from "@utopia/sync/channel";
import { library, linkFor, type Listing } from "@utopia/device/device";
import { nameForOthers } from "@utopia/runtime/descriptor";
import type { Signed } from "@utopia/spec/sign";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { INDIC, lang, languages, redraw, rtl, setCalendar, setDigits, setLang } from "./strings";

import { inWords, moment } from "@utopia/util/say";
import { locale } from "./strings";
import { w as tw } from "./strings/localize";

consent.asked = asked;
type Param = { type: "string" | "number" | "boolean"; about: string; enum?: readonly string[]; optional?: true };
export type Command = {
  id: string; title: string; about: string; params?: Record<string, Param>;
  /** Takes away data, access or settings: always confirmed by a person first. */
  destructive?: true;
  /** More for the question a person is asked, from the values given. */
  asks?: (p: Record<string, unknown>) => string;
  run: (p: Record<string, unknown>) => Promise<string> | string;
};

const BRAND_NAME = BRAND.name;
const go = async (path: string) => ((await import("expo-router")).router.push(path.replace(/^[\s/\\]*/, "/") as never), `Opened ${path}`); // a screen of Utopia, never a web address
const s = (v: unknown) => String(v ?? "").trim();
/** An installed app by id or name; throws a sentence the caller can say. */
export function appOf(said: unknown): UtopiaPackage {
  const w = s(said).toLowerCase(), all = library.all();
  const p = all.find((a) => a.utopia.id === s(said)) ?? all.find((a) => a.name.toLowerCase() === w) ?? all.find((a) => a.name.toLowerCase().startsWith(w));
  if (!w || !p) throw new Error(w ? tw("No app called {p1} here", { p1: s(said) }) : tw("Say which app"));
  return p;
}
const reload = (why: string) => void import("expo").then((e) => (endedWell(), e.reloadAppAsync(why))).catch(() => undefined);
/** A look or language choice: saved, then Utopia reloads to show it (each is read as the app starts). */
export const pref = (key: string, v: string | null, why = "Settings changed") => {
  v = fixedLook()[key] ?? v; // a manager's rule holds it (ADR 0172)
  if (globalThis.localStorage.getItem(key) === v) return false;
  if (v == null) globalThis.localStorage.removeItem(key); else globalThis.localStorage.setItem(key, v);
  if (key === TEXT_SCALE_KEY) (setTextScale(v), redraw()); // shown at once: a restart was a blank screen for seconds on a phone
  else reload(why);
  return true;
};
/** What try_look may try: the saved key and the name a person or the assistant says. */
const TRIAL_NAMES: Record<string, { id: string }> = { [THEME_KEY]: { id: "theme" }, [ACCENT_KEY]: { id: "accent" }, [DENSITY_KEY]: { id: "density" }, [FONT_KEY]: { id: "font" }, [TEXT_SCALE_KEY]: { id: "text_size" }, [HIGH_CONTRAST_KEY]: { id: "high_contrast" }, [LOOK_KEY]: { id: "look" } };
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const app = { app: { type: "string", about: "the app's id or name" } } as const satisfies Record<string, Param>;
const on = { on: { type: "boolean", about: "true to turn on, false to turn off" } } as const satisfies Record<string, Param>;
const choice = (about: string, e: readonly string[]): Record<string, Param> => ({ value: { type: "string", about, enum: e } });
const catalogApp = async (id: string) => (await (await import("@utopia/runtime/bundled")).catalog()).find((x) => x.utopia.id === id || x.name.toLowerCase() === id.toLowerCase());

/** Opens the Replace or Keep both question on /open, and says so. */
const question = async (pkg: UtopiaPackage) => { const { take } = await import("./incoming"); return () => (take({ pkg }), tw("You already have an app with {name}'s id: choose Replace or Keep both", { name: pkg.name })); };
consent.replace = async (pkg) => ((await yours(pkg)) ? question(pkg) : undefined);

/** The catalog's copy, put in. One by another publisher than the app you have, or over one's own, is asked about on /open first. */
const getIt = async (l: Listing, done: string) => {
  const pkg = await library.fetchApp(l);
  if (takesOver(pkg.utopia.id, (pkg as Signed).signature?.key) || (await yours(pkg))) return (await question(pkg))();
  library.install(pkg, undefined, true);
  return done;
};

export const COMMANDS: Command[] = [
  // --- getting around ---
  { id: "open", title: "Open a screen", about: "Show a screen: /app/<id>, /settings/<section>, /discover, /inbox, /data, /create, /find, /history, /publish, /scan, /chat or / (home).",
    params: { path: { type: "string", about: "the screen's path" } }, run: (p) => go(s(p.path)) },
  { id: "open_app", title: "Open an app", about: "Open one of your installed apps.", params: app, run: (p) => go(`/app/${appOf(p.app).utopia.id}`) },
  { id: "open_settings", title: "Open settings", about: "Open Settings, or one section of it (storage, backup, connections, import, ai, apps, sources, home, solo, features, shortcuts, privacy, lock, appearance, accessibility, language, help, diagnostics, report).",
    params: { section: { type: "string", about: "a section id", optional: true } }, run: (p) => go(p.section ? `/settings/${s(p.section)}` : "/settings") },
  { id: "go_home", title: "Go home", about: "Back to the home screen.", run: () => go("/") },

  // --- apps ---
  { id: "find_apps", title: "Find apps to install", about: "Search the app catalog (apps you can install) by words.", params: { q: { type: "string", about: "words" } },
    run: async (p) => {
      const w = s(p.q).toLowerCase().split(/\s+/);
      const hits = (await (await import("@utopia/runtime/bundled")).catalog()).filter((a) => w.every((x) => `${a.name} ${a.description}`.toLowerCase().includes(x))).slice(0, 10);
      return JSON.stringify(hits.map((a) => ({ id: a.utopia.id, name: a.name, description: a.description })));
    } },
  { id: "install_app", title: "Install an app", about: "Install an app from the catalog by its id (find ids with find_apps).", params: { id: { type: "string", about: "the catalog id" } }, destructive: true,
    run: async (p) => {
      const l = await catalogApp(s(p.id));
      if (!l) return tw("No app {p1} in the catalog", { p1: s(p.id) });
      return getIt(l, tw("Installed {name}", { name: l.name }));
    } },
  { id: "update_app", title: "Update an app", about: "Get an installed app's newest version from the catalog; its data stays.", params: app, destructive: true,
    asks: (p) => { try { const by = newPublisher(offered("install", appOf(p.app).utopia.id)); return by && ` (${by})`; } catch { return ""; } },
    run: async (p) => {
      const a = appOf(p.app), l = await catalogApp(a.utopia.id);
      if (!l) return tw("{name} isn't in the catalog: nothing to update from", { name: a.name });
      return getIt(l, tw("Updated {name}", { name: a.name }));
    } },
  { id: "create_app", title: "Make an app", about: "Make a new app from a description, and install it.", params: { description: { type: "string", about: "what the app is for" } }, destructive: true,
    run: async (p) => {
      const ai = library.ai();
      if (!ai) return tw("Set an AI in Settings → AI first");
      const made = await (await import("@utopia/ai/ai")).generate(ai, s(p.description)), aiedit = await import("@utopia/ai/aiedit");
      const pkg = { ...made, utopia: { ...made.utopia, id: aiedit.freshId(made.utopia.id) } }; // never lands on an installed app
      aiedit.apply(pkg, true); // the command itself is asked for first (destructive)
      return tw("Made {name} ({id})", { name: pkg.name, id: pkg.utopia.id });
    } },
  { id: "fork_app", title: "Change or copy an app", about: "Open Create with an installed app to change it, or copy it as a new one.", params: { ...app, change: { type: "string", about: "what to change", optional: true } },
    run: async (p) => ((await import("expo-router")).router.push({ pathname: "/create", params: { base: appOf(p.app).utopia.id, ...(p.change ? { q: s(p.change) } : {}) } }), `Opened Create with ${appOf(p.app).name}`) },
  { id: "make_model", title: "Make a 3D model from words", about: "Make a 3D model with Meshy or Tripo (the person's own key; the app must list that connector in utopia.connectors), keep it as the app's file and put it in the app's Scene3D or ARScene.",
    params: { ...app, prompt: { type: "string", about: "the object in words" }, provider: { type: "string", about: "which service", enum: ["meshy", "tripo"] } }, destructive: true,
    run: async (p) => {
      const a = appOf(p.app), t = await import("@utopia/ai/text3d"), id = s(p.provider) as keyof typeof t.TEXT_TO_3D, c = await import("@utopia/runtime/connectors");
      if (!Object.hasOwn(t.TEXT_TO_3D, id)) return tw("Say meshy or tripo");
      const aiedit = await import("@utopia/ai/aiedit"), use = (await c.usesOf(a.utopia.id, a.utopia.connectors)).find((u) => u.def.id === id);
      if (!use) { // the app lists the service first, so Settings → Connections can take the person's own key for it
        aiedit.apply(t.withConnector(a, id), true);
        return tw("{name} now lists {p1}. Paste your own {p1} key in Settings → Connections, then ask again", { name: a.name, p1: t.TEXT_TO_3D[id].api.name });
      }
      const { bytes } = await t.textTo3D(id, s(p.prompt), { call: (op, args) => c.runAs(a.utopia.id, use, op, args) });
      const src = await (await import("@utopia/device/device")).keepModel(a.utopia.id, bytes);
      aiedit.apply(t.withModel(a, src), true); // the command itself is asked for first (destructive); the old version stays in History
      return tw("Put the new model in {name}", { name: a.name });
    } },
  { id: "remove_app", title: "Remove an app", about: "Uninstall an app; it and its data leave this device.", params: app, destructive: true,
    run: async (p) => { const a = appOf(p.app); (await import("@utopia/device/undo")).removeApp(a.utopia.id); return tw("Removed {name}", { name: a.name }); } },
  { id: "sample_data", title: "Show or clear sample data", about: "Add every app's sample rows, or remove them; your own rows stay.", params: on, destructive: true,
    run: async (p) => { const d = await import("./demo"); if (p.on) library.ids().forEach(d.loadSample); else d.clearSamples(); return p.on ? tw("Added the sample data") : tw("Sample data removed"); } },
  { id: "clear_app_data", title: "Clear an app's data", about: "Empty one app's data so it starts as new; History keeps a copy.", params: app, destructive: true,
    run: async (p) => { const a = appOf(p.app); (await import("@utopia/device/undo")).resetData(a.utopia.id); return tw("Cleared {name}'s data", { name: a.name }); } },
  { id: "clear_all_data", title: "Clear all data", about: "Empty every app's data; each keeps a copy in its History.", destructive: true,
    run: async () => { const { resetMany } = await import("@utopia/device/undo"); resetMany(library.ids()); return tw("Cleared the data of {length} apps", { length: library.ids().length }); } },
  { id: "restore_version", title: "Put an app back to its last kept version", about: "Put an app's data back to the newest version in its History; everything changed since then goes too.", params: app, destructive: true,
    asks: (p) => { try { const h = library.history(appOf(p.app).utopia.id)[0]; return h ? tw(", kept {time} ({why})", { time: moment(h.at), why: tw(h.why) }) : ""; } catch { return ""; } }, // error-ok: the run itself says there is no such app
    run: async (p) => { const a = appOf(p.app), h = library.history(a.utopia.id)[0]; if (!h) return tw("{name} has no History yet", { name: a.name }); await (await import("@utopia/device/ownLock")).unlockFirst(a.utopia.id, () => library.restore(a.utopia.id, h.at)); return tw("{name} is back as it was {p2}", { name: a.name, p2: new Date(h.at).toLocaleString(locale()) }); } },
  { id: "undo_ai_edit", title: "Undo an AI edit", about: "Put an app back (file and data) as it was before its last AI edit.", params: app, destructive: true,
    run: async (p) => { const a = appOf(p.app); return (await import("@utopia/ai/aiedit")).undoEdit(a.utopia.id) ? tw("{name} is back as before the AI edit", { name: a.name }) : tw("{name} has no AI edit to undo", { name: a.name }); } },
  { id: "hide_scores", title: "Hide scores and streaks", about: "Hide streaks, scores and leaderboards in every app that marks them (no counting days, no shaming).", params: on,
    run: async (p) => (pref("utopia:calm", p.on ? "1" : null, "Appearance changed"), p.on ? "Scores and streaks are hidden" : "Scores and streaks are shown") },
  { id: "simple_mode", title: "Simple mode", about: "Turn Simple mode on or off: bigger text, no banners, no widgets or cards on Home; just your apps.", params: on,
    run: async (p) => { const m = await import("@utopia/device/modes"); if (!p.on) return m.leaveMode("simple"); if (!m.modeOf("simple")) m.saveMode(m.SIMPLE); return m.enterMode("simple"); } },
  { id: "park_app", title: "Park an app with a note", about: "Set an app aside with a note to yourself; Home lists it until you open it again.", params: { ...app, note: { type: "string", about: "what to remember" } },
    run: async (p) => { const a = appOf(p.app), r = await import("@utopia/device/resume"); r.saveResume(a.utopia.id, [(await import("@utopia/runtime/package")).surfaces(a)[0]], s(p.note) || "Parked"); return tw("Parked {name}", { name: a.name }); } },
  { id: "freeze_home", title: "Freeze Home's layout", about: "Keep Home's pins and folders as they are: a sync, the assistant or a workflow cannot move them.",
    run: async () => ((await import("@utopia/device/home")).freezeHome(true), "Home is frozen") },
  { id: "unfreeze_home", title: "Unfreeze Home's layout", about: "Let Home's pins and folders change again.", destructive: true,
    run: async () => ((await import("@utopia/device/home")).freezeHome(false), "Home can change again") },
  { id: "archive_app", title: "Archive or unarchive an app", about: "Put an app away: off Home, still found by search and openable.", params: app,
    run: async (p) => { const a = appOf(p.app), h = await import("@utopia/device/home"); if (h.homeFrozen()) return "Home is frozen: unfreeze it first"; const on = !h.archived().includes(a.utopia.id); h.setArchived(a.utopia.id, on); return `${on ? "Archived" : "Unarchived"} ${a.name}`; } },
  { id: "pin_app", title: "Pin or unpin an app", about: "Pin an app to the top of home, or unpin it.", params: app,
    run: async (p) => { const a = appOf(p.app); if ((await import("@utopia/device/home")).homeFrozen()) return "Home is frozen: unfreeze it first"; return `${(await import("@utopia/device/home")).togglePin(a.utopia.id) ? "Pinned" : "Unpinned"} ${a.name}`; } },
  { id: "move_app", title: "Move an app to a folder", about: "Put an app in a home-screen folder (made when new), or out of its folder when no folder is given.", params: { ...app, folder: { type: "string", about: "the folder's name", optional: true } },
    run: async (p) => {
      const a = appOf(p.app), h = await import("@utopia/device/home"), name = s(p.folder);
      if (h.homeFrozen()) return "Home is frozen: unfreeze it first";
      if (!name) return (h.moveTo(a.utopia.id), `Moved ${a.name} out of its folder`);
      const f = h.folders().find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (f) h.moveTo(a.utopia.id, f.id); else h.newFolder(name, a.utopia.id);
      return tw("Moved {name} to {name2}", { name: a.name, name2: name });
    } },
  { id: "rename_folder", title: "Rename a folder", about: "Rename a home-screen folder.", params: { folder: { type: "string", about: "its name now" }, name: { type: "string", about: "the new name" } },
    run: async (p) => { const h = await import("@utopia/device/home"), f = h.folders().find((x) => x.name.toLowerCase() === s(p.folder).toLowerCase()); if (h.homeFrozen()) return "Home is frozen: unfreeze it first"; if (!f) return tw("No folder {p1}", { p1: s(p.folder) }); h.renameFolder(f.id, s(p.name)); return tw("Renamed to {p1}", { p1: s(p.name) }); } },
  { id: "delete_folder", title: "Delete a folder", about: "Delete a home-screen folder; its apps go back on the home screen.", params: { folder: { type: "string", about: "its name" } },
    run: async (p) => { const h = await import("@utopia/device/home"), f = h.folders().find((x) => x.name.toLowerCase() === s(p.folder).toLowerCase()); if (h.homeFrozen()) return "Home is frozen: unfreeze it first"; if (!f) return tw("No folder {p1}", { p1: s(p.folder) }); h.deleteFolder(f.id); return tw("Deleted {name}", { name: f.name }); } },
  { id: "share_app", title: "Share an app", about: "A link anyone can open to get the app (without your data).", params: app, run: (p) => linkFor(appOf(p.app)) },
  { id: "allow_app", title: "Allow an app", about: "Let an app use what it asked for (its data from other apps, reminders and so on), as on first open.", params: app, destructive: true,
    run: (p) => { const a = appOf(p.app); if (!library.granted(a.utopia.id)) library.grant(a.utopia.id); return tw("{name} is allowed", { name: a.name }); } },
  { id: "revoke_app", title: "Take back an app's access", about: "Take back what an app was allowed; it asks again next time.", params: app, destructive: true,
    run: (p) => { const a = appOf(p.app); library.revoke(a.utopia.id); return tw("{name} asks again next time", { name: a.name }); } },
  { id: "workflows", title: "Workflows for an app", about: "Let workflows move new items into or out of an app, or stop them.", params: { ...app, ...on }, destructive: true,
    run: (p) => { const a = appOf(p.app); library.setFlows(a.utopia.id, !!p.on); return `Workflows ${p.on ? "can" : "can't"} use ${a.name}`; } },
  { id: "app_option", title: "Change an app's own option", about: "Set one of an app's own options (the ones on its settings page): a switch, a choice, a number, a text or a time. Name the app, the option as it is labelled there, and the new value.", params: { ...app, option: { type: "string", about: "the option's label" }, value: { type: "string", about: "the new value: on or off, one of its choices, a number, text or HH:MM" } },
    run: async (p) => {
      const a = appOf(p.app), o = await import("@utopia/runtime/appsettings"), f = (await import("@utopia/runtime/package")).optionsOf(a).find((x) => x.label.toLowerCase() === s(p.option).toLowerCase());
      if (!f) return tw("{name} has no option {p1}", { name: a.name, p1: s(p.option) });
      const v = f.type === "switch" ? /^(on|true|yes|1)$/i.test(s(p.value)) : f.type === "number" ? Number(s(p.value)) : o.choices(f).find((c) => c.label.toLowerCase() === s(p.value).toLowerCase())?.value ?? s(p.value);
      if (!(await (await import("@utopia/device/ownLock")).setOptionAsked(a, a.utopia.id, f, v))) return tw("{p1} can't be {p2}", { p1: f.label, p2: s(p.value) });
      if (f.run) await (await import("@utopia/runner/headless")).runHeadless(a.utopia.id, f.run);
      (await import("@utopia/util/changes")).tell();
      return tw("{p1} of {name} is {p2}", { p1: f.label, name: a.name, p2: s(p.value) });
    } },
  { id: "action_links", title: "Action links for an app", about: "Let links (Shortcuts, Tasker, NFC tags) run an app's actions, or stop them.", params: { ...app, ...on }, destructive: true,
    run: async (p) => { const a = appOf(p.app); (await import("@utopia/runtime/runlink")).setLinks(a.utopia.id, !!p.on); return `Links ${p.on ? "can" : "can't"} run ${a.name}'s actions`; } },

  { id: "lock_app", title: "Lock an app", about: "Lock one app behind the device's own unlock (its data is sealed), or turn its lock off.", params: { ...app, ...on }, destructive: true,
    run: async (p) => { const a = appOf(p.app); return (await library.setLock(a.utopia.id, !!p.on)) ? `${a.name} ${p.on ? "is locked" : "isn't locked now"}` : tw("{name} is locked: open it first", { name: a.name }); } },
  { id: "show_as_one", title: "Show as one app", about: "From now on Utopia opens as this one app, with its name and icon.", params: app, destructive: true,
    run: async (p) => { const a = appOf(p.app); (await import("@utopia/device/solo")).showAsOne(a); return tw("{BRAND_NAME} opens as {name} now", { BRAND_NAME, name: a.name }); } },
  { id: "child_app", title: "App of its own", about: "Give an app its own icon on the device's launcher (a child app), or take it away.", params: { ...app, ...on },
    run: async (p) => { const a = appOf(p.app); (await import("@utopia/device/solo")).setChild(a.utopia.id, !!p.on); return `${a.name} ${p.on ? "has" : "hasn't"} an icon of its own`; } },
  // --- modes (packages/device/modes.ts) ---
  { id: "enter_mode", title: "Switch a mode on", about: "Switch on one of your modes (Work, Sleep, Drive, Gym or your own): its apps, quiet, theme and commands.", params: { mode: { type: "string", about: "the mode's name" } },
    run: async (p) => (await import("@utopia/device/modes")).enterMode(p.mode) },
  { id: "leave_mode", title: "Switch the mode off", about: "Switch off the mode that's on (only that one, when named); its exit commands run and the theme goes back.", params: { mode: { type: "string", about: "the mode's name", optional: true } },
    run: async (p) => (await import("@utopia/device/modes")).leaveMode(p.mode || undefined) },
  { id: "make_mode", title: "Make or change a mode", about: "A mode: the apps home shows (comma-separated names), whether other apps' notifications are held back, a theme, and commands to run on enter and exit (command value; command value).",
    params: { name: { type: "string", about: "the mode's name" }, apps: { type: "string", about: "apps home shows, comma-separated (empty: all)", optional: true }, quiet: { type: "boolean", about: "hold back notifications of apps not listed", optional: true },
      theme: { type: "string", about: "the theme while on", enum: ["system", "light", "dark"], optional: true }, density: { type: "string", about: "the density while on", enum: [...DENSITIES], optional: true }, font: { type: "string", about: "the font while on", enum: Object.keys(FONTS), optional: true }, text_size: { type: "string", about: "the text size while on", enum: [...TEXT_SCALES], optional: true }, language: { type: "string", about: "the language code while on", optional: true }, enter: { type: "string", about: "commands on enter, like set_accent green; sync_now", optional: true }, exit: { type: "string", about: "commands on exit", optional: true } },
    run: async (p) => {
      const m = await import("@utopia/device/modes"), was = m.modeNamed(p.name), list = (v: unknown) => s(v).split(",").map((x) => x.trim()).filter(Boolean).map((x) => appOf(x).utopia.id);
      const cmds = (v: unknown) => s(v).split(";").map((x) => x.trim().split(/\s+/)).filter((x) => x[0]).map(([id, ...v]) => {
        const c = commandOf(id);
        if (!c) throw new Error(tw("No command {id}", { id }));
        const k = Object.keys(c.params ?? {})[0];
        return { do: id, ...(k && v.length && { with: { [k]: v.join(" ") } }) };
      });
      const made = m.saveMode({ ...was, name: was?.name ?? s(p.name), ...(p.apps != null && { apps: list(p.apps), allow: list(p.apps) }), ...(p.quiet != null && { quiet: !!p.quiet }),
        ...(p.theme ? { theme: s(p.theme) as "dark" } : {}),
        ...(p.density || p.font || p.text_size || p.language ? { look: { ...was?.look, ...(p.density ? { density: s(p.density) } : {}), ...(p.font ? { font: s(p.font) } : {}), ...(p.text_size ? { textScale: s(p.text_size) } : {}), ...(p.language ? { lang: s(p.language) } : {}) } } : {}), ...(p.enter != null && { enter: cmds(p.enter) }), ...(p.exit != null && { exit: cmds(p.exit) }) })!;
      return `${was ? "Changed" : "Made"} ${made.name}`;
    } },
  { id: "delete_mode", title: "Delete a mode", about: "Delete one of your modes (the rules that switch it stay in Workflows).", params: { mode: { type: "string", about: "the mode's name" } }, destructive: true,
    run: async (p) => { const m = await import("@utopia/device/modes"), x = m.modeNamed(p.mode); if (!x) return tw("No mode {p1}", { p1: s(p.mode) }); if (m.activeMode()?.id === x.id) await m.leaveMode(); m.saveMode(null, x.id); return tw("Deleted {name}", { name: x.name }); } },
  { id: "mode_trigger", title: "Switch a mode automatically", about: "A Workflows rule that switches a mode on (or off) by itself: at a time (at HH:MM), on a Wi-Fi network, a Bluetooth device (car, headphones), charging, or the phone's own Do Not Disturb / Focus.",
    params: { mode: { type: "string", about: "the mode's name" }, when: { type: "string", about: "what switches it", enum: ["time", "wifi", "bluetooth", "charging", "focus"] },
      is: { type: "string", about: "the time (HH:MM), the Wi-Fi or Bluetooth name, or the focus (dnd, priority, alarms, on)", optional: true }, off: { type: "boolean", about: "true: switch it off instead (also when that ends)", optional: true } },
    run: async (p) => {
      const w = s(p.when), is = s(p.is), off = !!p.off;
      const t = w === "time" ? { when: "time", at: is || "08:00", every: "day" } : w === "charging" ? { when: "battery", charging: !off } : { when: w, ...(is && { is }), ...(off && { on: "leave" }) };
      const r = (await import("@utopia/device/modes")).addModeRule(p.mode, t, off);
      await (await import("@utopia/device/osModes")).askFor(w);
      return tw("Added the rule {name} to Workflows", { name: r.name });
    } },
  // --- data ---
  { id: "backup_now", title: "Back up now", about: "Back up every app and its data now, to the place chosen in Settings → Backup.",
    run: async () => { const b = await import("@utopia/device/backups"); await b.backupNow(true); return tw("Backed up to {p1}", { p1: b.targetName(b.plan().to) }); } },
  { id: "backup_every", title: "Back up automatically", about: "How often to back up by itself.", params: choice("how often", ["off", "day", "week"]),
    run: async (p) => ((await import("@utopia/device/backups")).setPlan({ every: s(p.value) as "off" }), `Automatic backup: ${s(p.value)}`) },
  { id: "backup_to", title: "Back up to", about: "Where backups go: a file, a folder, OneDrive, Dropbox or Google Drive (a cloud asks you to connect it in Backup).", params: choice("the place", ["file", "folder", "onedrive", "dropbox", "google"]),
    run: async (p) => ((await import("@utopia/device/backups")).setPlan({ to: s(p.value) as "file" }), `Backups go to ${s(p.value)}`) },
  { id: "restore_backup", title: "Restore a backup", about: "Open Backup to pick a backup file and restore it (merge or replace).", run: () => go("/settings/backup") },
  { id: "import_data", title: "Import", about: "Open Import: bring in data from Notion, Keep, Todoist or a CSV file.", run: () => go("/settings/import") },
  { id: "publish_list", title: "Publish a list", about: "Open Publish: a read-only web page, RSS, calendar or JSON link of one list.", run: () => go("/publish") },
  { id: "clear_inbox", title: "Clear the inbox", about: "Empty Utopia's inbox of notes from your apps.", destructive: true, run: () => (library.clearInbox(), "Inbox cleared") },
  { id: "crash_auto_send", title: "Send crash reports automatically", about: "Scrubbed crash reports go to the app's maker as they happen, or only when you tap Send.", params: on, destructive: true,
    run: async (p) => ((await import("@utopia/device/crash")).setAuto(!!p.on), `Crash reports ${p.on ? "go automatically" : "go only when you tap Send"}`) },
  { id: "forget_crashes", title: "Forget crash reports", about: "Delete the crash reports kept on this device.", destructive: true, run: async () => ((await import("@utopia/device/crash")).forget(), "Crash reports forgotten") },

  // --- quick actions and notifications (packages/device/quick.ts, reminders.ts): run from widgets, notifications, launcher shortcuts ---
  { id: "quick_add", title: "Add a quick action", about: "Put a command or an app's action on the Actions widget and Android's launcher shortcuts, its values fixed.",
    params: { action: { type: "string", about: "a command's id, or <app>/<action>" }, with: { type: "string", about: "its first value, like dark for set_theme", optional: true }, label: { type: "string", about: "the button's name", optional: true } },
    run: async (p) => `Added ${(await import("@utopia/device/quick")).addQuick((await import("@utopia/device/quick")).askOf(s(p.action), s(p.with) || undefined), s(p.label)).label}` },
  { id: "quick_remove", title: "Remove a quick action", about: "Take a quick action off the widget and launcher shortcuts.", params: { label: { type: "string", about: "its name" } },
    run: async (p) => { const q = await import("@utopia/device/quick"), x = q.quickOf(s(p.label)); if (!x) return tw("No quick action {p1}", { p1: s(p.label) }); q.removeQuick(x.key); return tw("Removed {label}", { label: x.label }); } },
  { id: "notify_me", title: "Notify me with actions", about: "A notification later whose buttons run a command or an app's action (Run it, Snooze, Reply) without opening Utopia.",
    params: { title: { type: "string", about: "what it says" }, minutes: { type: "number", about: "minutes from now", optional: true }, at: { type: "string", about: "a date and time instead, like 2026-12-24T09:00", optional: true },
      action: { type: "string", about: "a command's id or <app>/<action> its Run it button does", optional: true }, with: { type: "string", about: "that action's first value", optional: true } },
    run: async (p) => {
      const run = p.action ? (await import("@utopia/device/quick")).askOf(s(p.action), s(p.with) || undefined) : undefined;
      const id = await (await import("@utopia/native/reminders")).remind({ title: s(p.title), ...(p.at ? { at: s(p.at) } : { inSeconds: Math.max(1, Number(p.minutes) || 0) * 60 }), ...(run && { run }) }, "shell");
      return id === "past" ? tw("That time has passed") : tw("I'll notify you: {p1}", { p1: s(p.title) });
    } },

  // --- sync and devices ---
  { id: "sync_now", title: "Sync now", about: "Sync your apps and data with your other devices now.",
    run: async () => { if (!library.syncConfig()) return tw("Sync isn't set up: turn it on first (sync_on)"); return (await library.sync()) ? tw("Synced {length} apps", { length: library.ids().length }) : tw((await import("./sys/sync")).notSynced()); } },
  { id: "sync_on", title: "Turn sync on", about: "Sync through your relay with this device's sync code (the same code on each device).", destructive: true,
    run: async () => {
      const relay = library.syncConfig()?.relay || (await import("@utopia/device/bundle")).defaultRelay() || "nostr";
      library.setSync({ relay, code: library.vaultCode() });
      void (await import("@utopia/sync/nearbyHere")).startNearby();
      await library.sync();
      return tw("Sync is on");
    } },
  { id: "sync_off", title: "Turn sync off", about: "Stop syncing this device; its data stays here.", destructive: true,
    run: async () => (library.setSync(null), (await import("@utopia/sync/nearbyHere")).stopNearby(), "Sync is off") },
  { id: "pair_device", title: "Pair a device", about: "Get this device added by one of yours on the same Wi-Fi: choose Add a device there and type the 6-digit number shown here.",
    run: async () => ((await (await import("@utopia/sync/nearbyHere")).pairNearby()) ? tw("Paired. Syncing…") : tw("Not paired")) },
  { id: "nearby", title: "Find my devices nearby", about: "Let your devices find each other on the local network and sync directly, or stop.", params: on,
    run: async (p) => { const n = await import("@utopia/sync/nearbyHere"); library.setNearby(!!p.on); void (p.on ? n.startNearby() : n.stopNearby()); return `Nearby ${p.on ? "on" : "off"}`; } },
  { id: "join_shared", title: "Join a shared app", about: "Join an app someone shared with you, from their share link.", params: { link: { type: "string", about: "the share link" } }, destructive: true,
    run: async (p) => { const c = await library.join(s(p.link), nameForOthers()); return tw("Joined {p1}", { p1: library.get(c.app)?.name ?? c.app }); } },

  { id: "storage_local", title: "Keep data on this device", about: "Stop keeping your data in a folder, WebDAV or Google Drive; it stays here.", destructive: true,
    run: async () => ((await import("@utopia/runtime/session/drive")).forgetDrive(), await (await import("@utopia/sync/store")).forgetFolder(), "Your data stays on this device") },
  // --- connections ---
  { id: "list_mcp_servers", title: "Your MCP servers", about: "List the MCP servers you added.", run: async () => JSON.stringify((await import("@utopia/runtime/connectors")).myServers().map((x) => ({ id: x.id, name: x.name, base: x.base }))) },
  { id: "add_mcp_server", title: "Add an MCP server", about: "Add an MCP server by name and https address; connect it after in Settings → Connections.", destructive: true,
    params: { name: { type: "string", about: "a name" }, url: { type: "string", about: "its https:// address" } },
    run: async (p) => {
      const c = await import("@utopia/runtime/connectors"), url = s(p.url);
      if (!/^https:\/\//.test(url)) return tw("That isn't an https:// address");
      const id = c.serverId(s(p.name));
      c.setServer(id, { id, name: s(p.name), transport: "mcp", base: url, auth: { type: "none" }, ops: {} } as never);
      return tw("{p1} added: connect it in Settings → Connections", { p1: s(p.name) });
    } },
  { id: "remove_mcp_server", title: "Remove an MCP server", about: "Remove one of your MCP servers and its account.", params: { id: { type: "string", about: "its id or name" } }, destructive: true,
    run: async (p) => {
      const c = await import("@utopia/runtime/connectors"), x = c.myServers().find((m) => m.id === s(p.id) || m.name.toLowerCase() === s(p.id).toLowerCase());
      if (!x) return tw("No server {p1}", { p1: s(p.id) });
      c.setServer(x.id, null);
      return tw("Removed {name}", { name: x.name });
    } },

  { id: "server_for_app", title: "Let an app use a server", about: "Let one app (or the assistant) use one of your MCP servers or accounts, or stop it.", destructive: true,
    params: { server: { type: "string", about: "the server's id" }, app: { type: "string", about: "an app's id, or assistant" }, ...on },
    run: async (p) => ((await import("@utopia/runtime/connectors")).allowApp(s(p.server), s(p.app), !!p.on), `${s(p.app)} ${p.on ? "can" : "can't"} use ${s(p.server)}`) },
  { id: "forget_calls", title: "Clear the call log", about: "Forget the log of what apps asked your servers and accounts: one app's or all.", params: { app: { type: "string", about: "an app, or none for all", optional: true } }, destructive: true,
    run: async (p) => ((await import("@utopia/runtime/connectors")).forgetCalls(p.app ? appOf(p.app).utopia.id : undefined), "Call log cleared") },
  // --- look and language ---
  { id: "set_theme", title: "Light or dark", about: "Light, dark, or follow the device.", params: choice("the mode", ["system", "light", "dark"]), run: (p) => (pref(THEME_KEY, s(p.value), "Appearance changed"), `Theme: ${s(p.value)}`) },
  { id: "set_accent", title: "Accent colour", about: "Utopia's accent colour.", params: choice("the colour", [...Object.keys(ACCENTS), "wallpaper"]), run: (p) => (pref(ACCENT_KEY, s(p.value), "Appearance changed"), `Accent: ${s(p.value)}`) },
  { id: "set_density", title: "Density", about: "Roomier or more compact screens.", params: choice("the density", DENSITIES), run: (p) => (pref(DENSITY_KEY, s(p.value), "Appearance changed"), `Density: ${s(p.value)}`) },
  { id: "set_look", title: "Look", about: "The look of Utopia and every app: classic, glass (Calm glass), bento or spatial (Spatial cards).", params: choice("the look", LOOKS), run: (p) => (pref(LOOK_KEY, s(p.value), "Appearance changed"), `Look: ${s(p.value)}`) },
  { id: "set_theme_pack", title: "Theme pack", about: "An installed theme pack (colours, corners, font); none goes back to the built-in look.", params: { value: { type: "string", about: "an installed pack's id, or none" } },
    run: async (p) => { const v = s(p.value); if (v !== "none" && !(v in themePacks())) { const own = (await import("../../catalog/themes.json")).default.find((x) => x.id === v); if (!own) return tw("No theme pack {v}", { v }); (await import("@utopia/theme/packs")).installThemePack(JSON.stringify(own)); } // one Utopia brings is put in when first chosen
      pref(THEME_PACK_KEY, v === "none" ? null : v, "Appearance changed"); return tw("Theme pack: {v}", { v }); } },
  { id: "set_font", title: "Font", about: "The base font.", params: choice("the font", Object.keys(FONTS)), run: (p) => (pref(FONT_KEY, s(p.value), "Appearance changed"), `Font: ${s(p.value)}`) },
  { id: "set_text_size", title: "Text size", about: "Make text smaller or larger.", params: choice("the size", TEXT_SCALES), run: (p) => (pref(TEXT_SCALE_KEY, s(p.value), "Accessibility changed"), `Text size: ${s(p.value)}`) },
  { id: "high_contrast", title: "High contrast", about: "Stronger colours and borders.", params: on, run: (p) => (pref(HIGH_CONTRAST_KEY, p.on ? "on" : "off", "Accessibility changed"), `High contrast ${p.on ? "on" : "off"}`) },
  { id: "reduce_motion", title: "Reduce motion", about: "Fewer animations, or follow the device.", params: choice("on, off or system", REDUCE_MOTION), run: (p) => (pref(REDUCE_MOTION_KEY, s(p.value), "Accessibility changed"), `Reduce motion: ${s(p.value)}`) },
  { id: "reset_look", title: "Reset appearance or accessibility", about: "Put the appearance (theme, accent, density, font, theme pack) or accessibility (text size, contrast, motion, target size, e-ink) choices back to their defaults, one group at a time. Nothing else changes.", params: choice("the group", Object.keys(GROUPS)),
    run: (p) => { const n = reset(globalThis.localStorage, s(p.value)); if (n.length) reload("Settings reset"); return n.length ? tw("Reset {n} settings", { n: n.length }) : tw("Already the default"); } },
  { id: "try_look", title: "Try a look for 30 seconds", about: "Try one appearance or accessibility choice; it goes back by itself after the time unless kept with keep_look (revert_look puts it back now).",
    params: { setting: { type: "string", about: "the setting", enum: Object.values(TRIAL_NAMES).map((x) => x.id) }, value: { type: "string", about: "its new value" }, seconds: { type: "number", about: "how long to try it (default 30)", optional: true } },
    run: (p) => { const k = Object.entries(TRIAL_NAMES).find(([, x]) => x.id === s(p.setting)); if (!k) return tw("No setting {v}", { v: s(p.setting) }); startTrial(globalThis.localStorage, { [k[0]]: s(p.value) }, Math.min(300, Math.max(10, Number(p.seconds) || 30)) * 1000); reload("Trying a look"); return tw("Trying {v} for a short while: keep it or it goes back", { v: s(p.setting) }); } },
  { id: "keep_look", title: "Keep the look being tried", about: "Keep what try_look is trying.", run: () => (keepTrial(globalThis.localStorage) ? tw("Kept") : tw("Nothing is being tried")) },
  { id: "revert_look", title: "Put the tried look back", about: "Undo what try_look is trying, now.", run: () => (revertTrial(globalThis.localStorage) ? (reload("Settings restored"), tw("Put back")) : tw("Nothing is being tried")) },
  { id: "set_week", title: "First day of the week", about: "The first day of the week (calendars, heatmaps).",
    params: { first_day: { type: "string", about: "the first weekday", enum: DAYS } },
    run: (p) => { globalThis.localStorage.setItem(WEEK_START_KEY, String(DAYS.indexOf(s(p.first_day).trim().toLowerCase()))); return tw("Week settings saved"); } },
  { id: "set_language", title: "Language", about: "The language Utopia speaks; device follows the phone.", params: { value: { type: "string", about: "device, or a language code (en, es, de, … or an installed pack's)" } }, // not an enum: a pack installed now is chosen at once
    run: (p) => { const l = s(p.value), was = rtl(); if (l !== "device" && !languages().includes(l)) return tw("No language {l}", { l }); setLang(l === "device" ? null : l); Object.assign(globalThis.document?.documentElement ?? {}, { lang: lang() }); if (rtl() !== was) reload("Language changed"); /* screens redraw at once; only a flip of direction restarts */ return tw("Language: {l}", { l }); } },
  { id: "set_digits", title: "Digits", about: `Dates, numbers and money in ${INDIC.join(", ")}: native digits (౧౨౩) or 123.`, params: on, run: (p) => (setDigits(!!p.on), `Native digits ${p.on ? "on" : "off"}`) },
  { id: "set_calendar", title: "Calendar", about: "The calendar dates are shown in: gregory, or one the language offers (islamic-umalqura, indian, chinese, japanese…).", params: { value: { type: "string", about: "an Intl calendar id, or gregory" } }, run: (p) => (setCalendar(s(p.value) || null), `Calendar: ${s(p.value) || "gregory"}`) },
  { id: "home_layout", title: "Home screen layout", about: "Icon size, labels under icons, and big widgets on home.",
    params: { size: { type: "string", about: "icon size", enum: ["small", "medium", "large"], optional: true }, labels: { type: "boolean", about: "names under icons", optional: true }, big_widgets: { type: "boolean", about: "big widgets", optional: true } },
    run: async (p) => ((await import("@utopia/device/home")).setHomeCustom({ ...(p.size ? { size: s(p.size) as "small" } : {}), ...(p.labels != null && { labels: !!p.labels }), ...(p.big_widgets != null && { bigWidgets: !!p.big_widgets }) }), "Home updated") },

  // --- privacy and lock ---
  { id: "lock_to_app", title: "Show one app only", about: "Lock Utopia to one app: it opens straight into it and hides the rest; leaving needs the device's own unlock.", params: app, destructive: true,
    run: async (p) => { const a = appOf(p.app); (await import("@utopia/device/lock")).lockTo(a.utopia.id); void go(`/app/${a.utopia.id}`); return tw("Showing only {name}", { name: a.name }); } },
  { id: "show_all_apps", title: "Show all apps", about: "Leave one-app mode and show every app again (only once its exit check passed).",
    run: async () => { const l = await import("@utopia/device/lock"); if (!l.settingsOpen()) return (void go("/settings/lock"), "Unlock from the gear in that app first"); l.showAll(); void go("/"); return tw("Showing all your apps"); } },
  { id: "stop_solo", title: "Stop showing as one app", about: "Utopia shows all your apps again after Show as one app.", run: async () => ((await import("@utopia/device/solo")).stopSolo(), "Utopia shows all your apps again") },
  { id: "relock_after", title: "Lock apps again after", about: "Minutes until a locked app asks again.", params: { minutes: { type: "number", about: "1, 5, 15 or 60", enum: ["1", "5", "15", "60"] } },
    run: async (p) => ((await import("@utopia/sync/applock")).setRelockMin(Number(p.minutes) || 5), `Apps lock again after ${Number(p.minutes) || 5} min`) },

  // --- accounts and AI ---
  { id: "sign_in_google", title: "Sign in with Google", about: "Open Your Google account to sign in; Google asks you there.", run: () => go("/settings/storage") },
  { id: "sign_out_google", title: "Sign out of Google", about: "Sign out of Google; your data stays in your Google account and here.", destructive: true,
    run: async () => ((await (await import("@utopia/runtime/session/drive")).signOutGoogle()), library.syncConfig()?.relay === "google" && library.setSync(null), "Signed out of Google") },
  { id: "set_ai_model", title: "AI model", about: "Which model of your AI to use (its name at your provider).", params: { model: { type: "string", about: "the model name" } }, run: (p) => (library.setModel(s(p.model)), `Model: ${s(p.model) || "default"}`) },
  { id: "one_tool", title: "One-tool assistant", about: "Experiment: the assistant writes small scripts over your apps instead of choosing among many tools (fewer tokens).", params: { on: { type: "boolean", about: "on or off" } }, destructive: true, run: (p) => (library.setLean(!!p.on), `One tool: ${p.on ? "on" : "off"}`) },
  { id: "cloud_ai", title: "Cloud AI", about: "Where the assistant thinks: this device first (auto), or always your own cloud key.", params: choice("auto or always", ["auto", "always"]),
    run: async (p) => ((await import("@utopia/ai/brain")).setCloud(s(p.value) === "always"), s(p.value) === "always" ? "The assistant uses your cloud key" : "The assistant uses this device's AI first") },

  // --- workflows (src/utopia/flows.ts): drafting and suggesting change nothing; adding a standing rule is confirmed like a destructive act ---
  { id: "draft_flow", title: "Draft a workflow", about: "Turn a sentence (\"when I finish a task, log it in my journal\") into a workflow rule, with a test run. Nothing is saved: show it, then add_flow.",
    params: { sentence: { type: "string", about: "what should happen, in words" } },
    run: async (p) => {
      const ai = library.ai();
      if (!ai) return tw("Set an AI in Settings → AI first");
      const { draftFlow, testFlow } = await import("@utopia/runner/flows"), f = await draftFlow(ai, s(p.sentence));
      return JSON.stringify({ flow: f, test: testFlow(f).text });
    } },
  { id: "suggest_flows", title: "Suggest workflows", about: "Workflow recipes made from the apps installed here, not yet added.", run: async () => JSON.stringify(undismissed("suggestion", (await import("@utopia/runner/flows")).recipes())) },
  { id: "decline_suggestion", title: "Decline a suggestion", about: "Never suggest this again (a suggestion's id, from suggest_flows); forget_declined offers them again.", params: { id: { type: "string", about: "the suggestion's id" } }, run: (p) => (dismiss("suggestion", s(p.id)), tw("Won't suggest it again")) },
  { id: "forget_declined", title: "Offer declined suggestions again", about: "Forget which suggestions were declined.", run: () => (forgetDismissed("suggestion"), tw("Suggestions reset")) },
  { id: "add_flow", title: "Add a workflow", about: "Save a workflow (an automation, as JSON or YAML, from draft_flow or suggest_flows) into Workflows. It runs on this device.", destructive: true,
    params: { flow: { type: "string", about: "the workflow as JSON or YAML" } },
    run: async (p) => `Added ${(await import("@utopia/runner/flows")).addFlow(parseText(s(p.flow)) as never)}` },
];

export const commandOf = (id: string) => COMMANDS.find((c) => c.id === id);

/** Runs one command with its params checked: missing required ones and values off its list come back as a sentence. */
export async function command(id: string, p: Record<string, unknown> = {}): Promise<{ ok: boolean; text: string }> {
  const c = commandOf(id);
  if (!c) return { ok: false, text: tw("No command {id}", { id }) };
  for (const [k, d] of Object.entries(c.params ?? {})) {
    if (p[k] == null || p[k] === "") { if (d.optional) continue; return { ok: false, text: tw("{title}: say {about}", { title: c.title, about: d.about }) }; }
    if (d.type === "boolean" && typeof p[k] === "string") p = { ...p, [k]: /^(true|on|yes|1)$/i.test(p[k] as string) };
    if (d.enum && !d.enum.includes(String(p[k]))) return { ok: false, text: `${c.title}: ${String(p[k])} isn't one of ${d.enum.join(", ")}` };
  }
  const out = await Promise.resolve().then(() => c.run(p)).then((text) => ({ ok: true, text }), (e) => ({ ok: false, text: inWords(e) }));
  ran(id, out.ok); // the data channel hears that it ran (command.<id>), never its params
  return out;
}

/** One command's params as a JSON Schema, for tools and the native intents. */
export const schemaOf = (c: Command) => ({
  type: "object" as const, additionalProperties: false,
  properties: Object.fromEntries(Object.entries(c.params ?? {}).map(([k, d]) => [k, { type: d.type, description: d.about, ...(d.enum && d.type === "string" && { enum: [...d.enum] }) }])),
  required: Object.entries(c.params ?? {}).filter(([, d]) => !d.optional).map(([k]) => k),
});
