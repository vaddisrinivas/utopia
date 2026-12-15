import app from "../../../apps/system/devices.utopia.json";
import { defaultRelay } from "../../../packages/device/bundle";
import { library, whoAmI } from "../../../packages/device/device";
import { approveDevice, asks, devices as descriptors, info, recovery, recoverWith, removeDevice, rooms, turnOn } from "../../../packages/sync/devicesync";
import { ops, provide, system } from "../capabilities";
import { locale } from "../strings";
import { w } from "../strings/localize";
import { one, safe } from "./kit";

const cfg = () => library.syncConfig(), s = (v: unknown) => String(v ?? "").trim();
const line = (name: string, check: string) => w("{name} wants to join · code {check}", { name, check });

/** What a device says it is, in words: its roles and the surfaces it shows (blank for one that has not said, or whose descriptor failed its signature). */
const what = (d?: { roles?: string[]; surfaces?: string[] }) => (d ? `${w("Does: {roles}", { roles: (d.roles ?? []).map((x) => w(x)).join(", ") })} · ${w("Shows on: {surfaces}", { surfaces: (d.surfaces ?? []).map((x) => w(x)).join(", ") })}${d.roles?.includes("node") ? ` · ${w("Takes jobs")}` : ""}` : "");

/** Settings › Devices (devicekeys.ts): each device its own key. Approve a new one, remove a lost one, make a recovery key, or recover on a new device. */
provide("devices", "This library's device keys: status (a list of 0 or 1 per state) and each device with when it was last seen", () => {
  const c = cfg(), i = info(c), on = i.status === "on", ds = descriptors(c);
  return {
    off: one(c && rooms(c.relay) && i.status === "off"),
    waiting: one(i.status === "waiting", { text: w("Waiting for approval. On one of your other devices, open Settings › Devices and approve code {check}.", { check: i.check }) }),
    gone: one(i.status === "revoked"),
    on: one(on),
    recover: one(!on),
    list: i.devices.map((d) => ({ id: d.id, what: what(ds[d.id]), name: d.name, removable: one(!d.me), line: `${d.name}${d.me ? ` · ${w("This device")}` : ""} · ${d.seen ? w("last seen {when}", { when: new Date(d.seen).toLocaleString(locale()) }) : w("not seen yet")}` })),
  };
});
ops("devices", {
  enable: ["Turn device keys on for this library", "", safe(async () => {
    await turnOn(cfg(), whoAmI(), () => library.sync()); return w("✓ Device keys are on. Open Settings › Devices on your other devices to approve them.");
  }), "string"],
  asks: ["Devices asking to join, each with a line to show", "", async () => { try { return (await asks(cfg())).map((r) => ({ id: r.id, line: line(r.name, r.check) })); } catch { return []; } }, "array"],
  approve: ["Approve a device that asked to join", "id:string", safe(async (a) => { await approveDevice(cfg(), s(a.id)); return w("✓ Approved"); }), "string"],
  remove: ["Remove a lost device; the others follow on their next sync", "id:string", safe(async (a) => {
    const c = cfg(), name = info(c).devices.find((d) => d.id === s(a.id))?.name ?? "";
    await removeDevice(c, s(a.id)); void library.sync().catch(() => undefined); return w("✓ Removed {name}. Your other devices follow on their next sync.", { name });
  }), "string"],
  recovery: ["Make a recovery key", "", safe(() => recovery(cfg())), "string"],
  recover: ["Recover on a new device with a recovery key", "relay?:string key:string", safe(async (a) => {
    const relay = s(a.relay) || cfg()?.relay || defaultRelay() || "nostr";
    library.setSync({ relay, code: await recoverWith(relay, s(a.key), whoAmI()) });
    await library.sync();
    return w("✓ Recovered. This device is on your devices again: remove the lost ones.");
  }), "string"],
});
export const devices = system("devices", app, () => ({ relay: cfg()?.relay ?? (defaultRelay() || "nostr") }));
