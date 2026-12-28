import { library } from "@utopia/device/device";
import { deedsOf, undoDeed, type Deed } from "@utopia/device/deviceDeeds";
import { eraseToo } from "@utopia/device/orderRounds";
import { NOT_HERE, prove, type Act } from "@utopia/device/proof";
import { canRemove, devicesKnown } from "@utopia/device/startOver";
import { allMine, along, answerInstead, answerRemoval, comeBack, devices, info, joining, oldRecovery, recovery, recoveryBack, recoveryTyped, removeAfterAll, removeDevice, rooms, validRecovery } from "@utopia/sync/devicesync";
import { webPasskeySupported } from "@utopia/sync/webPasskey";
import { UserError } from "@utopia/util/say";
import { isOn, need } from "@utopia/util/switches";
import { readJson, ls, writeJson } from "@utopia/util/store";
import { timeout } from "@utopia/util/time";
import { ops, provide } from "../capabilities";
import { ago } from "../strings";
import { w } from "../strings/localize";
import { apart, fail, one } from "./kit";

/**
 * Settings › Devices: removing one of one's own devices (ADR 0168, 0172), and what comes after. The removal is first and waits for nothing; what the removed device did in the
 * last 14 days is looked through afterwards, can be left, and is found again after a restart. A removal made on another device is a question here.
 */
const cfg = () => library.syncConfig(), s = (v: unknown) => String(v ?? "").trim(), REVIEW = "utopia:review";
type Review = { devices: { id: string; name: string }[]; at: number };
/** `had`: the answer to "Could somebody else have had it open?"; "" until it is given. */
type Had = "" | "no" | "yes" | "unsure";
let ask: { id: string; name: string; ticks: Set<string>; newKey: boolean; had: Had; /** no list here, so nothing to remove: the names to choose from, for starting over */ known?: string[] } | null = null, typing = false, ways: ("key" | "unlock")[] = [], key = "", madeHere = false; // ways: how to go on where this device refused for want of an unlock; madeHere: the new key came with a removal, so this screen shows it
let found: { deeds: Deed[]; sure: boolean } | null = null, looking = 0; // looking: the removal whose deeds are being read; a later one doesn't wait for it
const review = () => readJson<Review | null>(REVIEW, null);
const sync = () => library.sync();

