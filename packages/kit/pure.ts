// Node-safe reader of the extension components' definitions (ADR 0091): packages/kit/components/<Name>.component.json = {name, doc, props (JSON Schema)}.
// scripts/language.mts merges them into the language (types, check(), ui.catalog.json), so an app names a kit component with no hand edit to language.yaml.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type KitMeta = { name: string; doc: string; props: { type: "object"; properties: Record<string, unknown>; required?: string[] } };
export const KIT_DIR = join(import.meta.dirname, "components");
/** Every `*.component.json` of a folder, sorted by name; a file that is not {name, doc, props} throws. */
export function kitMetas(dir = KIT_DIR): KitMeta[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".component.json")).sort().map((f) => {
    const m = JSON.parse(readFileSync(join(dir, f), "utf8")) as KitMeta;
    if (!/^[A-Z][A-Za-z0-9]*$/.test(m.name) || !m.doc || m.props?.type !== "object" || f !== `${m.name}.component.json`) throw new Error(`${f}: needs name (matching the file), doc and props {type: "object"}`);
    return m;
  });
}
