// Diagnostics: the last 300 things that went wrong, kept on this device only and never sent anywhere.
// Messages are stored without values: see clean(). "Copy diagnostics" adds only app ids, versions and the build.
export type Kind = "action" | "computed" | "sync" | "workflow" | "save";
export type Event = { at: number; app: string; kind: Kind; msg: string };

const KEY = "utopia:log", MAX = 300, DAY = 86_400_000;
/** The web build's id (scripts/pwa.mjs writes it into the page), else the native app. */
import { CONTRACTS } from "../runtime/contracts.gen";

export const build = () => (globalThis.document?.querySelector?.('meta[name="utopia-build"]') as { content?: string } | null)?.content ?? "native";
const ls = () => globalThis.localStorage;

/** A message template with no values: quoted text, URLs and anything after a colon that isn't part of a path are cut ("add needs a list at /x" stays). */
export const clean = (m: string) =>
  m.replace(/https?:\/\/\S+/g, "")
    .replace(/"(?:[^"\\]|\\.)*"|“[^”]*”|‘[^’]*’|`[^`]*`/g, "") // a quoted value, each quote matched by its own kind
    .replace(/(^|[\s(=])'[^']*'(?=$|[\s,.:;)])/g, "$1") // 'single-quoted' values, not apostrophes inside words
    .replace(/\$\{[^}]*\}/g, "")
    .replace(/["“‘`].*$/s, "") // an unclosed quote: a value cut short, drop the rest
    .replace(/(,? but\b|\s[—–-]\s|:(?!\/)\s|:$).*$/s, "").replace(/\s+/g, " ").trim().slice(0, 120) || "failed";

export const events = (): Event[] => {
  try {
    const v = JSON.parse(ls().getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/** Newest first. Never throws: a full disk must not hide the failure it is logging. */
export function log(app: string, kind: Kind, msg: string) {
  try {
    ls().setItem(KEY, JSON.stringify([{ at: Date.now(), app, kind, msg: clean(msg) }, ...events()].slice(0, MAX)));
  } catch { /* nothing to do */ }
}

/** Failures of one app in the last day: 3 or more marks it unhealthy in Settings. */
export const failuresOf = (id: string, now = Date.now()) => events().filter((e) => e.app === id && (e.kind === "action" || e.kind === "computed") && now - e.at < DAY);
const HEALTH_AT = 3;
export const unhealthy = (id: string, now = Date.now()) => failuresOf(id, now).length >= HEALTH_AT;

/** What "Copy diagnostics" puts on the clipboard: events, app ids and versions, the build. No data, keys, codes, passwords or URLs. */
export function diagnostics(apps: { id: string; rev?: string }[], now = Date.now()) {
  const t = (n: number) => new Date(n).toISOString();
  return [
    `Utopia ${build()} · ${t(now)}`,
    "Contracts:", ...CONTRACTS.map(([id, v]) => `  ${id} ${v}`),
    "Apps:", ...apps.map((a) => `  ${a.id} ${a.rev ?? "no rev"}`),
    "Events:", ...events().map((e) => `  ${t(e.at)} ${e.app || "-"} ${e.kind} ${e.msg}`),
  ].join("\n");
}
