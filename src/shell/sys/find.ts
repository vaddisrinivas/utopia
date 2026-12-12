import { nm } from "../strings/localize";
import { router } from "expo-router";
import { publishOSIndex } from "../../../packages/native/osSearch";
import { isLocked } from "../../utopia/applock";
import { installed } from "../../utopia/home";
import { buildIndex, groupByApp, osItems, searchIndex, type IndexItem } from "../../utopia/search";
import app from "../../../apps/system/find.utopia.json";
import type { Sys } from "./kit";

let index: IndexItem[] | undefined; // built once per visit (and offered to the OS); small, so not rebuilt per keystroke
const built = () => (index ??= buildIndex(installed()));
const one = <T>(on: unknown, x: T) => (on ? [x] : []);

/** `/find?q=…`: search inside every app, one index over the list items of apps you allowed, results grouped by app; a tap opens the item. */
export const find: Sys = {
  app,
  reset: () => void (index = undefined), // each visit builds afresh: nothing from the last one shows first
  warm: () => void publishOSIndex(osItems(built())).catch(() => undefined),
  state: (p = {}) => {
    const live = built().filter((it) => !isLocked(it.appId)); // locked since it was built: gone at once
    const q = (p.q ?? "").trim(), groups = groupByApp(searchIndex(live, q), installed()), empty = !live.length;
    return {
      none: one(empty, {}), hint: one(!empty && !q, {}), miss: one(q && !groups.length, { q }),
      groups: groups.map(({ app: a, items }) => ({
        name: nm(a), icon: a.utopia.icon ?? "", color: a.utopia.color ?? "", n: String(items.length),
        items: items.map((it) => ({ app: it.appId, id: it.id, title: it.title, sub: it.fields.length ? `${it.typeLabel ? `${it.typeLabel} · ` : ""}${it.fields.slice(0, 3).map((f) => `${f.label}: ${f.value}`).join(" · ")}` : (it.typeLabel ?? "") })),
      })),
    };
  },
  ops: { open: (a) => router.push({ pathname: "/app/[id]", params: { id: String(a.app), item: String(a.id) } }) },
};