/** This device's own check; where there is none, the valid recovery key typed in. Asked anew each time. */
export async function mayI(act: Act, why: string, typed: unknown) {
  if ((await prove(act, why)) === "yes") return;
  if (!validRecovery() && (act === "recovery" || act === "approve" || !canRemove())) return; // the first key, the first devices, or no device keys at all: there is nothing to prove it with
  // The browser's own check exists but its switch is off, as it is until the person turns it on: say where. Nothing here turns it on.
  const off = await webPasskeySupported(), or = (text: string) => new UserError(off ? `${text} ${w("Or turn on Touch ID or Windows Hello in Settings › One app only › More.")}` : text), had = validRecovery();
  if (act === "remove") ways = [...(had ? [] : ["key" as const]), ...(off ? ["unlock" as const] : [])];
  if (!had) throw or(act === "remove" ? w("Nothing here can check that it's you, and you have no recovery key yet. Make one in Settings › Devices, write it down and type it back. Then remove the device with it.") : NOT_HERE());
  if (!s(typed)) { typing = true; throw or(w("Type your recovery key: this device has no unlock of its own.")); }
  if (!(await recoveryTyped(cfg(), s(typed)))) throw new UserError("That isn't your current recovery key");
  typing = false; ways = [];
}
/** Looks through what the removed devices did. It never holds up the removal: a failure only says that the list may not be complete. */
async function look() {
  const r = review();
  if (!r || looking === r.at) return;
  looking = r.at;
  try {
    const all = await Promise.all(r.devices.map((d) => timeout(deedsOf(d.id), 60_000, "took too long").catch(() => ({ deeds: [] as Deed[], sure: false }))));
    if (review()?.at === r.at) found = { deeds: [...new Map(all.flatMap((x) => x.deeds).map((d) => [d.id, d])).values()], sure: all.every((x) => x.sure) };
  } finally { if (looking === r.at) looking = 0; }
}
const DEED: Record<Deed["what"], (d: Deed) => string> = {
  share: (d) => w("Shared {name}", { name: d.name }), workspace: (d) => w("Shared the workspace {name}", { name: d.name }), page: (d) => w("Published a page: {name}", { name: d.name }),
  letIn: (d) => (d.who ? w("Let {who} into {name}", { who: d.who, name: d.name }) : w("Let someone into {name}", { name: d.name })),
  handed: (d) => w("Handed {name} over to {who}", { name: d.name, who: d.who ?? w("Someone") }),
};
const row = (d: Deed) => ({ id: d.id, line: DEED[d.what](d), sub: d.undone ? w("Undone") : (d.why ?? w("Seen {when}", { when: ago(d.seen) })), undo: one(!d.undone && d.undo === "yes", { id: d.id, line: DEED[d.what](d) }) });
function reviewed() {
  const r = review();
  if (!r) return [];
  const open = found?.deeds.filter((d) => !d.undone && d.undo === "yes") ?? [];
  return [{
    title: w("What {name} did in the last 14 days", { name: r.devices.map((d) => d.name).join(", ") }),
    note: !found ? w("Looking...") : found.deeds.length ? w("Undo what wasn't you.") : w("Nothing found."),
    unsure: one(found && !found.sure), all: one(open.length > 1), deeds: found?.deeds.map(row) ?? [],
  }];
}
const asking = () => {
  if (!ask) return [];
  const come = (names: string[]) => (names.length ? w("These come along: {names}.", { names: names.join(", ") }) : w("No other device comes along."));
  if (ask.known) return [{
    q: w("Start over with a new sync code?"), add: one(true), head: one(true, { text: w("Tick the devices you keep. Leave out the lost one.") }), along: ask.known.map((name) => ({ id: name, name, on: ask!.ticks.has(name) })),
    over: one(true, { text: w("There is no list of devices here to take a lost one off. With a new sync code it can't read what you save from then on, and brings nothing in. This device keeps a copy first. Nothing of yours is deleted."), kept: come([...ask.ticks]), acts: [{ erase: false, text: w("Start over") }] }),
  }];
  const others = along([ask.id]).filter((d) => d.id !== ask!.id), had = ask.had, old = had === "no" && oldRecovery(cfg()), on = isOn("erase") && rooms(cfg()?.relay ?? ""), stay = staying();
  return [{
    q: w("Remove {name}?", { name: ask.name }), key: one(typing && had), oldKey: one(old, { text: old, on: ask.newKey }),
    who: one(!had, { acts: [{ answer: "no", text: w("No") }, { answer: "yes", text: w("Yes") }, { answer: "unsure", text: w("Not sure") }] }), plain: one(had === "no", { erase: one(on), text: on ? w("It leaves your devices at once and can't read what you save from then on. What is on it stays there, unless you erase it too. This can't be undone here.") : w("It leaves your devices at once and can't read what you save from then on. What is on it stays there. This can't be undone here.") }),
    over: one(had && had !== "no", {
      text: w("Then whoever had it may have copied your sync code. Removing it isn't enough: you also start over with a new sync code. This device keeps a copy first, removes it and makes the new code. Nothing of yours is deleted."), kept: come(stay.map((d) => d.name)),
      acts: [{ erase: false, text: w("Remove and start over") }, ...one(isOn("erase"), { erase: true, text: w("Remove, erase it and start over") })], waits: one(isOn("erase")),
    }),
    head: one(had && others.length, { text: w("{name} let these devices in. The ticked ones go too.", { name: ask.name }) }), along: (had ? others : []).map((d) => ({ id: d.id, name: names([d.id])[0]!.name, on: ask!.ticks.has(d.id) })),
  }];
};
const question = (q: ReturnType<typeof joining>["held"][number]) => ({ id: q.id, line: q.line, answer: one(!q.no, { id: q.id }), refused: one(q.no), remove: one(q.no, { id: q.id, text: w("Remove {name}, it isn't yours", { name: q.name || w("One of your devices") }) }), key: one(typing) });
provide("removal", "Removing one of your devices: the one being asked about with those it let in, removals made elsewhere to answer, devices that haven't followed, and what the removed one did in the last 14 days", () => {
  const c = cfg(), i = info(c), on = i.status === "on";
  return {
    isAsk: !!ask, ask: asking(), typeKey: one(typing && !(ask?.had && !ask.known)), ways: ask ? ways.map((id) => ({ id, text: id === "key" ? w("Make a recovery key") : w("Open One app only") })) : [], questions: joining(c).held.map(question), review: reviewed(),
    waiting: i.waiting.map((d) => ({ id: d.id, node: one(nobodyThere(d.id), { id: d.id, text: w("{name} is waiting for your answer. Its jobs and backups are paused. Answer here if this device didn't make the removal and has been yours for 14 days.", { name: d.name }) }), text: `${d.at ? w("{name}: waiting since {when}.", { name: d.name, when: ago(d.at) }) : w("{name}: hasn't answered yet.", { name: d.name })} ${w("Until it follows, the removed device can still read what this one sends.")}` })),
    late: one(on && i.late), crowd: one(on && i.tooMany.length, { text: w("{names} let in more than 50 devices. Remove it.", { names: i.tooMany.join(", ") }) }), all: one(on && i.all), again: one(i.status === "revoked"),
    confirm: one(key), made: one(key && madeHere, { text: key }), // a recovery key was just made and isn't typed back yet
  };
}, { reset: () => close(), warm: () => void look() });

