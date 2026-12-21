// Every system screen the design shots and the accessibility sweep visit (lane D5, D6): [name, route], and the device state a few of them need.
import { SECTION_META } from "../../src/shell/settings/catalog";

// every system screen (Settings groups and pages, Discover, Inbox, Find, Create, Share, Help ...) at phone, tablet and desktop, light and dark, into review/design-d5/.
export const SYSTEM: [string, string][] = [
  ["home", "/"], ["discover", "/discover"], ["inbox", "/inbox"], ["find", "/find"], ["settings", "/settings"], ...["you", "look", "access", "privacy", "sync", "apps", "assistant", "about"].map((g): [string, string] => [`settings-group-${g}`, `/settings/g/${g}`]),
  ...SECTION_META.filter((m) => !m.href).map((m): [string, string] => [`settings-${m.id}`, `/settings/${m.id}`]),
  ["games", "/games"], ["create", "/create"], ["share", "/share"], ["history", "/history"], ["conflicts", "/conflicts"], ["removed", "/removed"], ["doctor", "/doctor"], ["data", "/data"], ["docs", "/docs"], ["docs-page", "/docs/index"],
  ["lock-one-app", "/"], ["lock-settings", "/settings/lock"], ["app-locked", "/app/habits"], ["child-app", "/"], ["child-app-settings", "/settings/solo"], ["publish", "/publish"], ["open", "/open"], ["scan", "/scan"], ["live", "/live"], ["chat", "/chat"], ["design", "/design"], ["app-settings", "/app/habits/settings"], ["play", "/play/ABCD"], ["lost", "/nowhere"], ["intro", "/?intro=1"],
];
// Lane D6: the locked and child-app states are device settings; each screen sets its own before it loads.
const APP = JSON.stringify({ app: "habits", name: "Habits", icon: "target", color: "#6d28d9" });
export const SETUP: Record<string, string> = {
  "lock-one-app": `localStorage.setItem("utopia:lock", ${JSON.stringify(JSON.stringify({ app: "habits" }))})`,
  "lock-settings": `localStorage.setItem("utopia:lock", ${JSON.stringify(JSON.stringify({ app: "habits" }))})`,
  "app-locked": `localStorage.setItem("utopia:locks", ${JSON.stringify(JSON.stringify({ "habits": { w: "x" } }))})`,
  "child-app": `localStorage.setItem("utopia:solo", ${JSON.stringify(APP)}); localStorage.setItem("utopia:children", '["habits"]')`,
  "child-app-settings": `localStorage.setItem("utopia:children", '["habits"]')`,
};
