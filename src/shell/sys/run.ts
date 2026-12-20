import { router } from "expo-router";
import { Platform } from "react-native";
import { actionName } from "../../../packages/runner/schedule";
import { toast } from "../../renderer/ui";
import { library } from "../../../packages/device/device";
import { agree, refuse, runFromLink, runLink, type RunLink } from "../../../packages/runtime/runlink";
import { ops, provide, system } from "../capabilities";
import { w } from "../strings/localize";
import { lazyApp } from "./kit";
const app = lazyApp("run");

// the web app framed by another page (an Embed, any site) or opened by one: a link from there never runs anything
const framed = () => Platform.OS === "web" && (globalThis.top !== globalThis.self || !!globalThis.opener);
const NONE = "This link doesn't name an app and an action.";
let l: RunLink | null = null, no = NONE;
const go = async () => {
  if (no === "ask") agree(l!.app, l!.action);
  const r = await runFromLink(l!, framed());
  toast(r.ok ? `${library.get(l!.app)?.name} › ${actionName(l!.action)}: ${r.text}` : r.text);
  router.replace("/");
};

/** `/run/<app>/<action>?k=v` (and `utopia://run/…`): runs an app's action from Shortcuts, Tasker or an NFC tag, with a toast; asks the first time. */
provide("run", "The action a link asks to run, with its values, when it needs a yes first", () => {
  if (!l || no !== "ask") return { wait: [{}], ask: [] };
  const name = library.get(l.app)?.name ?? l.app;
  return { wait: [], ask: [{ title: w("Run {name} › {p2}?", { name, p2: actionName(l.action) }), note: w("A link asked to run this. Say yes once and links run it from now on, without asking. Switch links off for {name} in Settings → Your data.", { name }), args: Object.entries(l.event).map(([k, v]) => ({ k, v })) }] };
}, {
  reset: ({ run, ...q } = {}) => { l = runLink(run, q); no = l ? refuse(l, framed()) : NONE; },
  warm: () => (no === "ask" ? undefined : no ? void (toast(no), router.replace("/")) : go()),
});
ops("run", { go: ["Run the action the link named (after a yes the first time)", "", go] });
export const run = system("run", app);
