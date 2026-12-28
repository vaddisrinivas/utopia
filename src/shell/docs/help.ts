// Which Help page explains each Settings section: each section page's "Learn more" link (src/app/settings/[id].tsx). test/docs.test.ts fails
// while a section has no entry here or points at a page that doesn't exist.
export const HELP: Record<string, string> = {
  home: "home",
  appearance: "themes-accessibility",
  design: "themes-accessibility",
  accessibility: "themes-accessibility",
  language: "getting-started",
  ai: "making-apps",
  quick: "voice",
  you: "sharing",
  workspaces: "sharing", // people, groups and devices you share with (ADR 0062)
  requests: "sharing", // changes people you share with asked you to make (ADR 0088)
  shortcuts: "getting-started",
  whatsnew: "getting-started",
  apps: "getting-started",
  features: "devices",
  lock: "one-app",
  solo: "one-app",
  modes: "modes",
  storage: "storage",
  devices: "storage",
  sync: "storage",
  data: "data-backup",
  import: "importers",
  notion: "importers",
  backup: "data-backup",
  sources: "publishing",
  connections: "connectors",
  privacy: "privacy",
  diagnostics: "devices",
  report: "privacy",
  help: "index",
};
