// Home's one line for a new person: bring data in, pick apps, connect a device. Each opens a screen that is already there; nothing is installed, sent or asked for here.
import { hidden, starterIds } from "@utopia/device/bundle";
import { library } from "@utopia/device/device";
import { installed, nothingYet } from "@utopia/device/home";
import { ops, provide } from "../capabilities";
import { introSeen } from "../introState";
import { w } from "../strings/localize";
import { one } from "./kit";

let seen = ["", false] as [at: string, more: boolean];
/** Whether another device of this person has joined: the sync store names each device that wrote into it, this one too. Looked at once per round. */
export const others = () => {
  const at = `${library.syncedAt()}/${library.nearAt()}/${library.folderAt()}`;
  if (at !== seen[0]) seen = [at, at !== "0/0/0" && Object.values((library.nearWire() as { crdt: [[{ d?: [Record<string, [{ n?: [unknown] }]>] }]] }).crdt[0][0].d?.[0] ?? {}).filter(([d]) => d.n?.[0]).length > 1];
  return seen[1];
};
const KEY = "utopia:first"; // the offers still open, by id; not there: nobody new, all done, or closed
const OFFERS = [
  { id: "import", icon: "inbox-arrow-down-outline", label: "Bring your data in", to: "/settings/import", done: () => library.ids().some((id) => library.history(id).some((h) => /^Before an? (CSV )?import$/.test(h.why))) },
  { id: "apps", icon: "apps", label: "Pick apps", to: "/discover", done: () => library.ids().some((id) => !starterIds().includes(id)) },
  { id: "device", icon: "devices", label: "Connect a device", to: "/settings/storage?only=relay", done: others },
];
const keep = (l: typeof OFFERS) => (l.length ? localStorage.setItem(KEY, l.map((x) => x.id).join()) : localStorage.removeItem(KEY));
/** Start fresh was tapped: the line is for somebody new, not for a person with entries here (a shared app is somebody's, not theirs) or one who asked to see the welcome again. */
export const startLine = () => { if (!introSeen() && installed().every((a) => nothingYet(a) || library.shareOf(a.utopia.id))) keep(OFFERS.filter((x) => !hidden(x.to.slice(1).split("?")[0]))); };

provide("first", "What Home offers a new person until it is done or closed: bring data in, pick apps, connect a device", () => {
  const open = localStorage.getItem(KEY)?.split(",") ?? [], was = OFFERS.filter((x) => open.includes(x.id)), left = was.filter((x) => !x.done());
  if (left.length < was.length) keep(left); // what was done once is not offered again
  return { line: one(left.length, { offers: left.map(({ icon, label, to }) => ({ icon, label: w(label), to })) }) };
});
ops("first", { close: ["Close the line for a new person for good", "", () => keep([])] });
