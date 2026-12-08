import type { ComponentType } from "react";
import { Accessibility } from "./accessibility";
import { Ai } from "./ai";
import { Appearance } from "./appearance";
import { Apps } from "./apps";
import { BackupSection } from "./backup";
import { Connections } from "./connections";
import { DataLink } from "./data";
import { Features } from "./features";
import { Diagnostics } from "./diagnostics";
import { Help } from "./help";
import { HomeScreen } from "./home";
import { ImportData } from "./import";
import { Language } from "./language";
import { OneApp } from "./lock";
import { Privacy } from "./privacy";
import { ShowAsOne } from "./solo";
import { Welcome } from "./welcome";
import { Shortcuts } from "./shortcuts";
import { Sources } from "./sources";
import { Storage } from "./storage";
import { SECTION_META, type SectionMeta } from "./catalog";

export { CATEGORIES, SECTION_META, byCategory, matches, norm, search } from "./catalog";
export type { Category, SectionMeta } from "./catalog";

/** What each section gets: `say` shows a toast; `changed` redraws every section after one changes what others show (a sync brings apps). */
export type SectionProps = { say: (m: string) => void; changed: () => void };

/** A section's registration: its metadata (from catalog.ts) plus the component that renders it. */
export type SectionEntry = SectionMeta & { Component: ComponentType<SectionProps> };

/** Section id -> its component. The keys must cover every id in SECTION_META (checked where SECTIONS is built). */
const COMPONENTS: Record<string, ComponentType<SectionProps>> = {
  home: HomeScreen,
  appearance: Appearance,
  accessibility: Accessibility,
  language: Language,
  ai: Ai,
  shortcuts: Shortcuts,
  welcome: Welcome,
  apps: Apps,
  features: Features,
  lock: OneApp,
  solo: ShowAsOne,
  storage: Storage,
  data: DataLink,
  import: ImportData,
  backup: BackupSection,
  sources: Sources,
  connections: Connections,
  privacy: Privacy,
  help: Help,
  diagnostics: Diagnostics,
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
