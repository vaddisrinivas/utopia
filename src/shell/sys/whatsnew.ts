// What's new: shown once on Home after an update (a card, then Settings › What's new), never to a brand-new person (they get the welcome).
import expo from "../../../app.json";
import { whatsNew } from "@utopia/device/whatsnew";
import { ops, provide, system } from "../capabilities";
import { w } from "../strings/localize";
import { one, lazyApp } from "./kit";
const app = lazyApp("whatsnew");

const KEY = "utopia:whatsnew", INTRO = "utopia:intro", news = whatsNew(expo.expo.version), RELEASE = news.release;
const store = () => globalThis.localStorage as Storage | undefined;
if (store() && !store()!.getItem(INTRO) && !store()!.getItem(KEY)) store()!.setItem(KEY, RELEASE); // a first launch: the welcome comes first, this is for people who update
const seen = () => store()?.getItem(KEY) === RELEASE;
const done = () => { store()?.setItem(KEY, RELEASE); };

provide("whatsnew", "What is new in this release, and whether to point it out on Home (once after an update)", () => ({
  release: RELEASE,
  due: one(!seen()),
  items: news.items.map((i) => ({ ...i, title: w(i.title), text: w(i.text) })),
}));
ops("whatsnew", { seen: ["Mark this release's news as read, so Home stops pointing at it", "", done] });
export const whatsnew = system("whatsnew", app);
