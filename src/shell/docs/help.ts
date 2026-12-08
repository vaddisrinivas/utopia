// Which Help page explains each Settings section: each section page's "Learn more" link (src/app/settings/[id].tsx). test/docs.test.ts fails
// while a section has no entry here or points at a page that doesn't exist.
export const HELP: Record<string, string> = {
  home: "home",
  appearance: "themes-accessibility",
  accessibility: "themes-accessibility",
  language: "getting-started",
  ai: "making-apps",
  shortcuts: "getting-started",
  welcome: "getting-started",
  apps: "getting-started",
  features: "devices",
  lock: "one-app",
  solo: "one-app",
  storage: "storage",
  data: "data-backup",
  import: "importers",
  backup: "data-backup",
  sources: "publishing",
  connections: "connectors",
  privacy: "privacy",
  diagnostics: "devices",
  help: "index",
};
