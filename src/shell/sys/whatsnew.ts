// What's new: shown once on Home after an update (a card, then Settings › What's new), never to a brand-new person (they get the welcome).
import { ops, provide, system } from "../capabilities";
import app from "../../../apps/system/whatsnew.utopia.json";
import { w } from "../strings/localize";
import { one } from "./kit";

const KEY = "utopia:whatsnew", INTRO = "utopia:intro", RELEASE = "2.7";
const store = () => globalThis.localStorage as Storage | undefined;
if (store() && !store()!.getItem(INTRO) && !store()!.getItem(KEY)) store()!.setItem(KEY, RELEASE); // a first launch: the welcome comes first, this is for people who update
const seen = () => store()?.getItem(KEY) === RELEASE;
const done = () => { store()?.setItem(KEY, RELEASE); };

provide("whatsnew", "What is new in this release, and whether to point it out on Home (once after an update)", () => ({
  release: RELEASE,
  due: one(!seen()),
  items: [
    { icon: "play-circle-outline", title: w("Show me a demo"), text: w("Every app can explain itself in a short guided demo, from its ⋯ menu.") },
    { icon: "numeric-1-circle-outline", title: w("A clear start"), text: w("Apps open empty with one first step. Sample data comes only with a demo, and Start fresh removes just that.") },
    { icon: "note-text-outline", title: w("A better Notes editor"), text: w("Notes is rebuilt on a proven editor: blocks, formulas and linked pages.") },
    { icon: "view-grid-outline", title: w("Home and widgets"), text: w("Home is a screen you can shape, and widgets follow the apps they show.") },
  ],
}));
ops("whatsnew", { seen: ["Mark this release's news as read, so Home stops pointing at it", "", done] });
export const whatsnew = system("whatsnew", app);
