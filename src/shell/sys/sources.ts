import { library } from "../../../packages/device/device";
import { t } from "../strings";
import { ops, system } from "../capabilities";
import { lazyApp } from "./kit";
const app = lazyApp("sources");

/** Settings › App sources: links to lists of app files; their apps show in Discover, and updates come from them. */
ops("sources", {
  save: ["Save the typed source links and refresh the catalog; says how many apps came from how many sources", "text?:string", async (a) => {
    const list = String(a.text ?? "").split(/\s+/).filter((x) => /^https?:\/\//i.test(x));
    library.setSources(list);
    const got = await library.refresh();
    return [t("sources.got", { apps: got.length, n: list.length }), ...library.sourceWarnings()].join(". ");
  }, "string"],
});
export const sources = system("sources", app, () => ({ text: library.sources().join("\n") }));