/** A home runner has no screen to answer on: one of its owner's other devices does it. */
const nobodyThere = (id: string) => devices(cfg())[id]?.surfaces.every((x) => x === "headless") ?? false;
/** One step at a time, and what went wrong as a sentence on the screen. */
const does = (f: (a: Record<string, unknown>) => unknown) => async (a: Record<string, unknown>) => { try { return s(await f(a)); } catch (e) { return fail(e); } };
/** The devices that stay when the one asked about goes with the ticked ones. */
const staying = () => info(cfg()).devices.filter((d) => ask && !d.me && d.id !== ask.id && !ask.ticks.has(d.id)).map(({ id, name }) => ({ id, name }));
/** What the open question asks for, after this device's own check; null when none is open. */
export async function agreed(typed: unknown) {
  const a = ask;
  if (!a) return null;
  await mayI("remove", a.known ? w("Starting over with a new sync code") : w("Remove {name}?", { name: a.name }), typed);
  if (a.known) return { who: [], keep: [...a.ticks], newKey: false };
  return { who: names([a.id, ...a.ticks]), keep: staying().map((d) => d.id), newKey: a.newKey };
}
export const close = () => { ask = null; typing = false; ways = []; };
/** Whether a step was refused for want of the recovery key: the screen it was taken on shows the field. */
export const wantsKey = () => typing;
/** On from a refusal: the first recovery key, made in the question itself, or the page with the switch for the browser's own check. Neither removes anything. */
async function way(id: string) {
  if (id === "unlock") { close(); (await import("expo-router")).router.push("/settings/lock"); }
  if (id !== "key") return;
  await mayI("recovery", w("Make a recovery key"), "");
  key = await recovery(cfg()); madeHere = true; ways = [];
}
const names = (ids: string[]) => { const all = apart(info(cfg()).devices); return ids.map((id) => ({ id, name: all.get(id) ?? "" })); };
async function remove(typed: unknown, erase: boolean) {
  if (erase) need("erase");
  const a = await agreed(typed);
  if (!a) return "";
  const { sent, text } = await takeOut(a.who, erase, a.newKey);
  afterwards();
  return [sent ? "" : w("Removed here. Your sync hasn't got it yet: it goes out at the next connection."), text].filter(Boolean).join(" ");
}
/** What follows a removal and holds nothing up: the next sync, the look at what the device did, near-by. */
export function afterwards() {
  void sync().catch(() => undefined).then(look);
  void import("@utopia/sync/nearbyHere").then((n) => n.startNearby()).catch(() => undefined);
}
/** The removal itself, once it was agreed to; `text` says what came of it. */
export async function takeOut(who: Review["devices"], erase: boolean, newKey: boolean) {
  const ids = who.map((d) => d.id), seen = info(cfg()).devices.map((d) => d.id);
  const wants = newKey && !!oldRecovery(cfg()), { also, sent, ended, recovery: made } = await removeDevice(cfg(), ids, erase ? eraseToo(ids) : undefined, seen, wants);
  if (made) { key = made; madeHere = true; }
  writeJson(REVIEW, { devices: [...(review()?.devices ?? []).filter((d) => !ids.includes(d.id)), ...who], at: Date.now() } satisfies Review); // a list still open keeps its devices
  ask = found = null;
  return { sent, text: [
    sent ? w("✓ Removed {name}. Your other devices follow on their next sync.", { name: who.map((d) => d.name).join(", ") }) : "",
    also.length ? w("Gone too, because it let them in: {names}.", { names: also.join(", ") }) : "", erase ? w("Erase: waiting for the device.") : "", ended, wants && !made ? w("The new recovery key couldn't be made. Tap Make a recovery key.") : "",
    w("If it was signed in to your storage, change that password now: until then it can still delete files or put changes there."),
  ].filter(Boolean).join(" ") };
}
async function answer(id: string, yes: boolean, typed: unknown) {
  const q = joining(cfg()).held.find((x) => x.id === id);
  if (!q) throw new UserError("There is nothing to answer here any more");
  await mayI("whichList", q.line, typed);
  await answerRemoval(cfg(), id, yes, q.outs, sync);
  return yes ? "" : w("Everything stays on this device, and it sends nothing until this is settled.");
}
async function undo(ids: string[]) {
  if (ids.some((id) => !found?.deeds.some((d) => d.id === id))) throw new UserError("That list changed: look again");
  let failed = 0;
  for (const id of ids) await undoDeed(id).catch((e) => { if (ids.length === 1) throw e; failed++; });
  await look();
  return failed ? w("{n} couldn't be undone. Try again.", { n: failed }) : "";
}
/** The Remove button: opens the question; nothing is removed by it. */
export const askAbout = does((a) => { const id = s(a.id), d = info(cfg()).devices.find((x) => x.id === id && !x.me); if (!d) throw new UserError("That device isn't on the list any more"); ask = { id, name: names([id])[0]!.name, newKey: true, had: "", ticks: new Set(along([id]).filter((x) => x.ticked && x.id !== id).map((x) => x.id)) }; typing = false; ways = []; });
/** Without a list there is nothing to remove: a lost device leads straight to starting over, and the person says which ones they keep. */
export const askLost = () => { ask = { id: "", name: "", newKey: false, had: "yes", ticks: new Set(), known: devicesKnown() }; typing = false; ways = []; };
/** A new recovery key, after this device's own check; it counts once it is typed back. */
export const makeKey = async (a: Record<string, unknown>) => { try { await mayI("recovery", w("Make a recovery key"), a.key); key = await recovery(cfg()); madeHere = false; return key; } catch (e) { return fail(e); } };
/** "No" was answered, so the removal is all there is; anything else starts over (startover.ts). */
const plain = () => { if (ask && ask.had !== "no") throw new UserError("Say first whether somebody else could have had it open"); };
ops("removal", {
  tick: ["Take a device along in the removal, or not; \"newKey\": make a new recovery key in the same step, or not", "id:string", (a) => { if (ask) { const id = s(a.id); if (id === "newKey") ask.newKey = !ask.newKey; else if (!ask.ticks.delete(id)) ask.ticks.add(id); } }],
  name: ["Add a device you keep that isn't named in the question, by its name", "name:string", (a) => { const n = s(a.name).slice(0, 60); if (ask?.known && n) { ask.known = [...new Set([...ask.known, n])]; ask.ticks.add(n); } }],
  had: ["Could somebody else have had it open: no, yes or unsure; \"\" asks again. Removes nothing", "answer:string", (a) => { if (ask && !ask.known) { ask.had = (["no", "yes", "unsure"] as const).find((x) => x === s(a.answer)) ?? ""; typing = false; ways = []; } }],
  no: ["Ask nothing more; nothing was removed", "", close],
  way: ["On from a refusal: key makes the first recovery key right here, unlock opens the page with the switch for the browser's own check. Removes nothing", "id:string", does((a) => way(s(a.id))), "string"],
  go: ["Remove it, after this device's own check; with erase its data is erased there too, once it has a connection", "erase?:boolean key?:string", does((a) => (plain(), remove(a.key, a.erase === true))), "string"],
  yes: ["The removal made on another device was you: follow it", "id:string key?:string", does((a) => answer(s(a.id), true, a.key)), "string"],
  refuse: ["The removal made on another device wasn't you: keep everything here and send nothing", "id:string key?:string", does((a) => answer(s(a.id), false, a.key)), "string"],
  instead: ["Answer yes for a device nobody sits at, about the removals this device follows itself", "id:string key?:string", does(async (a) => { await mayI("whichList", w("Answer yes for it"), a.key); await answerInstead(cfg(), s(a.id)); return w("✓ Answered. It goes on at its next connection."); }), "string"],
  mine: ["These devices are all yours (asked once after the update)", "key?:string", does(async (a) => { await mayI("approve", w("Are these all your devices?"), a.key); allMine(); }), "string"],
  send: ["Send a removal that hasn't gone out", "key?:string", does(async (a) => { await mayI("remove", w("Send the removal"), a.key); await removeAfterAll(); await sync(); }), "string"],
  again: ["Ask for a new place on your devices' list; the data here stays", "", does(async () => { comeBack(); await sync(); }), "string"],
  undo: ["Undo one thing the removed device did", "id:string", does((a) => undo([s(a.id)])), "string"],
  undoAll: ["Undo everything the removed device did that can be undone from here", "", does(() => undo((found?.deeds ?? []).filter((d) => !d.undone && d.undo === "yes").map((d) => d.id))), "string"],
  look: ["Look through what the removed device did again", "", does(look), "string"],
  done: ["Close the list of what the removed device did", "", () => { ls().removeItem(REVIEW); found = null; }],
  confirm: ["Type the new recovery key back; from then on it counts", "text:string", does(async (a) => { if (!(await recoveryBack(cfg(), s(a.text)))) throw new UserError("That isn't the key you just made"); key = ""; typing = !!ask && madeHere; madeHere = false; return w("✓ Your recovery key counts now. Keep it safe."); }), "string"],
});
