import { router } from "expo-router";
import { tell } from "@utopia/util/changes";
import { ops, provide, system } from "../capabilities";
import { closeIntro, introWays, markIntro } from "../introState";
import { startLine } from "./first";
import { lazyApp } from "./kit";
const app = lazyApp("intro");

/** The first-run welcome (shell/Intro.tsx holds it in a sheet): Start fresh, bring your apps from another device, or get them back with no device left. */
/** Start fresh, or another way in that finished: this device is not asked again. */
const answered = () => (markIntro(), closeIntro());
provide("intro", "The extra ways in that other features add under the two choices (Sign in with Google adds itself)", () => ({ ways: introWays.map((x, i) => ({ i, label: x.label, icon: x.icon ?? "" })) }));
ops("intro", {
  close: ["End the welcome", "", () => (startLine(), answered(), tell())],
  go: ["End the welcome and open a screen of the shell", "to:string", (a) => (closeIntro(), router.push(String(a.to) as never))],
  way: ["Take one of the extra ways in", "i:number", (a) => introWays[Number(a.i)]?.onPress(answered)],
});
export const intro = system("intro", app);
