import { library } from "../../utopia/device";
import { t } from "../strings";
import raw from "../../../apps/system/sources.utopia.json";
import { seeded, type Sys } from "./kit";

/** Settings › App sources: links to lists of app files; their apps show in Discover, and updates come from them. */
export const sources: Sys = {
  get app() { return seeded(raw, { text: library.sources().join("\n") }); },
  ops: {
    save: async (a) => {
      const list = String(a.text ?? "").split(/\s+/).filter((x) => /^https?:\/\//i.test(x));
      library.setSources(list);
      const got = await library.refresh();
      return [t("sources.got", { apps: got.length, n: list.length }), ...library.sourceWarnings()].join(". ");
    },
  },
};
