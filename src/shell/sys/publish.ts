import * as Clipboard from "expo-clipboard";
import { toast } from "../../renderer/ui";
import { myRelay } from "../../../packages/runtime/connectors";
import { library } from "../../../packages/device/device";
import { type Format, isPublished, link, setFormat, stateOf } from "../../../packages/sync/publish";
import { typeOfList } from "../../../packages/blocks/types";
import app from "../../../apps/system/publish.utopia.json";
import { ops, provide, system } from "../capabilities";
import { w } from "../strings/localize";
import { tile } from "./kit";

const formats = (): { f: Format; label: string }[] => [{ f: "page", label: w("Web page") }, { f: "rss", label: w("RSS feed") }, { f: "ics", label: w("Calendar (ICS)") }, { f: "json", label: w("JSON") }];
/** The lists of an app you can publish: its shared keys, plus any top-level list in its data. */
const listsOf = (id: string) => { const data = library.data(id) ?? {}; return [...new Set([...(library.get(id)?.utopia.shares ?? []), ...Object.keys(data).filter((k) => Array.isArray(data[k]))])]; };

/** `/publish?app=…`: a list's data read-only on your relay: a web page, an RSS feed, an ICS calendar (event lists) and a JSON link, each on or off, by consent. */
provide("publish", "Each publishable list of your apps with its formats (on or off, the link) and whether a relay is set up", (p) => {
  const relay = myRelay(), shown = library.all().filter((a) => (!p?.app || a.utopia.id === p.app) && listsOf(a.utopia.id).length);
  const lists = shown.flatMap((a) => listsOf(a.utopia.id).map((key) => {
    const id = a.utopia.id, ev = typeOfList(a, key) === "event", s = stateOf(id, key), on = formats().filter((x) => (x.f !== "ics" || ev) && s?.formats[x.f]);
    return { id, key, title: `${a.name} — ${key}`, ...tile(a), state: isPublished(id, key) ? w("Public") : w("Not published"), relay: !!relay, formats: formats().filter((x) => x.f !== "ics" || ev).map((x) => ({ id, key, f: x.f, label: x.label, on: !!s?.formats[x.f], link: link(id, key, x.f), a11y: w("{label} for {name} {key}", { label: x.label, name: a.name, key }) })), copies: on.map((x) => ({ id, key, f: x.f, label: w("Copy {label}", { label: x.label }) })) };
  }));
  return { noRelay: relay ? [] : [{}], lists, none: lists.length ? [] : [{}] };
});
ops("publish", {
  toggle: ["Turn one format of a list on or off (pushes to the relay; the last one off revokes the link)", "id:string key:string f:string on:boolean", async (a) => {
    try { await setFormat(String(a.id), String(a.key), a.f as Format, !!a.on); } catch (e) { toast((e as Error).message); }
  }],
  copy: ["Copy a published list's link", "id:string key:string f:string", async (a) => {
    const url = link(String(a.id), String(a.key), a.f as Format);
    if (url) await Clipboard.setStringAsync(url).then(() => toast(w("Link copied — anyone with it can read this list")), () => toast(w("Couldn't copy the link")));
  }],
});
export const publish = system("publish", app);
