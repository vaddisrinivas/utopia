import app from "../../../apps/system/devices.utopia.json";
import { defaultRelay } from "../../utopia/bundle";
import { library, whoAmI } from "../../utopia/device";
import { approveDevice, asks, info, recovery, recoverWith, removeDevice, rooms, turnOn } from "../../utopia/devicesync";
import { locale } from "../strings";
import { w } from "../strings/localize";
import { seeded, type Sys } from "./kit";

const cfg = () => library.syncConfig(), s = (v: unknown) => String(v ?? "").trim(), one = (on: unknown, x: object = {}) => (on ? [x] : []);
const fail = (e: unknown) => `✗ ${(e as Error).message}`;
const line = (name: string, check: string) => w("{name} wants to join · code {check}", { name, check });

/** Settings › Devices (devicekeys.ts): each device its own key. Approve a new one, remove a lost one, make a recovery key, or recover on a new device. */
export const devices: Sys = {
  get app() { return seeded(app, { relay: cfg()?.relay ?? (defaultRelay() || "nostr") }); },
  state: () => {
    const c = cfg(), i = info(c), on = i.status === "on";
    return {
      off: one(c && rooms(c.relay) && i.status === "off"),
      waiting: one(i.status === "waiting", { text: w("Waiting for approval. On one of your other devices, open Settings › Devices and approve code {check}.", { check: i.check }) }),
      gone: one(i.status === "revoked"),
      on: one(on),
      recover: one(!on),
      list: i.devices.map((d) => ({ id: d.id, name: d.name, removable: one(!d.me), line: `${d.name}${d.me ? ` · ${w("This device")}` : ""} · ${d.seen ? w("last seen {when}", { when: new Date(d.seen).toLocaleString(locale()) }) : w("not seen yet")}` })),
    };
  },
  ops: {
    enable: async () => {
      try { await turnOn(cfg(), whoAmI(), () => library.sync()); return w("✓ Device keys are on. Open Settings › Devices on your other devices to approve them."); } catch (e) { return fail(e); }
    },
    asks: async () => { try { return (await asks(cfg())).map((r) => ({ id: r.id, line: line(r.name, r.check) })); } catch { return []; } },
    approve: async (a) => { try { await approveDevice(cfg(), s(a.id)); return w("✓ Approved"); } catch (e) { return fail(e); } },
    remove: async (a) => {
      const c = cfg(), name = info(c).devices.find((d) => d.id === s(a.id))?.name ?? "";
      try { await removeDevice(c, s(a.id)); void library.sync().catch(() => undefined); return w("✓ Removed {name}. Your other devices follow on their next sync.", { name }); } catch (e) { return fail(e); }
    },
    recovery: async () => { try { return await recovery(cfg()); } catch (e) { return fail(e); } },
    recover: async (a) => {
      const relay = s(a.relay) || cfg()?.relay || defaultRelay() || "nostr";
      try {
        const code = await recoverWith(relay, s(a.key), whoAmI());
        library.setSync({ relay, code });
        await library.sync();
        return w("✓ Recovered. This device is on your devices again: remove the lost ones.");
      } catch (e) { return fail(e); }
    },
  },
};
