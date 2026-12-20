// What is drawn around an open app (ADR 0036): its top bar's ⋯ menu (also the sidebar's long-press menu), the notes under the bar and the screens
// that stand in for one that can't open. The route (src/app/app/[id]) and useApp pass `?id=`, `part` (head, menu, bar, gate) and what they know:
// locked / one (Utopia is locked to it, or shown as it), run (it is running), here (this is its own screen), open (the menu starts open), picked / note, gate.
import { router } from "expo-router";
import { appColor, theme } from "../../renderer/theme";
import { WHY } from "../../../packages/ai/aiedit";
import { canLockHere, isLocked } from "../../../packages/device/applock";
import { library } from "../../../packages/device/device";
import { archived, iconOverride } from "../../../packages/device/home";
import { canUseFace, hasCode, pass } from "../../../packages/device/lock";
import { endResume } from "../../../packages/device/resume";
import { people } from "../../../packages/sync/shared";
import { openShell, tint } from "../../../packages/device/solo";
import { hereDevices, wontWork } from "../../../packages/device/targets";
import { runChrome } from "../../renderer/chrome";
import { ops, provide, system } from "../capabilities";
import { demoState, dismissAsk, loadSample, startDemo, startFresh } from "../demo";
import { t } from "../strings";
import { localize, nm, w } from "../strings/localize";
import { tell } from "../undo";
import "./library";
import { STATE } from "./sync";
import { one, tile, lazyApp } from "./kit";
const app = lazyApp("appframe");

let face = false;
const lost = () => w("Then only this device's own check opens it: Face ID, Touch ID or its passcode. Your other devices get its key through sync. If every device holding the key is lost, its data is gone for good: nobody can recover it.");

provide("appframe", "The frame of an app: its name, how its top bar looks, the ⋯ menu's rows and what each asks first, the notes under the bar (what won't work here, a conflict, who it is shared with, where it was picked up) and the screens for one that can't open; ?id= and part", (p) => {
  const a = library.get(p?.id ?? "");
  if (!a) return p?.part === "gate" ? { gate: [{ loading: one(p.gate === "loading"), missing: one(p.gate === "missing"), gone: [], failed: [] }] } : {}; // an id that isn't on this device still gets its gate screen
  const pkg = localize(a), id = pkg.utopia.id, name = nm(pkg), part = p?.part ?? "head", locked = !!p?.locked, solo = !!p?.one && !locked, pins = library.pinned().includes(id), put = archived().includes(id), now = library.dataState(id), crowd = people(library.sharedBase(id), library.shareOf(id));
  const gate = (k: string) => one(p?.gate === k);
  return {
    id, name, extras: (JSON.parse(p?.extra ?? "[]") as { key: string; label: string }[]).map(({ key, label }) => ({ key, label })), ...tile(pkg), emoji: iconOverride(id)?.emoji ?? "", ink: solo ? tint(pkg.utopia).ink : theme.color.text, swatches: theme.color.series.map((v) => ({ v, fill: appColor(v) })),
    open: p?.open ?? "", here: !!p?.here, pinned: pins, archive: !put, face: one(face),
    head: part === "head" ? [{ more: one(!locked), exit: one(locked && hasCode()), gear: one(locked && !hasCode()) }] : [],
    sheet: part === "head" || part === "menu" ? one(!locked || hasCode()) : [], // a locked app's sheet is the exit-code one
    demo: one(!locked), // "Show me": in the ⋯ menu of every app
    solo: one(solo), park: one(p?.run), undo: one(library.history(id).some((h) => h.why === WHY)),
    asks: [
      ...(!isLocked(id) && canLockHere() ? [{ key: "lock", label: w("Lock this app"), q: w("Lock {name}?", { name }), note: lost(), yes: w("Lock") }] : []),
      ...(isLocked(id) ? [{ key: "off", label: w("Turn off lock"), q: w("Turn off the lock on {name}?", { name }), note: w("Its data is stored and synced in the clear again."), yes: w("Turn off") }] : []),
      { key: "remove", label: t("menu.remove"), q: t("menu.removeQ", { app: name }), note: t("menu.removeNote"), yes: t("menu.remove") },
    ],
    bar: part === "bar" ? [{
      keep: one(demoState().asking === id, {}), // a demo just ended

      wont: wontWork(pkg, hereDevices()).map((text) => ({ text })),
      conflict: one(now.state === "conflicted", { label: `${STATE.conflicted.label()}${now.pending ? ` · ${now.pending}` : ""}` }), // the other states only in the menu's Sync
      faces: one(crowd.on, { label: w("Shared with {n} people: see who's in", { n: crowd.count }), members: crowd.members.slice(0, 5).map((m) => ({ name: m.name })) }),
      picked: one(p?.picked, { text: p?.note ? w("Picked up where you left off: {note}", { note: p.note }) : w("Picked up where you left off.") }),
    }] : [],
    foot: part === "foot" ? [{ empty: one(p?.empty && !locked && demoState().asking !== id, {}) }] : [], // nothing of its own yet: one quiet row under the app: Show me a demo, Try with sample data
    gate: part === "gate" ? [{ loading: gate("loading"), missing: gate("missing"), gone: gate("gone"), failed: gate("failed") }] : [],
  };
}, { warm: () => canUseFace().then((ok) => void (face = ok), () => undefined) });
ops("appframe", {
  shell: ["Open Utopia's own screens from an app shown as one app", "", () => (openShell(), void router.push("/"))],
  exit: ["Leave the one app Utopia is locked to for Settings, with the exit code or this device's check; returns what went wrong, or nothing", "pin?:string", async (a) => {
    if (!(await pass(a.pin ? String(a.pin) : undefined))) return a.pin ? w("That code doesn't match.") : w("It didn't open: try again.");
    router.push("/settings");
    return "";
  }, "string"],
  startOver: ["Start the app over from its first screen, not where it was left", "id:string", (a) => (endResume(String(a.id)), tell())],
  demo: ["Play the app's demo over a copy of it: nothing is saved", "id:string", (a) => startDemo(String(a.id))],
  sample: ["Add the app's sample rows to its data, tagged so Start fresh can remove just them", "id:string", (a) => loadSample(String(a.id))],
  keepSample: ["After a demo: keep its sample data", "id:string", (a) => loadSample(String(a.id))],
  startFresh: ["After a demo: remove only the sample rows (Undo is offered)", "id:string", (a) => (dismissAsk(), startFresh(String(a.id)))],
  retry: ["Try to open the app again", "", () => tell()],
  extra: ["Run one of the open app's own header actions (the ones its screen handed up to the ⋯ menu)", "key:string", (a) => runChrome(String(a.key))],
});
export const appframe = system("appframe", app);
