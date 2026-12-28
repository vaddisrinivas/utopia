import * as Clipboard from "expo-clipboard";
import { toast } from "@utopia/core/ui";
import { myRelay } from "@utopia/runtime/connectors";
import { library } from "@utopia/device/device";
import { didPublish } from "@utopia/device/deviceDeeds";
import { type Format, isPublished, link, published, push, setFormat, stateOf } from "@utopia/sync/publish";
import { typeOfList } from "@utopia/blocks/types";
import { ops, provide, system } from "../capabilities";
import { said, w } from "../strings/localize";
import { tile, lazyApp } from "./kit";
const app = lazyApp("publish");

const formats = (): { f: Format; label: string }[] => [{ f: "page", label: w("Web page") }, { f: "rss", label: w("RSS feed") }, { f: "ics", label: w("Calendar (ICS)") }, { f: "json", label: w("JSON") }];
/** The lists of an app you can publish: its shared keys, plus any top-level list in its data. */
const listsOf = (id: string, pub: ReturnType<typeof published>) => { const data = library.data(id) ?? {}; return [...new Set([...(library.get(id)?.utopia.shares ?? []), ...Object.keys(data).filter((k) => Array.isArray(data[k])), ...pub.filter((x) => x.app === id).map((x) => x.key)])]; };

/** `/publish?app=…`: a list's data read-only on your relay: a web page, an RSS feed, an ICS calendar (event lists) and a JSON link, each on or off, by consent. */
provide("publish", "Each publishable list of your apps with its formats (on or off, the link) and whether a relay is set up", (p) => {
  const relay = myRelay(), pub = published(), shown = library.all().filter((a) => (!p?.app || a.utopia.id === p.app) && listsOf(a.utopia.id, pub).length);
  const lists = shown.flatMap((a) => listsOf(a.utopia.id, pub).map((key) => {
    const id = a.utopia.id, ev = typeOfList(a, key) === "event", s = stateOf(id, key), on = formats().filter((x) => (x.f !== "ics" || ev) && s?.formats[x.f]);
    return { id, key, title: `${a.name} — ${key}`, ...tile(a), again: isPublished(id, key) ? [{ id, key }] : [], state: isPublished(id, key) ? w("Public") : w("Not published"), relay: !!relay, formats: formats().filter((x) => x.f !== "ics" || ev).map((x) => ({ id, key, f: x.f, label: x.label, on: !!s?.formats[x.f], link: link(id, key, x.f), a11y: w("{label} for {name} {key}", { label: x.label, name: a.name, key }) })), copies: on.map((x) => ({ id, key, f: x.f, label: w("Copy {label}", { label: x.label }) })) };
  }));
  for (const { app: id, key } of pub.filter((x) => !library.get(x.app) && (!p?.app || x.app === p.app))) { // its app is gone, its page isn't: one switch takes it down
    const on = formats().filter((x) => stateOf(id, key)?.formats[x.f]), label = on.map((x) => x.label).join(", "), f = on[0].f, name = library.trash().find((x) => x.id === id)?.pkg.name ?? id;
    lists.push({ id, key, title: `${name} — ${key}`, again: [], icon: "", glyph: "", color: "", url: "", state: w("Public"), relay: !!relay, formats: [{ id, key, f, label, on: true, link: link(id, key, f), a11y: w("{label} for {name} {key}", { label, name, key }) }], copies: [] });
  }
  return { noRelay: relay ? [] : [{}], lists, none: lists.length ? [] : [{}] };
});
ops("publish", {
  toggle: ["Turn one format of a list on or off (pushes to the relay; the last one off revokes the link)", "id:string key:string f:string on:boolean", async (a) => {
    try { await setFormat(String(a.id), String(a.key), a.f as Format, !!a.on); didPublish(String(a.id), String(a.key)); } catch (e) { toast(said(e, false)); }
  }],
  again: ["Send a published list's rows as they are now; its links stay the same", "id:string key:string", async (a) => {
    try { if (await push(String(a.id), String(a.key))) { didPublish(String(a.id), String(a.key)); toast(w("Up to date")); } } catch (e) { toast(said(e, false)); }
  }],
  copy: ["Copy a published list's link", "id:string key:string f:string", async (a) => {
    const url = link(String(a.id), String(a.key), a.f as Format);
    if (url) await Clipboard.setStringAsync(url).then(() => toast(w("Link copied — anyone with it can read this list")), () => toast(w("Couldn't copy the link")));
  }],
});
export const publish = system("publish", app);
