import { defaultRelay } from "@utopia/device/bundle";
import { library } from "@utopia/device/device";
import { log } from "@utopia/net/log";
import { desk } from "@utopia/device/deviceDesk";
import "./managed";
import { askAbout, makeKey, mayI } from "./removal";
import { canBe, harm } from "./startover";
import { bringOver, canRemove, hasSynced, mayMoveLocks, startingOver, takeRecovered } from "@utopia/device/startOver";
import { mayTakeCode } from "@utopia/device/notTheirs";
import { answerMatch, approveDevice, askList, asks, doubt, loseAll, devices as descriptors, info, recoverWith, recovered, rooms, turnOn, joining, what } from "@utopia/sync/devicesync";
import { deviceName } from "@utopia/runtime/descriptor";
import { heldOps, heldView } from "@utopia/sync/hold";
import { readable } from "@utopia/sync/sealed";
import { UserError } from "@utopia/util/say";
import { isOn } from "@utopia/util/switches";
import { ops, provide, system } from "../capabilities";
import { locale } from "../strings";
import { w } from "../strings/localize";
import { apart, one, safe, lazyApp } from "./kit";
const app = lazyApp("devices");

const cfg = () => library.syncConfig(), s = (v: unknown) => String(v ?? "").trim();
const line = (name: string, check: string) => w("{name} wants to join · code {check}", { name, check });

const held = heldOps(library);
/** While keys are off here: whether another device turned them on, asked now. A sync asks only every ten minutes, and until then this page said they were off. */
const ask = async () => { const c = cfg(); if (c && info(c).status === "off" && !startingOver()) await askList(c, deviceName()).catch(() => undefined); };

/** Settings › Devices (devicekeys.ts): each device its own key. Approve a new one, remove a lost one, make a recovery key, or recover on a new device. */
provide("devices", "This library's device keys: status (a list of 0 or 1 per state) and each device with when it was last seen", () => {
  const c = cfg(), i = info(c), on = i.status === "on", ds = descriptors(c);
  const names = apart(i.devices);
  return {
    warn: [w("Whoever holds this device can see, change and share everything of yours."), ...one(isOn("workspaceShareAndHandOver"), w("For a child or an employee, invite it to a workspace instead."))].join(" "),
    about: !canRemove() && hasSynced() ? w("Your devices meet here by one sync code, and no list of them is kept. If one is lost, start over with a new sync code. It still has what it already read, so change any passwords or keys it could see.") : w("Each device gets its own key. If one is lost, remove it here: your others get a new key and the lost one can't read what you save from then on. It still has what it already read, so change any passwords or keys it could see."),
    syncOff: [...one(!c && !library.folderAt(), { text: w("Sync is off. To add a device, open Settings › Sync & backup › Storage, choose All your devices, then Pair.") }), ...harm()],
    off: one(c && rooms(c.relay) && i.status === "off" && !startingOver()),
    ...joining(c),
    gone: one(i.status === "revoked"),
    on: one(on),
    recover: one(!on && !startingOver() && c?.relay !== "google" && !(!c && library.folderAt())), // neither has a recovery key
    doubt: one(!on && doubt()),
    readable: one(on && readable()), lose: one(loseAll(c), { text: loseAll(c) }),
    ended: heldView(),
    stale: one(on && i.stale),
    list: i.devices.map((x) => ({ ...x, name: names.get(x.id)! })).map((d) => ({ id: d.id, what: what(ds[d.id]), name: d.name, removable: one(!d.me, { id: d.id, name: d.name }), more: one(!d.me && desk(), { id: d.id, name: d.name }), line: `${d.name}${d.me ? ` · ${w("This device")}` : ""}${d.match ? ` · ${w("number {number}", { number: d.match })}` : ""} · ${d.fresh && !d.me ? w("added just now") : d.seen ? w("last seen {when}", { when: new Date(d.seen).toLocaleString(locale()) }) : w("not seen yet")}` })),
  };
}, { warm: ask });
ops("devices", {
  enable: ["Turn device keys on for this library", "", safe(async () => {
    await turnOn(cfg(), deviceName(), () => library.sync()); return `${w("✓ Device keys are on. Open Settings › Devices on your other devices to approve them.")} ${loseAll(cfg())}`;
  }), "string"],
  remove: ["Ask before removing one of your devices; shows whom it let in. Removes nothing yet", "id:string", askAbout, "string"],
  recovery: ["Make a recovery key, after this device's own check; it counts once it is typed back", "key?:string", makeKey, "string"],
  asks: ["Devices asking to join, each with a line to show", "", async () => { await library.sync().catch((e: unknown) => log("", "sync", `check for new devices: ${String(e)}`)); return (await asks(cfg())).map((r) => ({ id: r.id, line: line(r.name, r.check), can: canBe(r.id), plain: one(!canBe(r.id).length, { id: r.id }) })); }, "array"],
  approve: ["Approve a device that asked to join, after this device's own check", "id:string key?:string", safe(async (a) => { await mayI("approve", w("Approve this device?"), a.key); return approveDevice(cfg(), s(a.id)); }), "string"],
  answer: ["Compare the second number on a joining device: yes, no or check", "answer:string", safe((a) => answerMatch(cfg(), s(a.answer), bringOver)), "string"],
  inside: ["What a group of held changes would change, one line each", "id:string", (a) => held.inside(s(a.id)), "array"],
  take: ["Take a group of held changes into your library", "id:string", safe((a) => held.take(s(a.id))), "string"],
  drop: ["Drop a group of held changes for good (asks once more first)", "id:string", safe((a) => held.drop(s(a.id))), "string"],
  recover: ["Recover on a new device with a recovery key", "relay?:string key:string anyway?:boolean", safe(async (a) => {
    if (!s(a.key)) throw new UserError(w("Type your recovery key first."));
    const relay = s(a.relay) || cfg()?.relay || defaultRelay() || "nostr";
    mayTakeCode(""); // asked before the recovery puts this device on that list
    if (!(await mayMoveLocks())) return "";
    takeRecovered({ relay, code: await recoverWith(relay, s(a.key), deviceName(), a.anyway === true) });
    await library.sync();
    return recovered();
  }), "string"],
});
export const devices = system("devices", app, () => ({ relay: [cfg()?.relay ?? defaultRelay()].filter((r) => r !== "nostr").join("") }));
