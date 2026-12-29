// Settings' landing (`/settings`): the sections the shell profile shows, grouped by category, plus the rows installed apps add (contributes.settings). Search is the app's own.
import { hidden } from "@utopia/device/bundle";
import { contributing, installed } from "@utopia/device/home";
import { settingsOf } from "@utopia/runtime/contributes";
import { ops, provide, system } from "../capabilities";
import { ACTIONS, byCategory, listed, search, type Category } from "../settings/catalog";
import { theme, DEFAULT_LOOK } from "@utopia/theme/theme";
import expo from "../../../app.json";
import { ago } from "@utopia/core/asof";
import { library } from "@utopia/device/device";
import { deviceName } from "@utopia/runtime/descriptor";
import { current, nameOf } from "@utopia/device/workspace";
import { isLocked } from "@utopia/sync/applock";
import { plan } from "@utopia/device/backups";
import { myServers } from "@utopia/runtime/connectors";
import { info } from "@utopia/sync/devicesync";
import { isWeb } from "@utopia/util/platform";
import { lockedApp } from "@utopia/device/lock";
import { managers } from "@utopia/net/manage";
import { diag } from "@utopia/sync/syncStatus";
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
  you: () => { const c = library.syncConfig(), k = c ? info(c).devices.length : 0; return join(...managers().map((m) => m.rules && !m.free && w("Managed by {name} · {group}", { name: m.rules.by, group: m.rules.name })), deviceName(), k > 1 && n(k, "{n} device", "{n} devices")); },
  workspaces: () => nameOf(current(), w("Personal")),
  look: () => join(t(theme.mode === "dark" ? "appearance.dark" : "appearance.light"), theme.look.id !== DEFAULT_LOOK && t(`appearance.look.${theme.look.id}` as StringKey), langName(lang())),
  access: () => join(now("scale") !== "default" && w("{size} text", { size: t(`accessibility.scale.${now("scale")}` as StringKey) }), now("contrast") === "on" && w("High contrast"), now("eink") === "on" && w("E-ink")) || w("Standard text and contrast"),
  privacy: () => lockedApp() ? w("One app only") : (k => k ? n(k, "{n} locked app", "{n} locked apps") : w("Nothing locked"))(library.all().filter((a) => isLocked(a.utopia.id)).length),
  sync: () => { const c = library.syncConfig(), at = diag().ok; return join(!c && !library.folderAt() ? w("Sync is off") : at ? w("Synced {when}", { when: ago(at, locale()) }) : w("Not synced yet"), plan().last ? w("Backed up {when}", { when: ago(plan().last!.at, locale()) }) : plan().every !== "off" ? w("backup on") : w("backup off")); },
  apps: () => n(installed().length, "{n} app", "{n} apps"),
  assistant: () => join(library.ai()?.name ?? w("No AI yet"), (k => k > 0 && n(k, "{n} connection", "{n} connections"))(myServers().length)),
  about: () => w("Version {v}", { v: expo.expo.version }),
};
/** The groups (level 1) with the sections under each (level 2), in the open language; what the landing, a group's page and the wide sidebar all draw. */
const all = () => listed(settingsOf(contributing()), hidden);
export const settingsGroups = () => {
  return byCategory(all()).map((g) => ({ id: g.id, icon: g.icon, title: t(g.title), sub: NOW[g.id](), to: `/settings/g/${g.id}`, items: g.items.map((e) => ({ id: e.id, icon: e.icon, title: word(e.title), sub: word(e.summary), to: e.href ?? `/settings/${e.id}`, keywords: e.keywords })) }));
};
/** What the one box lists for a typed line: the settings (any section, any group) and the Add / Find / Scan actions, each once, from the same table as the groups. */
export const settingsHits = (line: string) => search([...all().map((e) => ({ ...e, to: e.href ?? `/settings/${e.id}` })), ...ACTIONS].map((x) => ({ ...x, label: word(x.title), title: `${x.title} ${word(x.title)}` })), line).slice(0, 5).map((x) => ({ kind: "go" as const, to: x.to, icon: x.icon, label: x.label }));
provide("sections", "Settings in three levels: the groups (icon, heading, one line of state, where they open), the sections of the group named by ?group= and every section flat, narrowed to the typed line (whole words, accents and case ignored)", (p) => {
  const groups = settingsGroups();
  return { groups: p?.group ? [] : groups.map(({ items: _, ...g }) => g), items: groups.find((g) => g.id === p?.group)?.items ?? [], logo: p?.group === "about" && isWeb() ? [{ url: `/brand/logo-write${theme.mode === "dark" ? "-dark" : ""}.svg` }] : [], version: p?.group === "about" ? [{ v: NOW.about() }] : [], flat: search(groups.flatMap((g) => g.items), q) };
}, { reset: () => void (q = "") });
ops("sections", { type: ["Set the line typed in the search field", "q:string", (a) => void (q = String(a.q ?? ""))] });
export const sections = system("sections", app);
