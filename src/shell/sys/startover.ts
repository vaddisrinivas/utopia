import { library } from "@utopia/device/device";
import { bringOver, cameOver, canRemove, finishOver, giveUpOver, goWithout, hasSynced, letOver, overCopy, overElsewhere, startingOver, startOver, takeNewCode, type OverStep } from "@utopia/device/startOver";
import { asLink } from "@utopia/runtime/session/findcode";
import { info, removeAfterAll } from "@utopia/sync/devicesync";
import { googleHarm } from "@utopia/sync/google";
import { BRAND } from "@utopia/util/brand";
import { tell } from "@utopia/util/changes";
import { UserError } from "@utopia/util/say";
import { isOn, need } from "@utopia/util/switches";
import { ls, readJson, writeJson } from "@utopia/util/store";
import { ops, provide } from "../capabilities";
import { ago, t } from "../strings";
import { w } from "../strings/localize";
import { fail, one } from "./kit";
import { afterwards, agreed, askLost, close, mayI, takeOut } from "./removal";

/**
 * Settings › Devices: starting over with a new sync code (ADR 0168), when somebody else may have had a removed device open. One press takes the copy, makes the removal and the new code;
 * what is left after that, or after the app was closed halfway, is named here until it is finished.
 */
type Out = { who: { id: string; name: string }[]; erase: boolean; removed?: true }; // the removal that belongs to it, until the new code is made
const OUT = "utopia:overOut", out = () => readJson<Out | null>(OUT, null), drop = () => ls().removeItem(OUT);
const cfg = () => library.syncConfig(), s = (v: unknown) => String(v ?? "").trim();
/** Nothing is begun; or a version before 2.8.12 took a mistyped code, where nobody can be waited for. */
const free = () => { const o = startingOver(); return !o || (!o.first && o.step === "sync"); }, lostOne = () => one(free() && !canRemove() && hasSynced() && (cfg() || library.folderAt()));
type Left = ReturnType<typeof startOver>;
/** What the copy on this device leaves out, in the backup's own words. */
const leaves = (n: Left) => {
  const what = (Object.keys(n) as (keyof Left)[]).filter((k) => n[k]).map((k) => t(`backup.${k}`, { n: n[k] }));
  return what.length ? w("The copy leaves out {what}. They stay on this device.", { what: what.join(", ") }) : "";
};
/** The removal, before the new code: afterwards nothing reaches the old list any more. Throws while it hasn't gone out, unless the person goes on without that. */
async function removal(anyway: boolean) {
  const o = out(), i = info(cfg());
  if (!o) return "";
  if (o.removed) {
    if (i.late && !anyway) { removeAfterAll(); await library.sync().catch(() => undefined); }
    if (info(cfg()).late && !anyway) throw new UserError("Removed here, but your sync can't be reached. Connect this device and tap Go on.");
    return "";
  }
  const who = o.who.filter((d) => i.devices.some((x) => x.id === d.id));
  if (!who.length) return ""; // another device was faster
  const erase = o.erase && isOn("erase"), r = await takeOut(who, erase, false);
  writeJson(OUT, { ...o, removed: true } satisfies Out);
  who.forEach((d) => goWithout(d.id)); // from an earlier try it may be among those to come along
  if (!r.sent && !anyway) throw new UserError("Removed here, but your sync can't be reached. Connect this device and tap Go on.");
  return [r.text, erase ? w("Once this device has the new code, it can't see whether the erase happened.") : ""].filter(Boolean).join(" ");
}
/** From where it stands as far as it goes without the person: the copy, the removal, the new code. */
let busy = false; // it is going on by itself: the screen says so, and offers nothing to tap
const onward: typeof steps = async (...a) => { busy = true; tell(); try { return await steps(...a); } finally { busy = false; } };
async function steps(keep: string[], anyway = false, without = false) {
  const said: string[] = [];
  if (startingOver()?.step !== "code") said.push(leaves(startOver(keep)));
  said.push(await removal(anyway));
  if (!(await takeNewCode(without))) throw new UserError("Nothing was changed yet: your apps are locked, and this device's check was refused. Tap Go on to try again.");
  drop();
  afterwards();
  return [...said, w("✓ This device has a new sync code.")].filter(Boolean).join(" ");
}
const STEP = {
  copy: () => w("This device hasn't kept its copy yet. Nothing has changed."),
  code: () => (out()?.removed || !out() ? w("The new sync code isn't made yet.") : w("{name} isn't removed yet, and the new sync code isn't made.", { name: out()!.who.map((d) => d.name).join(", ") })),
  join: () => w("Now let this device in: open Settings › Devices on the one that made the new code."),
  folder: (first) => (first ? w("Choose a new, empty folder in Settings › Storage. The old one stays as it is, sealed with the old code: change that storage's password.") : w("Choose the new folder in Settings › Storage, the one your first device uses now.")),
  devices: () => (!canRemove() ? w("Scan this with each of your other devices, or enter the new code there, then tick each one off here. Until a device has the new code, the lost one can read what it sends.") : w("Scan this with each of your other devices, or enter the new code there. Then approve it below. Enter the new code before you use {app} there again.", { app: BRAND.name })),
  paper: () => w("Make a new recovery key and type it back. The one you printed before opens nothing new: destroy it."),
  sync: () => w("One full sync is still missing."),
  done: (first) => (first ? w("Everything has the new code.") : w("This device has the new code.")),
} satisfies Record<OverStep, (first: boolean) => string>;
/** What a new code doesn't change, as sentences. */
function elsewhere() {
  const e = overElsewhere();
  return [
    e.shares.length ? w("Shared with others, each with its own code: {names}. The removed device keeps its place there: to shut it out, stop sharing and share again.", { names: e.shares.join(", ") }) : "",
    e.google ? w("The lost device can still get into your Google account until Google signs it out. It can't read the new file, but it can delete it. Your devices keep everything and tell you.") : "",
    e.folder && cfg() ? w("The folder {name} is still sealed with the old code. Choose a new, empty one, and change that storage's password.", { name: e.folder }) : "",
    e.backups ? w("Your backups lie at {place}. Change that password.", { place: e.backups }) : "",
    e.ai ? w("Make a new AI key with your provider, and enter it here.") : "",
    e.push ? w("Turn notifications on again on each phone.") : "",
  ].filter(Boolean).map((text) => ({ text }));
}
const link = () => { const c = cfg() ?? { relay: "", code: library.vaultCode() }; return asLink(`utopia-sync:${JSON.stringify({ relay: c.relay, code: c.code })}`, BRAND.domain); };
/** The removal is made and hasn't gone out: the person may go on all the same. */
const stuck = (step: string) => step === "code" && !!out()?.removed && info(cfg()).late;
const next = (step: OverStep) => (step === "copy" || step === "code" ? [{ id: "go", text: w("Go on") }] : step === "folder" ? [{ id: "folder", text: w("Open Storage") }] : step === "sync" ? [{ id: "sync", text: w("Sync now") }] : step === "done" ? [{ id: "finish", text: w("Finish, and delete the copy from before") }] : []);
/** The sync file in the Google account is gone, older or damaged: said as long as it is, above the way out of it, or with what to finish first. */
export const harm = () => {
  const c = cfg(), at = startingOver()?.step, moved = !!at && at !== "copy" && at !== "code", text = c?.relay === "google" ? googleHarm(c.code) : "";
  return one(text, { text: moved ? `${w(text)}. ${w("Finish this one first, without the devices still missing.")}` : w(text) });
};
provide("over", "Starting over with a new sync code: the step it is at, the devices still missing and what else to change; empty when there is none", () => {
  const o = startingOver();
  if (!o) return { on: [], lost: lostOne() };
  const { step, first, missing, lacks } = o, early = step === "copy" || step === "code", lack = step === "code" && lacks.length > 0;
  return { lost: lostOne(), on: [{
    title: w("Starting over with a new sync code"), since: w("Begun {when}. Not finished yet.", { when: ago(o.since) }), text: busy ? w("Working on it. This can take a minute or two.") : lack ? w("These files aren't on this device yet: {what}. A lost device may delete them where they are now. Connect this device and tap Go on to try again.", { what: lacks.map((x) => `${x.app} (${x.n})`).join(", ") }) : STEP[step](first),
    link: one(step === "devices", { url: link() }), missing: missing.map((d) => ({ id: d.id, text: w("{name} is still missing.", { name: d.name }), here: one(!canRemove(), { id: d.id }) })),
    paper: one(step === "paper"), next: busy ? [] : next(step), more: busy ? [] : [...one(lack, { id: "without", text: w("Go on without them") }), ...one(stuck(step), { id: "anyway", text: w("Go on without the connection") }), ...one(overCopy(), { id: "old", text: w("See the copy from before") }), ...one(early, { id: "stop", text: w("Don't start over") })],
    else: early ? [] : elsewhere(), elseHead: one(!early && elsewhere().length),
  }] };
});
/** For a device that asks to join meanwhile: which of the missing ones it can be. */
export const canBe = (ask: string) => { const o = startingOver(); return o?.first && o.step === "devices" ? o.missing.map((d) => ({ id: d.id, ask, text: w("This is {name}", { name: d.name }) })) : []; };

