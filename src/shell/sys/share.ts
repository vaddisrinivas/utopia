import { router } from "expo-router";
import { Platform } from "react-native";
import { library, readPackage } from "@utopia/device/device";
import { drop, dropTargets, isAppFile, type Shared } from "@utopia/device/home";
import { ops, provide, system } from "../capabilities";
import { take } from "../incoming";
import { w } from "../strings/localize";
import { tile, lazyApp } from "./kit";
const app = lazyApp("share");

let bad = ""; // why a shared app file could not be opened
const shared = (p: Record<string, string> = {}): Shared => ({ text: p.text || undefined, url: p.url || undefined, file: p.file || undefined, name: p.name || undefined });

/** `/share?text=…&url=…&file=…&name=…`: what another app's Share menu sent (or a link on the web); pick which app keeps it. An app file goes to install instead, only one on this device or this site: a link must not make Utopia fetch from the network. */
provide("share", "What was shared with Utopia and the lists of your apps that can keep it, best fit first", (p) => {
  const s = shared(p), use = library.usage(), nothing = !s.text && !s.url && !s.file;
  const targets = nothing ? [] : dropTargets(library.all(), s, (id) => use[id]?.at ?? 0);
  return {
    none: targets.length || nothing ? [] : [{}],
    idle: nothing && !bad ? [{ note: Platform.OS === "web" ? w("Install Utopia from Chrome or Edge to share into it from other apps; Safari can't share into web apps.") : w("Share text, a link or a file to Utopia from another app, then pick which app keeps it.") }] : [],
    has: nothing ? [] : [{}],
    what: { name: s.name ?? "", text: s.text ?? "", url: s.url && s.url !== s.text ? s.url : "", file: s.file?.split("/").pop() ?? "" },
    note: bad ? [{ text: bad }] : [],
    targets: targets.map((t) => ({ app: t.app.utopia.id, key: t.key, title: t.app.name, sub: `${t.key} · ${w(t.n === 1 ? "1 item" : "{n} items", { n: t.n })}`, label: w("Save to {name} {key}", { name: t.app.name, key: t.key }), ...tile(t.app) })),
  };
}, { reset: (p) => { bad = ""; const s = shared(p); if (isAppFile(s) && (/^(file:|content:|blob:|\/(?![\\/]))/i.test(s.file!) || s.file!.startsWith(`${globalThis.location?.origin}/`))) void readPackage(s.file!).then((pkg) => take({ pkg }, "replace"), (e: Error) => void (bad = w("Couldn't add this app: {why}", { why: e.message.split("\n")[0] }))); } });
ops("share", {
  save: ["Keep what was shared in a list of an app, tell the inbox, and open the app", "app:string key:string", (a, p) => {
    const t = library.get(String(a.app));
    if (!t) return;
    const s = shared(p);
    if (!drop(t, String(a.key), s)) throw new Error(w("It wasn't saved in {name}: this device couldn't store it", { name: t.name })); // stays on screen
    library.note({ app: t.utopia.id, title: w("Saved to {name}", { name: t.name }), body: s.name || s.text || s.url || w("a file"), src: { kind: "system" } });
    router.replace({ pathname: "/app/[id]", params: { id: t.utopia.id } });
  }],
});
export const share = system("share", app);
