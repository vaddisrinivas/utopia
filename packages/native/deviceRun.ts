// Where each device feature's op runs (deviceOps.ts registers them), and what a removed app leaves behind.
import { log } from "@utopia/net/log";
import type { Call } from "./registry";

type Ops = Record<string, (c: Call) => unknown>;
const live = () => import("./live"), alarm = () => import("./alarm"), track = () => import("./trackOps"), regions = () => import("./regions"), packs = () => import("./dataPacks"), contacts = () => import("./contactsBulk");
const WHERE: Record<string, () => Promise<{ ops: Ops }>> = {
  liveStart: live, liveUpdate: live, liveEnd: live, alarmSet: alarm, alarmCancel: alarm, trackStart: track, trackRoute: track, trackStop: track,
  mapRegionAdd: regions, mapRegions: regions, mapRegionRemove: regions, packInstall: packs, packList: packs, packRead: packs, packRemove: packs,
  contactsExport: contacts, contactsImport: contacts, contactsMerge: contacts,
  healthWrite: () => import("./healthWrite"), docOpen: () => import("./docView"), visionAsk: () => import("./vision"), transcribe: () => import("./transcribe"), graphLayout: () => import("./graphLayout"), nfcWrite: () => import("./nfcWrite"),
};
export const run = async (c: Call) => (await WHERE[c.kind]()).ops[c.kind](c);

/** An app was removed: its alarms and live status end, its recording stops, and the packs and map regions it downloaded go. One failing doesn't keep the others. */
export async function forget(app: string): Promise<void> {
  const done = await Promise.allSettled([live, alarm, track, regions, packs].map(async (m) => (await m()).forget(app)));
  for (const d of done) if (d.status === "rejected") log(app, "action", `a removed app's device feature: ${String(d.reason)}`);
}
