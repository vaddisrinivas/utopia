// Settings' landing (`/settings`): the sections the shell profile shows, grouped by category, plus the rows installed apps add (contributes.settings). Search is the app's own.
import { hidden } from "../../../packages/device/bundle";
import { contributing } from "../../../packages/device/home";
import { settingsOf } from "../../../packages/runtime/contributes";
import { ops, provide, system } from "../capabilities";
import { byCategory, listed, search, type Category } from "../settings/catalog";
import { theme, DEFAULT_LOOK } from "../../renderer/theme";
import expo from "../../../app.json";
import { ago } from "../../renderer/asof";
import { library, whoAmI } from "../../../packages/device/device";
import { isLocked } from "../../../packages/device/applock";
import { plan } from "../../../packages/sync/backups";
import { myServers } from "../../../packages/runtime/connectors";
import { info } from "../../../packages/sync/devicesync";
import { lockedApp } from "../../../packages/device/lock";
import { diag } from "../../../packages/sync/syncStatus";
import { lang, langName, locale, t, type StringKey } from "../strings";
import { now } from "./shared";
import { w, word } from "../strings/localize";
import "./shared";
import { lazyApp } from "./kit";
const app = lazyApp("sections");

let q = ""; // what is typed in the search field
const n = (k: number, one: string, many: string) => w(k === 1 ? one : many, { n: k });
const join = (...x: (string | false | undefined)[]) => x.filter(Boolean).join(" · ");
/** Each group's one line is its live state (never the group's own name or a list of its sections): ADR 0053, docs/design/settings.md. */
const NOW: Record<Category, () => string> = {
  you: () => { const c = library.syncConfig(), k = c ? info(c).devices.length : 0; return join(whoAmI(), k > 1 && n(k, "{n} device", "{n} devices")); },
  look: () => join(t(theme.mode === "dark" ? "appearance.dark" : "appearance.light"), theme.look.id !== DEFAULT_LOOK && t(`appearance.look.${theme.look.id}` as StringKey), langName(lang())),
  access: () => join(now("scale") !== "default" && w("{size} text", { size: t(`accessibility.scale.${now("scale")}` as StringKey) }), now("contrast") === "on" && w("High contrast"), now("eink") === "on" && w("E-ink")) || w("Standard text and contrast"),
  privacy: () => lockedApp() ? w("One app only") : (k => k ? n(k, "{n} locked app", "{n} locked apps") : w("Nothing locked"))(library.all().filter((a) => isLocked(a.utopia.id)).length),
  sync: () => { const c = library.syncConfig(), at = diag().ok; return join(!c && !library.folderAt() ? w("Sync is off") : at ? w("Synced {when}", { when: ago(at, locale()) }) : w("Not synced yet"), plan().every !== "off" ? w("backup on") : w("backup off")); },
  apps: () => n(library.all().length, "{n} app", "{n} apps"),
  assistant: () => join(library.ai()?.name ?? w("No AI yet"), (k => k > 0 && n(k, "{n} connection", "{n} connections"))(myServers().length)),
  about: () => w("Version {v}", { v: expo.expo.version }),
};
/** The groups (level 1) with the sections under each (level 2), in the open language; what the landing, a group's page and the wide sidebar all draw. */
export const settingsGroups = () => {
  const all = listed(settingsOf(contributing()), hidden);
  return byCategory(all).map((g) => ({ id: g.id, icon: g.icon, title: t(g.title), sub: NOW[g.id](), to: `/settings/g/${g.id}`, items: g.items.map((e) => ({ id: e.id, icon: e.icon, title: word(e.title), sub: word(e.summary), to: e.href ?? `/settings/${e.id}`, keywords: e.keywords })) }));
};
provide("sections", "Settings in three levels: the groups (icon, heading, one line of state, where they open), the sections of the group named by ?group= and every section flat, narrowed to the typed line (whole words, accents and case ignored)", (p) => {
  const groups = settingsGroups();
  return { groups: p?.group ? [] : groups.map(({ items: _, ...g }) => g), items: groups.find((g) => g.id === p?.group)?.items ?? [], logo: p?.group === "about" ? [{ url: `/brand/logo-write${theme.mode === "dark" ? "-dark" : ""}.svg` }] : [], flat: search(groups.flatMap((g) => g.items), q) };
}, { reset: () => void (q = "") });
ops("sections", { type: ["Set the line typed in the search field", "q:string", (a) => void (q = String(a.q ?? ""))] });
export const sections = system("sections", app);
