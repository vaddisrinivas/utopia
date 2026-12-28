// What is drawn around an open app (ADR 0036): its top bar's ⋯ menu (also the sidebar's long-press menu), the notes under the bar and the screens
// that stand in for one that can't open. The route (src/app/app/[id]) and useApp pass `?id=`, `part` (head, menu, bar, gate) and what they know:
// locked / one (Utopia is locked to it, or shown as it), run (it is running), here (this is its own screen), open (the menu starts open), picked / note, gate.
import { router } from "expo-router";
import { appColor, theme } from "@utopia/theme/theme";
import { WHY } from "@utopia/ai/aiedit";
import { canLockHere, isLocked } from "@utopia/sync/applock";
import { keepBeside, library } from "@utopia/device/device";
import { archived, iconOverride } from "@utopia/device/home";
import { canUseFace, hasCode, pass } from "@utopia/device/lock";
import { keepMine } from "@utopia/device/orderRounds";
import { openMine, opensBy } from "@utopia/device/openOwn";
import { NOT_HERE, prove } from "@utopia/device/proof";
import { answerRemoval, joining } from "@utopia/sync/devicesync";
import { heldBy, type HeldBy } from "@utopia/net/rules";
import { endResume } from "@utopia/device/resume";
import { people } from "@utopia/runtime/session/shared";
import { staysBehind } from "@utopia/device/sharePeople";
import { openShell, tint } from "@utopia/device/solo";
import { hereDevices, wontWork } from "@utopia/runtime/targets";
import { runChrome } from "@utopia/core/chrome";
import { ops, provide, system } from "../capabilities";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { removable } from "@utopia/runtime/demoData";
import { demoState, dismissAsk, loadSample, startDemo, startFresh } from "../demo";
import { t } from "../strings";
import { localize, nm, w } from "../strings/localize";
import { tell } from "@utopia/util/changes";
import { eraseAgain, heldView, startAnew } from "../held";
import { ENDED, takeHome } from "@utopia/device/shareRounds";
import "./library";
import "./removed";
import { stateLabel } from "./sync";
import { one, safe, tile, lazyApp } from "./kit";
const app = lazyApp("appframe");

let face = false;
/** The locked screen is all a device being erased shows; an erase that was stopped halfway, of Utopia or of a workspace, goes on from here. */
const WHY_HELD: Record<string, (name: string, h: HeldBy) => string> = {
  waits: (name, h) => w("{name} removed this device and wants it erased. That happens after {n} more days on which it is on.", { name, n: h.days ?? 0 }),
  confirm: (name) => w("{name} wants this device erased, but didn't know an order it has. It stays locked until someone confirms that or unlocks it on another device.", { name }),
  unlock: (name) => w("{name} wants this device erased. It has no screen lock, so nobody here could say no. It stays locked, nothing is deleted.", { name }),
  only: (name) => w("{name} wants this device erased, but it may hold the only complete copy of your data. It stays locked, nothing is deleted.", { name }),
};
const heldLine = (h: HeldBy | null) => {
  const name = h?.by || w("One of your devices");
  if (h?.erase) return w("This device is being erased.");
  if (h?.ws) return w("Locked by {name}, who manages this device. Only they can unlock it.", { name });
  return h?.why ? WHY_HELD[h.why]!(name, h) : h?.by ? w("Locked from {name}. Unlock it from any of your other devices.", { name }) : w("Unlock it from any of your other devices.");
};
/** The question about its own removal, while it can still be answered with no. */
const myRemoval = () => joining(library.syncConfig()).held.find((q) => q.me && !q.no);
/** The owner who locked it is gone: a way back to one's own things, with the sync code (`code`) or this device's own check. */
let warned = false; // they read that nothing can be asked here
const mineAgain = () => { const by = opensBy(); return one(by, { code: one(by === "code") }); };
async function openAgain(a: Record<string, unknown>) { const left = await openMine(String(a.code ?? ""), warned); warned = !!left; return left; }
const heldText = () => ({ text: opensBy() ? "" : heldLine(heldBy()), mine: mineAgain(), keep: one(!heldBy()?.erase && heldBy()?.why !== "unlock" && myRemoval()) });
/** "No, keep it": refuses the erase and the removal, and unlocks. */
async function keepIt() {
  const q = myRemoval();
  if (!q) return "";
  if ((await prove("whichList", q.line)) !== "yes") return NOT_HERE();
  keepMine();
  await answerRemoval(library.syncConfig(), q.id, false, q.outs, async () => undefined);
  await library.sync().catch(() => undefined); // it unlocks in the round; that round itself ends with "one of your devices removed another"
  return heldBy() ? "" : w("Everything stays on this device, and it sends nothing until this is settled.");
}
const lost = () => w("Then only this device's own check opens it: Face ID, Touch ID or its passcode. Your other devices get its key through sync. If every device holding the key is lost, its data is gone for good: nobody can recover it.");

