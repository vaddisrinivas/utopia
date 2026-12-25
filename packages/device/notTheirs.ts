// A device managed through a workspace is a member there, never one of its manager's own devices (ADR 0172): whoever is on that list sees everything of the manager's.
import { kept, ruling, type Rules } from "@utopia/net/rules";
import { info } from "@utopia/sync/devicesync";
import { UserError } from "@utopia/util/say";
import { library } from "./device";

const own = () => info(library.syncConfig());
const held = () => ruling().map(kept).filter((k) => !!k);
/** The ids on the list of one's own devices, for the limits a manager signs: a managed device knows by them whose list it is on. */
export const ownIds = () => own().devices.map((d) => d.id);
/** Whether these limits come from somebody whose own devices this one is among. */
const among = (r: Rules) => { const on = new Set(ownIds()); return !!r.own?.some((id) => on.has(id)); };
/** Before it agrees to be managed: not while it is on its manager's own list. */
export function notAmong(r: Rules) { if (among(r)) throw new UserError("This device is on {name}'s own list of devices. Remove it there first, then agree here.", { name: r.by }); }
/** The sync code here is its manager's: its person needn't know it. */
export const onTheirList = () => held().some((k) => among(k!.rules));
/** Before anything is sent or taken with one's own devices: this isn't the manager's own list, also once its person goes on without them. */
export function notTheirList() {
  const k = held().find((x) => among(x!.rules));
  if (k) throw new UserError("This device was added to its manager's own devices, so its own sync has stopped. Turn sync off here, and have {name} remove it from their list.", { name: k.rules.by });
}
/** Before a sync code from outside is used here: a device limited as a whole can't be added to anybody's own devices. */
export function mayTakeCode(code: string) {
  const k = held().find((x) => !x!.free && x!.rules.limits.scope === "all");
  if (k && code !== library.syncConfig()?.code) throw new UserError("This device is managed by {name}. It can't be added to anyone's own devices.", { name: k.rules.by });
}
