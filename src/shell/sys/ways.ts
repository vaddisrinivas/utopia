// Shared capability `ways`: the other ways to use an app (its base and presets, from the catalog), and getting one.
import { router } from "expo-router";
import { toast } from "../../renderer/ui";
import { PRESET_BASE, catalog } from "../../utopia/bundled";
import { library, type Listing } from "../../utopia/device";
import { waysOf } from "../../utopia/families";
import { ops, provide } from "../capabilities";
import { nm, w } from "../strings/localize";
import { tile } from "./kit";

let all: Listing[] = [];
provide("ways", "The route's app (`?id`): its other ways (base and presets), each with name, one-line example and its look; `none` when it has none", (p = {}) => {
  const list = waysOf(p.id ?? "", all, PRESET_BASE ?? {}).map((x) => ({ id: x.utopia.id, name: nm(x), example: x.description.split(/(?<=\.)\s/)[0], ...tile(x) }));
  return { list, none: list.length ? [] : [{}] };
}, { warm: () => catalog().then((x) => void (all = x)) });
ops("ways", {
  get: ["Open one of the ways, getting it first if needed", "id:string", async (a) => {
    const x = all.find((l) => l.utopia.id === a.id);
    if (!x) return;
    try {
      if (!library.get(x.utopia.id)) library.install(await library.fetchApp(x));
      router.push({ pathname: "/app/[id]", params: { id: x.utopia.id } });
    } catch (e) { toast(w("Couldn't get {name}: {p2}", { name: nm(x), p2: String((e as Error).message).split("\n")[0] })); }
  }],
});
