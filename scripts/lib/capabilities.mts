// Reads the building blocks: one folder per block under packages/capabilities, each with a manifest.ts (docs/decisions/0025-capability-manifests.md).
// The generators (language.mts, skills.mts) read them through here, so a new block is a new folder and a regenerate.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Capability } from "../../packages/capabilities/types";

const root = fileURLToPath(new URL("../..", import.meta.url));
const dir = join(root, "packages/capabilities");

/** Every manifest, by folder name. */
export const folders = (): string[] => readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "manifest.ts"))).map((d) => d.name).sort();
export const loadCapabilities = async (): Promise<Capability[]> => (await Promise.all(folders().map(async (f) => {
  const m = ((await import(`../../packages/capabilities/${f}/manifest.ts`)) as { default: Capability }).default;
  if (m.name !== f) throw new Error(`packages/capabilities/${f}/manifest.ts: name is "${m.name}"; it must be the folder name`);
  return m;
}))).sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.name.localeCompare(b.name));
/** A block's developer-skill section, from its folder. */
export const skillText = (m: Capability): string => (m.skill ? readFileSync(join(dir, m.name, m.skill), "utf8").trim() : "");
