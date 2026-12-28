import { type ComponentType } from "react";
import { shortcuts } from "../keys";
import { caught, elsewhere as go } from "../../shellui/Caught";
import { listed, SECTION_META, type SectionMeta } from "./catalog";
import { contributing } from "@utopia/device/home";
import { settingsOf } from "@utopia/runtime/contributes";
import { hidden } from "@utopia/device/bundle";
import { system } from "../sys";

/** What each section gets: `say` shows a toast; `changed` redraws every section after one changes what others show (a sync brings apps). */
type SectionProps = { say: (m: string) => void; changed: () => void };

/** A section's registration: its metadata (from catalog.ts) plus the component that renders it. */
export type SectionEntry = SectionMeta & { Component: ComponentType<SectionProps> };

/** Nothing to show here: the link lands on Settings' start page, or on the screen of its own where a build has one. */
const elsewhere = (id: string) => go(SECTION_META.find((m) => m.id === id)?.href ?? "/settings");

/** Section id -> its component. The keys must cover every id in SECTION_META (checked where SECTIONS is built). */
const COMPONENTS: Record<string, ComponentType<SectionProps>> = {
  home: system("home"),
  appearance: system("appearance"),
  design: () => elsewhere("design"), // a screen of its own (/design), in debug builds only
  accessibility: system("accessibility"),
  language: system("language"),
  ai: system("ai"),
  shortcuts: system("shortcuts"), // phones have none (keys.ts): see SECTIONS
  apps: system("applist"),
  features: system("features"),
  lock: system("lock"),
  solo: system("solo"),
  modes: system("modes"),
  quick: system("quick"),
  you: system("you"),
  workspaces: system("workspaces"),
  storage: system("storage"),
  devices: system("devices"),
  sync: system("sync"),
  data: system("data"),
  import: system("import"),
  notion: system("notion"),
  backup: system("backup"),
  sources: system("sources"),
  connections: system("connections"),
  privacy: system("privacy"),
  requests: system("requests"),
  help: system("help"),
  whatsnew: system("whatsnew"),
  diagnostics: system("diagnostics"),
  report: system("report"),
};

/**
 * Every Settings section, in landing order. A new section is a line in SECTION_META (catalog.ts),
 * an entry here, and its own file. The landing (src/app/settings/index.tsx) groups these by `category`
 * and filters them by `title`/`keywords`; each section still renders its own translated heading.
 */
export const SECTIONS: SectionEntry[] = SECTION_META.map((m) => {
  const Component = COMPONENTS[m.id];
  if (!Component) throw new Error(`settings: no component for section "${m.id}"`);
  const none = () => m.id === "shortcuts" && !shortcuts().length;
  return { ...m, Component: (p: SectionProps) => (none() ? elsewhere(m.id) : caught(Component, p, m.id)) };
});

/** The sections to list now: the system ones the shell profile shows (utopia/bundle.ts), then one row per installed, allowed app that adds a screen (`contributes.settings`). */
export const sections = (): SectionMeta[] => listed(settingsOf(contributing()), (w) => hidden(w) || (w === "settings/shortcuts" && !shortcuts().length));
