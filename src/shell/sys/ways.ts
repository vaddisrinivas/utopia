// Shared capability `ways`: the other ways to use an app (its base and presets, from the catalog), and getting one.
import { PRESET_BASE, catalog } from "../../../packages/device/bundled";
import type { Listing } from "../../../packages/device/device";
import { waysOf } from "../../../packages/device/families";
import { ops, provide } from "../capabilities";
import { nm } from "../strings/localize";
import { tile } from "./kit";
import { getAndOpen } from "./nav";

let all: Listing[] = [];
provide("ways", "The route's app (`?id`): its other ways (base and presets), each with name, one-line example and its look; `none` when it has none", (p = {}) => {
  const list = waysOf(p.id ?? "", all, PRESET_BASE ?? {}).map((x) => ({ id: x.utopia.id, name: nm(x), example: x.description.split(/(?<=\.)\s/)[0], ...tile(x) }));
  return { list, none: list.length ? [] : [{}] };
}, { warm: () => catalog().then((x) => void (all = x)) });
ops("ways", {
  get: ["Open one of the ways, getting it first if needed", "id:string", async (a) => {
    const x = all.find((l) => l.utopia.id === a.id);
    if (!x) return;
    await getAndOpen(x);
  }],
});
