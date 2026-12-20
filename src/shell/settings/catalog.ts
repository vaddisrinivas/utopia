import type { StringKey } from "../strings";

/** The groups Settings opens with (level 1), top to bottom: at most nine. A group opens its sections (level 2); a section opens its page (level 3). */
export type Category = "you" | "look" | "access" | "privacy" | "sync" | "apps" | "assistant" | "about";

/** Each group with the string key for its heading and its icon. */
export const CATEGORIES: { id: Category; title: StringKey; icon: string }[] = [
  { id: "you", title: "cat.you", icon: "account-circle-outline" },
  { id: "look", title: "cat.look", icon: "palette-outline" },
  { id: "access", title: "cat.access", icon: "human" },
  { id: "privacy", title: "cat.privacy", icon: "shield-lock-outline" },
  { id: "sync", title: "cat.sync", icon: "cloud-sync-outline" },
  { id: "apps", title: "cat.apps", icon: "apps" },
  { id: "assistant", title: "cat.assistant", icon: "creation-outline" },
  { id: "about", title: "cat.about", icon: "information-outline" },
];

/**
 * What the landing needs from a section; its body lives in its own file and opens on its own page (/settings/<id>), or at `href` when it is
 * a screen of its own. `title`/`keywords` are the English words search matches, so a section's keywords name every option on it, those under
 * "More" too (the section still renders its own translated heading); `icon` is a Material icon and `summary` the one line under the title on the landing.
 */
export type SectionMeta = { id: string; title: string; keywords: string; category: Category; icon: string; summary: string; href?: string };

/**
 * Every section, in landing order, with its category and the words search matches.
 * Pure data (no components) so it is testable on its own; index.ts pairs each `id` with its component file.
 */
