import type { StringKey } from "../strings/en";

/** The groups the Settings landing files sections under, top to bottom. */
export type Category = "you" | "apps" | "device" | "data" | "connections" | "about";

/** Each group with the string key for its heading. */
export const CATEGORIES: { id: Category; title: StringKey }[] = [
  { id: "you", title: "cat.you" },
  { id: "apps", title: "cat.apps" },
  { id: "device", title: "cat.device" },
  { id: "data", title: "cat.data" },
  { id: "connections", title: "cat.connections" },
  { id: "about", title: "cat.about" },
];

/**
 * What the landing needs from a section; its body lives in its own file and opens on its own page (/settings/<id>).
 * `title`/`keywords` are the English words search matches (the section still renders its own translated heading);
 * `icon` is a Material icon and `summary` the one line under the title on the landing.
 */
export type SectionMeta = { id: string; title: string; keywords: string; category: Category; icon: string; summary: string };

/**
 * Every section, in landing order, with its category and the words search matches.
 * Pure data (no components) so it is testable on its own; index.ts pairs each `id` with its component file.
 */
export const SECTION_META: SectionMeta[] = [
  { id: "home", category: "you", icon: "grid-view", title: "Home screen", summary: "Layout, grid, labels, widgets, background", keywords: "layout grid launcher dock wallpaper start folders" },
  { id: "appearance", category: "you", icon: "palette", title: "Appearance", summary: "Light or dark, accent colour, font, density", keywords: "theme dark light mode colour color display font density" },
  { id: "accessibility", category: "you", icon: "accessibility-new", title: "Accessibility", summary: "Text size, contrast, motion", keywords: "text size scale high contrast reduce motion vision legible large a11y" },
  { id: "language", category: "you", icon: "translate", title: "Language", summary: "The language Utopia speaks", keywords: "locale translation region idioma words" },

  { id: "ai", category: "apps", icon: "auto-awesome", title: "AI", summary: "Your key or server, or this device's own AI", keywords: "assistant model chat intelligence llm openrouter litellm ollama gemini claude openai key" },
  { id: "apps", category: "apps", icon: "apps", title: "Apps", summary: "What's installed, updates, removing", keywords: "installed manage uninstall catalog remove update" },
  { id: "sources", category: "apps", icon: "storefront", title: "App sources", summary: "Where new apps come from", keywords: "catalog registry install feed repository publisher keys" },
  { id: "lock", category: "apps", icon: "lock", title: "One app only", summary: "Lock Utopia to a single app", keywords: "lock kiosk single exit code pin focus child" },
  { id: "solo", category: "apps", icon: "filter-1", title: "Show as one app", summary: "Give an app its own icon and window", keywords: "solo merge single launcher standalone child apps" },

  { id: "features", category: "device", icon: "smartphone", title: "Phone features", summary: "Try the camera, NFC, push, places, widgets and more", keywords: "camera nfc tag sensors bluetooth hardware permissions push notification place geofence arrive leave widget background test try" },
  { id: "shortcuts", category: "device", icon: "keyboard", title: "Keyboard shortcuts", summary: "Keys for a computer or tablet keyboard", keywords: "keys hotkeys accessibility bindings" },

  { id: "storage", category: "data", icon: "folder", title: "Storage", summary: "This device, a folder, Google Drive or Drime", keywords: "space disk device folder webdav drive drime save location sync" },
  { id: "data", category: "data", icon: "table-chart", title: "Data", summary: "Browse every app's data", keywords: "database records browse manage tables" },
  { id: "import", category: "data", icon: "file-download", title: "Import", summary: "Bring data in from Notion, Keep, Todoist, CSV", keywords: "csv spreadsheet load migrate bring in notion todoist keep" },
  { id: "backup", category: "data", icon: "backup", title: "Backup", summary: "Save and restore everything", keywords: "export restore copy safety" },

  { id: "connections", category: "connections", icon: "link", title: "Connections", summary: "Notion, Google, Linear, GitHub, webhooks", keywords: "accounts link oauth integrations services connectors sign in mcp" },
  { id: "privacy", category: "connections", icon: "privacy-tip", title: "Privacy", summary: "What each app read and sent", keywords: "permissions call log data access tracking dashboard" },

  { id: "help", category: "about", icon: "help-outline", title: "Help", summary: "How everything works", keywords: "docs documentation guide manual support learn how reference" },
  { id: "welcome", category: "about", icon: "waving-hand", title: "Welcome", summary: "The intro tour again", keywords: "onboarding intro tour getting started" },
  { id: "diagnostics", category: "about", icon: "monitor-heart", title: "Diagnostics", summary: "Version, logs, device checks", keywords: "logs debug version about system info" },
];

/** Fold case and accents so "idioma" matches "Idioma" and a search for "cafe" finds "café". */
export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** A section matches when every whitespace-separated query term appears in its title or keywords. */
export const matches = (m: Pick<SectionMeta, "title" | "keywords">, query: string): boolean => {
  const hay = norm(`${m.title} ${m.keywords}`);
  return norm(query).split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
};

/** Sections whose title/keywords match the query; a blank query keeps them all, in order. */
export const search = <T extends Pick<SectionMeta, "title" | "keywords">>(list: T[], query: string): T[] =>
  norm(query) ? list.filter((m) => matches(m, query)) : list;

/** The list split into CATEGORIES order; a group with no members is dropped. */
export const byCategory = <T extends { category: Category }>(list: T[]): { id: Category; title: StringKey; items: T[] }[] =>
  CATEGORIES.map((cat) => ({ ...cat, items: list.filter((m) => m.category === cat.id) })).filter((g) => g.items.length > 0);