/** The gate screen of an id that isn't on this device, or whose file can't be read. */
const gateWithout = (p: Record<string, string>) => { const g = (k: string) => p.gate === k; return { gate: [{ held: one(g("held"), { ...heldView(p), ...(p.state === "lock" && heldText()) }), loading: one(p.gate === "loading"), missing: one(g("missing")), removed: one(g("removed"), { at: library.trash().find((t) => t.id === p.id)?.at }), gone: one(g("gone")), failed: [], managed: [] }] }; };
/** Whether the app holds examples Clear can take away (not while a demo's own question is up), and the first sentence of what it is for. */
const shows = (a: UtopiaPackage, id: string, locked: boolean) => demoState().asking !== id && !locked && removable(a, library.data(id));
const purpose = (text = "") => text.split(/(?<=[.!?。])\s/)[0];
/** An app older than its data (`only`: the sentence that says so): the ⋯ menu's row for a copy of one's own, and the line above what else won't work here. */
const mineRow = (only: string | undefined, name: string) => (only ? [{ key: "mine", label: w("Keep mine as a copy"), q: w("Keep mine as a copy"), note: w("You get a second {name} with your data, and you can change that one. This one stays as it is.", { name }), yes: w("Keep mine as a copy") }] : []);
const wontLines = (only: string | undefined, pkg: UtopiaPackage) => [...(only ? [only] : []), ...wontWork(pkg, hereDevices())].map((text) => ({ text }));
provide("appframe", "The frame of an app: its name, how its top bar looks, the ⋯ menu's rows and what each asks first, the notes under the bar (what won't work here, a conflict, who it is shared with, where it was picked up) and the screens for one that can't open; ?id= and part", (p) => {
  const a = library.get(p?.id ?? "");
  if (!a) return p?.part === "gate" ? gateWithout(p) : {}; // an id that isn't on this device still gets its gate screen
  const pkg = localize(a), id = pkg.utopia.id, name = nm(pkg), part = p?.part ?? "head", locked = !!p?.locked, solo = !!p?.one && !locked, pins = library.pinned().includes(id), put = archived().includes(id), now = library.dataState(id), only = library.readOnly(id), crowd = people(library.sharedBase(id), library.shareOf(id));
  const gate = (k: string) => one(p?.gate === k);
  return {
    id, name, extras: (JSON.parse(p?.extra ?? "[]") as { key: string; label: string }[]).map(({ key, label }) => ({ key, label })), ...tile(pkg), emoji: iconOverride(id)?.emoji ?? "", ink: solo ? tint(pkg.utopia).ink : theme.color.text, swatches: theme.color.series.map((v) => ({ v, fill: appColor(v) })),
    stays: staysBehind(), open: p?.open ?? "", here: !!p?.here, pinned: pins, archive: !put, face: one(face),
    head: part === "head" ? [{ more: one(!locked), exit: one(locked && hasCode()), gear: one(locked && !hasCode()) }] : [],
    sheet: part === "head" || part === "menu" ? one(!locked || hasCode()) : [], // a locked app's sheet is the exit-code one
    demo: one(!locked), // "Show me": in the ⋯ menu of every app
    solo: one(solo), park: one(p?.run), undo: one(library.history(id).some((h) => h.why === WHY)),
    asks: [
      ...(!isLocked(id) && canLockHere() ? [{ key: "lock", label: w("Lock this app"), q: w("Lock {name}?", { name }), note: lost(), yes: w("Lock") }] : []),
      ...(isLocked(id) ? [{ key: "off", label: w("Turn off lock"), q: w("Turn off the lock on {name}?", { name }), note: w("Its data is stored and synced in the clear again."), yes: w("Turn off") }] : []),
      ...mineRow(only, name),
      { key: "remove", label: t("menu.remove"), q: t("menu.removeQ", { app: name }), note: t("menu.removeNote"), yes: t("menu.remove") },
    ],
    bar: part === "bar" ? [{
      keep: one(demoState().asking === id, {}), // a demo just ended
      examples: one(shows(a, id, locked), {}),
      wont: [...library.inbox().filter((n) => n.key === ENDED + id && !library.shareOf(id) && !takeHome(id)).slice(0, 1).map((n) => ({ text: `${n.title}. ${n.body}` })), ...wontLines(only, pkg)],
      conflict: one(now.state === "conflicted", { label: stateLabel(now, id) }), // the other states only in the menu's Sync
      faces: one(crowd.on, { label: w("Shared with {n} people: see who's in", { n: crowd.count }), members: crowd.members.slice(0, 5).map((m) => ({ name: m.name })) }),
      picked: one(p?.picked, { text: p?.note ? w("Picked up where you left off: {note}", { note: p.note }) : w("Picked up where you left off.") }),
    }] : [],
    foot: part === "foot" ? [{ empty: one(p?.empty && !locked && demoState().asking !== id, { what: purpose(pkg.description) }) }] : [], // nothing of its own yet: what the app is for, a demo, an example
    gate: part === "gate" ? [{ loading: gate("loading"), missing: gate("missing"), gone: gate("gone"), failed: gate("failed"), managed: gate("managed") }] : [],
  };
}, { warm: () => canUseFace().then((ok) => void (face = ok), () => undefined) });
ops("appframe", {
  startAnew: ["An erased device starts over", "", () => startAnew()],
  eraseAgain: ["Try again to erase what a held device still holds", "", () => eraseAgain()],
  shell: ["Open Utopia's own screens from an app shown as one app", "", () => (openShell(), void router.push("/"))],
  exit: ["Leave the one app Utopia is locked to for Settings, with the exit code or this device's check; returns what went wrong, or nothing", "pin?:string", async (a) => {
    if (!(await pass(a.pin ? String(a.pin) : undefined))) return a.pin ? w("That code doesn't match.") : w("It didn't open: try again.");
    router.push("/settings");
    return "";
  }, "string"],
  keep: ["No, keep it: refuse the erase of this device and its removal, after this device's own check", "", safe(keepIt), "string"],
  openOwn: ["Open the person's own things on a device whose manager locked it and was silent for 30 days: with the sync code, or this device's own check; returns what went wrong or is left to confirm", "code?:string", safe(openAgain), "string"],
  startOver: ["Start the app over from its first screen, not where it was left", "id:string", (a) => (endResume(String(a.id)), tell())],
  demo: ["Play the app's demo over a copy of it: nothing is saved", "id:string", (a) => startDemo(String(a.id))],
  sample: ["Add the app's sample rows to its data, tagged so Start fresh can remove just them", "id:string", (a) => loadSample(String(a.id))],
  keepSample: ["After a demo: keep its sample data", "id:string", (a) => loadSample(String(a.id))],
  startFresh: ["After a demo: remove only the sample rows (Undo is offered)", "id:string", (a) => (dismissAsk(), startFresh(String(a.id)))],
  mine: ["Keep an app that can only be read as a second app with its data, and open that one", "id:string", safe((a: Record<string, unknown>) => router.replace(`/app/${keepBeside(String(a.id))}` as never))],
  retry: ["Try to open the app again", "", () => tell()],
  extra: ["Run one of the open app's own header actions (the ones its screen handed up to the ⋯ menu)", "key:string", (a) => runChrome(String(a.key))],
});
export const appframe = system("appframe", app);
