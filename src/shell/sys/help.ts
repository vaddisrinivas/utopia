import { router } from "expo-router";
import { showIntro } from "../introState";
import { ops, system } from "../capabilities";
import { lazyApp } from "./kit";
const app = lazyApp("help");

/** Settings › Help: the user guide and reference at /docs (bundled, so it opens offline too), and the first-run intro again. */
ops("help", {
  intro: ["Show the first-run intro again", "", () => showIntro()],
  open: ["Open the guide, or the reference with to=reference", "to?:string", (a) => router.push(`/docs${a.to === "reference" ? "/reference/index" : ""}` as never)],
});
export const help = system("help", app);
