// Every system screen the accessibility sweep visits (lane D6): [name, route].
import { SECTION_META } from "../../src/shell/settings/catalog";

// every system screen (Settings groups and pages, Discover, Inbox, Find, Create, Share, Help ...) at phone, tablet and desktop, light and dark.
export const SYSTEM: [string, string][] = [
  ["home", "/"], ["discover", "/discover"], ["inbox", "/inbox"], ["find", "/find"], ["settings", "/settings"], ...["you", "look", "access", "privacy", "sync", "apps", "assistant", "about"].map((g): [string, string] => [`settings-group-${g}`, `/settings/g/${g}`]),
  ...SECTION_META.filter((m) => !m.href).map((m): [string, string] => [`settings-${m.id}`, `/settings/${m.id}`]),
  ["games", "/games"], ["create", "/create"], ["share", "/share"], ["history", "/history"], ["conflicts", "/conflicts"], ["removed", "/removed"], ["doctor", "/doctor"], ["data", "/data"], ["docs", "/docs"], ["docs-page", "/docs/index"],
  ["lock-one-app", "/"], ["lock-settings", "/settings/lock"], ["app-locked", "/app/habits"], ["child-app", "/"], ["child-app-settings", "/settings/solo"], ["publish", "/publish"], ["open", "/open"], ["scan", "/scan"], ["live", "/live"], ["chat", "/chat"], ["design", "/design"], ["app-settings", "/app/habits/settings"], ["play", "/play/ABCD"], ["lost", "/nowhere"], ["intro", "/?intro=1"],
];