const does = (f: (a: Record<string, unknown>) => unknown) => async (a: Record<string, unknown>) => { try { return s(await f(a)); } catch (e) { return fail(e); } };
const goOn = (anyway: boolean, without = false) => {
  const at = startingOver();
  if (!at?.first || (at.step !== "copy" && at.step !== "code")) throw new UserError("Nothing is waiting for a choice");
  return onward([], anyway, without);
};
const DO: Record<string, () => unknown> = {
  go: () => goOn(false), anyway: () => goOn(true), without: () => goOn(false, true),
  stop: () => { if (!giveUpOver()) throw new UserError("The new sync code is already in use: this only goes forward"); drop(); },
  sync: async () => { await bringOver(); },
  folder: async () => { (await import("expo-router")).router.push("/settings/storage"); },
  finish: () => { if (!finishOver()) throw new UserError("Something is still missing"); },
  old: async () => { (await import("expo-router")).router.push("/settings/backup"); },
};
const under = (at: ReturnType<typeof startingOver>) => !!at?.first && !["copy", "code", "done"].includes(at.step);
/** A new code the person made without a removal: the same steps, with every other device to come along. */
export const startAnew = (relay: string, key: unknown): Promise<string> => does(async () => {
  if (under(startingOver())) throw new UserError("You are already starting over. Finish that first, in Settings › Devices. To remove a device at once, answer No.");
  if (relay !== cfg()?.relay) throw new UserError("Change one at a time: first the relay, then the code");
  if (!canRemove()) { (await import("expo-router")).router.push("/settings/devices"); return w("A new code means starting over. Settings › Devices asks which devices you keep."); }
  await mayI("remove", w("Starting over with a new sync code"), key);
  return `${await onward(info(cfg()).devices.filter((d) => !d.me).map((d) => d.id))} ${w("Settings › Devices says what is left to do.")}`;
})({});
ops("over", {
  lost: ["Where no list of devices is kept (device keys off, a Google account, a folder): open the question which devices the person keeps, before starting over. Changes nothing yet", "", () => { if (free() && !canRemove()) askLost(); }],
  begin: ["Remove the device being asked about and start over with a new sync code: keeps a copy, removes, makes the code; with erase its data is erased there too", "erase?:boolean key?:string", does(async (a) => {
    if (a.erase === true) need("erase");
    const q = await agreed(a.key);
    if (!q) return "";
    const was = out(), at = startingOver();
    if (under(at)) throw new UserError("You are already starting over. Finish that first, in Settings › Devices. To remove a device at once, answer No.");
    if (q.who.length) writeJson(OUT, { who: [...(was && !was.removed ? was.who : []), ...q.who], erase: a.erase === true || !!(was && !was.removed && was.erase) } satisfies Out);
    close();
    return onward(q.keep);
  }), "string"],
  do: ["One of the steps the screen offers: go (from where it stopped; it was agreed to when it began), anyway (also when the removal can't go out), stop (only as long as the old code is in use; a removal made stays), sync, finish (the copy from before goes) or old (open that copy in Settings › Backup)", "id:string", does((a) => (Object.hasOwn(DO, s(a.id)) ? DO[s(a.id)]!() : "")), "string"],
  letIn: ["Let one of the missing devices in on the new list", "id:string ask:string key?:string", does(async (a) => { await mayI("approve", w("Approve this device?"), a.key); return letOver(s(a.id), s(a.ask)); }), "string"],
  came: ["Where no list of devices is kept: this missing device has the new code now, says the person", "id:string", (a) => cameOver(s(a.id))],
  without: ["Go on without one of the missing devices; what it hasn't sent stays on it alone", "id:string", (a) => goWithout(s(a.id))],
});