export const SECTION_META: SectionMeta[] = [
  { id: "storage", category: "sync", icon: "folder", title: "Storage", summary: "Where your apps and data live", keywords: "space disk device folder webdav drive google account sign in client json passkey drime relay nostr sync code pair scan join shared link save location browser storage" },
  { id: "you", category: "you", icon: "account-outline", title: "You", summary: "Your name, once, for every app and share", keywords: "name profile me who identity display share default" },
  { id: "workspaces", category: "you", icon: "view-dashboard-outline", title: "Workspaces", summary: "Personal, family, team: each workspace has its own Home, apps and widgets.", keywords: "workspace personal family team switch people groups devices shared apps invite leave rename new notion" },
  { id: "devices", category: "you", icon: "devices", title: "Devices", summary: "Remove a lost device, add a new one", keywords: "device keys remove lost stolen approve enrol join recovery key per-device sync code security" },
  { id: "sync", category: "sync", icon: "sync", title: "Sync", summary: "Where your data is, and why it is waiting", keywords: "sync status uploaded waiting offline conflict conflicted diagnostics relay reachable pending changes last error copy diagnostics" },
  { id: "backup", category: "sync", icon: "cloud-upload-outline", title: "Backup", summary: "Back up and restore", keywords: "export restore copy safety automatic daily weekly onedrive dropbox encrypt seal sync code merge replace import" },
  { id: "connections", category: "assistant", icon: "link", title: "Connections", summary: "Your MCP servers", keywords: "accounts link oauth integrations services connectors sign in mcp server composio pipedream nango tailnet relay send through" },
  { id: "import", category: "sync", icon: "file-download", title: "Import", summary: "From Notion, Keep, Todoist or CSV", keywords: "csv spreadsheet load migrate bring in notion todoist keep" },
  { id: "notion", category: "sync", icon: "notebook-outline", title: "Notion", summary: "Import and export with Notion", keywords: "notion import export link token sign in pages databases json integration oauth" },
  { id: "data", category: "sync", icon: "table", title: "Your data", summary: "Every app's data and workflows", keywords: "database records browse manage tables workflows schedules", href: "/data" },

  { id: "ai", category: "assistant", icon: "creation", title: "AI", summary: "Your key, server or this device's AI", keywords: "assistant model chat intelligence llm openrouter litellm ollama lm studio gemini claude openai key server browser" },

  { id: "apps", category: "apps", icon: "apps", title: "Apps", summary: "Every app, how much room it takes; open one for its settings", keywords: "installed manage uninstall catalog remove update clear data repair usage storage size space disk memory" },
  { id: "sources", category: "apps", icon: "storefront", title: "App sources", summary: "Where new apps come from", keywords: "catalog registry install feed repository publisher keys" },
  { id: "home", category: "look", icon: "view-grid-outline", title: "Home screen", summary: "Layout, grid, background", keywords: "layout grid labels widgets launcher dock wallpaper background start folders covers" },
  { id: "solo", category: "apps", icon: "numeric-1-box-outline", title: "Show as one app", summary: "An app with its own icon", keywords: "solo merge single launcher standalone child apps of their own home screen" },
  { id: "modes", category: "apps", icon: "tune", title: "Modes", summary: "Work, Sleep, Drive: apps, quiet, triggers", keywords: "mode focus do not disturb dnd routine bixby samsung work sleep drive gym driving bedtime wifi bluetooth car headphones nfc quiet" },
  { id: "features", category: "you", icon: "cellphone", title: "Phone features", summary: "Try camera, NFC, push, widgets", keywords: "camera nfc tag sensors bluetooth hardware push notification place geofence arrive leave widget background test try" },
  { id: "quick", category: "apps", icon: "bolt", title: "Quick actions", summary: "Widget, notification and shortcut buttons", keywords: "widget actions buttons shortcuts routines bixby siri shortcuts launcher notify run" },
  { id: "accessibility", category: "access", icon: "human", title: "Accessibility", summary: "Text size, contrast, motion", keywords: "text size scale high contrast reduce motion vision legible large a11y" },
  { id: "shortcuts", category: "access", icon: "keyboard", title: "Keyboard shortcuts", summary: "Keys for a keyboard", keywords: "keys hotkeys accessibility bindings" },

  { id: "privacy", category: "privacy", icon: "shield-account-outline", title: "Privacy", summary: "What each app may use, read and send", keywords: "permissions revoke allow call log data access tracking dashboard shared locked apps lock again relock" },
  { id: "requests", category: "privacy", icon: "inbox-arrow-down-outline", title: "Requests", summary: "Changes people you share with asked you to make", keywords: "requests accept decline shared edit change ask approve" },
  { id: "lock", category: "privacy", icon: "lock", title: "One app only", summary: "Lock Utopia to a single app", keywords: "lock kiosk single exit code pin focus child touch id windows hello guided access" },

  { id: "appearance", category: "look", icon: "palette", title: "Appearance", summary: "Light or dark, colour, font", keywords: "theme dark light mode accent colour color display font density" },
  { id: "design", category: "look", icon: "palette-swatch-outline", title: "Design", summary: "Every colour, size and component", keywords: "style guide tokens components themes high contrast light dark accent typography spacing elevation motion", href: process.env.EXPO_PUBLIC_UTOPIA_DEBUG === "1" ? "/design" : "/settings/appearance" }, // the style guide page exists in debug builds; elsewhere the row opens Appearance, where the Look is picked
  { id: "language", category: "look", icon: "translate", title: "Language", summary: "The language Utopia speaks", keywords: "locale translation region idioma words" },

  { id: "help", category: "about", icon: "help-circle-outline", title: "Help", summary: "The guide, the reference, the intro again", keywords: "docs documentation guide manual support learn how reference welcome onboarding intro tour getting started" },
  { id: "whatsnew", category: "about", icon: "gift-outline", title: "What's new", summary: "What changed in this release", keywords: "release notes changes update version new features changelog" },
  { id: "diagnostics", category: "about", icon: "heart-pulse", title: "Diagnostics", summary: "Version, logs, crash reports", keywords: "logs debug version about system info crash reports errors send automatically" },
];

/** The sections to list: the system ones the shell profile doesn't leave out, then `extra` (rows apps add, contributes.ts). Never replaces or hides a system one for an app. */
export const listed = (extra: SectionMeta[], hide: (what: string) => boolean): SectionMeta[] => [...SECTION_META.filter((m) => !hide(`settings/${m.id}`)), ...extra];

/** Fold case and accents so "idioma" matches "Idioma" and a search for "cafe" finds "café". */
export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** A section matches when every whitespace-separated query term starts a whole word of its title or keywords ("cat" never finds "locate"). */
export const matches = (m: Pick<SectionMeta, "title" | "keywords">, query: string): boolean => {
  const words = norm(`${m.title} ${m.keywords}`).split(/[^\p{L}\p{N}]+/u);
  return norm(query).split(/\s+/).filter(Boolean).every((q) => words.some((w) => w.startsWith(q)));
};

/** Sections whose title/keywords match the query; a blank query keeps them all, in order. */
export const search = <T extends Pick<SectionMeta, "title" | "keywords">>(list: T[], query: string): T[] =>
  norm(query) ? list.filter((m) => matches(m, query)) : list;

/** The list split into CATEGORIES order; a group with no members is dropped. */
export const byCategory = <T extends { category: Category }>(list: T[]): { id: Category; title: StringKey; icon: string; items: T[] }[] =>
  CATEGORIES.map((cat) => ({ ...cat, items: list.filter((m) => m.category === cat.id) })).filter((g) => g.items.length > 0);
