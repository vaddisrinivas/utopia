// The desk of Settings › Devices (deviceDesk.ts), filled in: one's own devices over the device list, managed ones over their workspace (ADR 0172).
import { log } from "@utopia/net/log";
import { info } from "@utopia/sync/devicesync";
import { isOn } from "@utopia/util/switches";
import { library } from "./device";
import { setDesk, type Managed } from "./deviceDesk";
import { agree, asked, askedAnew, asking, inviteTo, letIn, moveTo, orderTo, place, removeFrom, renameTo, saveGroup, wsName, type Dev } from "./managedRounds";
import { giveOrder, orderOn, removedWithOrder } from "./orderRounds";
import { others } from "./workspace";
import { handIn, shareOf } from "./workspaceShare";

const ofOwn = (id: string): Managed["order"] => { const o = orderOn(id); return o && { ...o, at: o.order.at, by: o.order.by.name, did: o.did, done: ["locked", "opened", "erased"].includes(o.did) }; };
const own = (): Managed[] => {
  const on = info(library.syncConfig());
  return on.status === "off" ? [] : [...on.devices.filter((d) => !d.me).map((d): Managed => ({ id: d.id, ws: "", name: d.name, ...(d.seen && { seen: d.seen }), order: ofOwn(d.id) })), ...removedWithOrder().map((d): Managed => ({ ...d, ws: "", gone: true, order: ofOwn(d.id) }))];
};
const theirs = (ws: string, id: string, d: Dev): Managed => ({ id, ws, name: d.name, group: d.group, ...(d.seen && { seen: d.seen }), report: d.report, ...(d.gone && { gone: true }), ...(!d.in && !d.gone && { joining: true }),
  ...(d.order && d.order.what !== "agree" && { order: { what: d.order.what, at: d.order.at, by: "", did: d.order.told?.did ?? "", left: d.order.told?.left, lost: d.order.told?.dropped, pages: d.order.told?.pages, done: !!d.order.told && d.order.told.did !== "left" } }) });
const places = () => (isOn("managed") ? others() : []).filter((r) => shareOf(r.id)?.role === "owner" || !shareOf(r.id)).map((r) => ({ ws: r.id, name: wsName(r.id) }));

setDesk({
  places,
  devices: () => [...own(), ...places().flatMap(({ ws }) => Object.entries(place(ws).devices).filter(([, d]) => !(d.gone && d.in && d.order?.told?.did === "erased") && !askedAnew(ws, d)).map(([id, d]) => theirs(ws, id, d)))],
  groups: (ws) => place(ws).groups,
  saveGroup, invite: inviteTo, asking, letIn: (d) => letIn(d.ws, d.id),
  rename: (d, name) => renameTo(d.ws, d.id, name),
  move: (d, group) => moveTo(d.ws, d.id, group),
  remove: (d) => removeFrom(d.ws, d.id),
  order: async (d, what) => {
    await (d.ws ? orderTo(d.ws, d.id, what) : giveOrder(d.id, what));
    void library.sync().catch((e) => log("", "sync", (e as Error).message)); // the order lies on the relay already; this only looks for news
  },
  asked, agree, leave: handIn,
});
