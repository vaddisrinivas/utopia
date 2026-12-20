import { router } from "expo-router";
import { ops, provide, system } from "../capabilities";
import { closeIntro, introWays } from "../introState";
import { lazyApp } from "./kit";
const app = lazyApp("intro");

/** The first-run welcome (shell/Intro.tsx holds it in a sheet): Start fresh, bring your apps from another device, or get them back with no device left. */
provide("intro", "The extra ways in that other features add under the two choices (Sign in with Google adds itself)", () => ({ ways: introWays.map((x, i) => ({ i, label: x.label, icon: x.icon ?? "" })) }));
ops("intro", {
  close: ["End the welcome", "", () => closeIntro()],
  go: ["End the welcome and open a screen of the shell", "to:string", (a) => (closeIntro(), router.push(String(a.to) as never))],
  way: ["Take one of the extra ways in", "i:number", (a) => introWays[Number(a.i)]?.onPress(closeIntro)],
});
export const intro = system("intro", app);
