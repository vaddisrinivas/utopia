import type { ComponentType } from "react";
import { listed, SECTION_META, type SectionMeta } from "./catalog";
import { contributing } from "../../utopia/home";
import { settingsOf } from "../../utopia/contributes";
import { hidden } from "../../utopia/bundle";
import { system } from "../sys";
import { Modes } from "./modes";
import { QuickActions } from "./quick";
import { You } from "./you";
import { AppsList } from "../AppsList";

export { byCategory, search } from "./catalog";

/** What each section gets: `say` shows a toast; `changed` redraws every section after one changes what others show (a sync brings apps). */
export type SectionProps = { say: (m: string) => void; changed: () => void };

/** A section's registration: its metadata (from catalog.ts) plus the component that renders it. */
export type SectionEntry = SectionMeta & { Component: ComponentType<SectionProps> };

/** Section id -> its component. The keys must cover every id in SECTION_META (checked where SECTIONS is built). */
const COMPONENTS: Record<string, ComponentType<SectionProps>> = {
  home: system("home"),
  appearance: system("appearance"),
  design: () => null, // opens its own screen (/design)
  accessibility: system("accessibility"),
  language: system("language"),
  ai: system("ai"),
  shortcuts: system("shortcuts"),
  apps: AppsList,
  features: system("features"),
  lock: system("lock"),
  solo: system("solo"),
  modes: Modes,
  quick: QuickActions,
  you: You,
  storage: system("storage"),
  devices: system("devices"),
  sync: system("sync"),
  data: system("data"),
  import: system("import"),
  backup: system("backup"),
  sources: system("sources"),
  connections: system("connections"),
  privacy: system("privacy"),
  help: system("help"),
  diagnostics: system("diagnostics"),
};

/**
 * Every Settings section, in landing order. A new section is a line in SECTION_META (catalog.ts),
 * an entry here, and its own file. The landing (src/app/settings/index.tsx) groups these by `category`
 * and filters them by `title`/`keywords`; each section still renders its own translated heading.
 */
export const SECTIONS: SectionEntry[] = SECTION_META.map((m) => {
  const Component = COMPONENTS[m.id];
  if (!Component) throw new Error(`settings: no component for section "${m.id}"`);
  return { ...m, Component };
});

/** The sections to list now: the system ones the shell profile shows (utopia/bundle.ts), then one row per installed, allowed app that adds a screen (`contributes.settings`). */
export const sections = (): SectionMeta[] => listed(settingsOf(contributing()), hidden);
