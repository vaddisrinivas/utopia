import { fold } from "@utopia/util/text";
export const norm = (s: string) => fold(s).trim();
import type { StringKey } from "../strings";
import map from "./map.json";

/** The groups Settings opens with (level 1), top to bottom: at most nine. A group opens its sections (level 2); a section opens its page. */
export type Category = "you" | "workspaces" | "look" | "access" | "privacy" | "sync" | "apps" | "assistant" | "about";
/** Who a setting is about: this device, the account (every device), the open workspace, or one app. */
type Scope = "device" | "account" | "workspace" | "app";

/** Each group with the string key for its heading and its icon: data in map.json, the one table that orders and groups everything. */
export const CATEGORIES = map.categories as { id: Category; title: StringKey; icon: string }[];

/**
 * What the landing needs from a section; its body lives in its own file and opens on its own page (/settings/<id>), or at `href` when it is
 * a screen of its own. `title`/`keywords` are the English words search matches, so a section's keywords name every option on it, those under
 * "More" too (the section still renders its own translated heading); `icon` is a Material icon and `summary` the one line under the title on the landing.
 * `debug` is the route a debug build opens instead; other builds leave the row out (it would only repeat another section).
 */
export type SectionMeta = { id: string; title: string; keywords: string; category: Category; scope?: Scope; icon: string; summary: string; href?: string; debug?: string };

/** Every section, in landing order, with its category, scope and the words search matches (map.json). Pure data, testable on its own; index.ts pairs each `id` with its component file. */
export const SECTION_META = (map.sections as SectionMeta[]).map((m) => (m.debug ? { ...m, href: process.env.EXPO_PUBLIC_UTOPIA_DEBUG === "1" ? m.debug : undefined } : m));
/** Add / Find / Scan: the actions the one box offers beside the settings, from the same table. */
export const ACTIONS = map.actions as { id: string; icon: string; title: string; to: string; keywords: string }[];

/** The sections to list: the system ones the shell profile doesn't leave out (and not a debug-only row outside a debug build), then `extra` (rows apps add, contributes.ts). Never replaces or hides a system one for an app. */
export const listed = (extra: SectionMeta[], hide: (what: string) => boolean): SectionMeta[] => [...SECTION_META.filter((m) => !hide(`settings/${m.id}`) && !(m.debug && !m.href)), ...extra];

/** Fold case and accents so "idioma" matches "Idioma" and a search for "cafe" finds "café". */

/** A section matches when every whitespace-separated query term starts a whole word of its title or keywords ("cat" never finds "locate"); Chinese and Japanese, written without spaces, match anywhere. */
const SPLIT = /[^\p{L}\p{M}\p{N}]+/u, UNSPACED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u;
export const matches = (m: Pick<SectionMeta, "title" | "keywords">, query: string): boolean => {
  const words = norm(`${m.title} ${m.keywords}`).split(SPLIT);
  return norm(query).split(SPLIT).filter(Boolean).every((q) => words.some((w) => (UNSPACED.test(q) ? w.includes(q) : w.startsWith(q))));
};

/** Sections whose title/keywords match the query; a blank query keeps them all, in order. */
export const search = <T extends Pick<SectionMeta, "title" | "keywords">>(list: T[], query: string): T[] =>
  norm(query) ? list.filter((m) => matches(m, query)) : list;

/** The list split into CATEGORIES order; a group with no members is dropped. */
export const byCategory = <T extends { category: Category }>(list: T[]): { id: Category; title: StringKey; icon: string; items: T[] }[] =>
  CATEGORIES.map((cat) => ({ ...cat, items: list.filter((m) => m.category === cat.id) })).filter((g) => g.items.length > 0);
