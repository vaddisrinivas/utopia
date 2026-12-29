// Shared capabilities (ADR 0036): registered once, used by many system apps. `settings.set` is every look/language pref; `nav.go` opens a screen;
// `library.*` act on installed apps (lists, app settings); `people` is one app's share state.
import { EINK_KEY, HIGH_CONTRAST_KEY, DEFAULT_LOOK, LOOK_KEY, REDUCE_MOTION_KEY, TARGET_SIZE_KEY, TEXT_SCALE_KEY, THEME_KEY, THEME_PACK_KEY, ACCENT_KEY, DENSITY_KEY, FONT_KEY } from "@utopia/theme/theme";
import { LANG_KEY } from "../strings";
import { command } from "../commands";
import "./nav";
import { ops } from "../capabilities";
import { UserError } from "@utopia/util/say";
import { choose, pills } from "./kit";
import { accept, ask, decline, Request } from "@utopia/sync/requests";

const PREFS: Record<string, [key: string, fallback: string]> = {
  mode: [THEME_KEY, "system"], accent: [ACCENT_KEY, "default"], density: [DENSITY_KEY, "comfortable"], font: [FONT_KEY, "system"], pack: [THEME_PACK_KEY, "none"], look: [LOOK_KEY, DEFAULT_LOOK],
  scale: [TEXT_SCALE_KEY, "default"], contrast: [HIGH_CONTRAST_KEY, "off"], motion: [REDUCE_MOTION_KEY, "system"], speed: ["utopia:motionSpeed", "normal"], style: ["utopia:motionStyle", "gentle"], target: [TARGET_SIZE_KEY, "default"], eink: [EINK_KEY, "off"],
};
const look = new Set(["mode", "accent", "density", "font", "pack", "look"]);
/** A pref as saved on this device (what a row of pills shows chosen). */
export const now = (what: string) => {
  const v = globalThis.localStorage.getItem(PREFS[what][0]);
  return what === "contrast" || what === "eink" ? (v === "on" ? "on" : "off") : (v ?? PREFS[what][1]);
};
/** A row of pills for one pref, the saved choice marked (`label` turns a key into words). */
export const pick = (what: string, keys: readonly string[], label: (k: string) => string) => pills(what, keys, now(what), label);
export const lang = () => globalThis.localStorage.getItem(LANG_KEY) ?? "device";

/** A command whose failure is said: an action that throws is toasted. */
const run = async (id: string, p: Record<string, unknown>) => { const r = await command(id, p); if (!r.ok) throw new UserError(r.text); return r; };

ops("settings", {
  set: ["Change a look, accessibility or language pref (mode accent density font pack look scale contrast motion speed style target eink lang digits); it saves and reloads Utopia", "what:string v:string", (a) => {
    const what = String(a.what), v = String(a.v);
    if (what === "digits") return run("set_digits", { on: v === "native" });
    if (what === "calendar") return run("set_calendar", { value: v });
    if (what === "lang") return v !== lang() && run("set_language", { value: v });
    if (what === "pack") return v !== now(what) && run("set_theme_pack", { value: v });
    if (!PREFS[what]) throw new Error(`No setting ${what}`);
    return choose(PREFS[what][0], v, now(what), look.has(what) ? "Appearance changed" : "Accessibility changed");
  }],
});

/** A recipient asks for a change; the creator accepts or declines. Stored by the caller (the record stays the creator's until accepted). */
ops("requests", {
  ask: ["A recipient asks the creator to change a shared record (id app record from base change note?); it is sent to the creator over the share's own relay", "id:string app:string record:string from:string base:any change:any note?:string", async (a) => {
    const req = ask({ id: String(a.id), app: String(a.app), record: String(a.record), from: String(a.from), at: Date.now(), base: a.base as Record<string, unknown>, change: a.change as Record<string, unknown>, note: a.note as string | undefined });
    const { library } = await import("@utopia/device/device"), share = library.shareOf(req.app);
    if (share && share.role !== "owner") await (await import("@utopia/runtime/session/shared")).sendRequest(share, req);
    else if (share) (await import("@utopia/sync/requests")).makeRequests(globalThis.localStorage).add(req); // the creator asking on their own share: straight to their list
    return req;
  }],
  review: ["Creator accepts or declines a request against the current record; a newer edit is never overwritten (status conflict)", "request:any current:any accept:boolean", (a) => {
    const req = Request.parse(a.request);
    return a.accept ? accept(req, a.current as Record<string, unknown>) : { request: decline(req), record: a.current, clashes: [] };
  }],
});
