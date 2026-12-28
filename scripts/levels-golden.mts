// The LV round-trip pin (ADR 0078): a hash of every short example and Workspace template as the app it expands to. Run to (re)write test/golden/levels.json.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { expand as expandShort } from "@utopia/blocks/shortForm";
import { expand, genericOf } from "@utopia/blocks/workspaceTemplate";
import { parseText } from "@utopia/blocks/yaml";
import { KEPT } from "./lib/catalog";
const rd = (f: string) => JSON.parse(readFileSync(f, "utf8"));
// Components are a flat list keyed by id, so the pin sorts each surface by id: moving a component in the list is not a change.
const canon = (v: any) => ({ ...v, messages: v.messages.map((m: any) => ({ ...m, createSurface: { ...m.createSurface, components: [...m.createSurface.components].sort((a: any, b: any) => (a.id < b.id ? -1 : 1)) } })) });
const sha = (v: unknown) => createHash("sha256").update(JSON.stringify(canon(v))).digest("hex").slice(0, 16);
export function golden(): Record<string, string> {
  const out: Record<string, string> = {}, O = "templates/workspace", aliases = rd(`${O}/aliases.json`), index = rd(`${O}/index.json`);
  for (const f of readdirSync("templates/short")) out[`short/${f}`] = sha(expandShort(parseText(readFileSync(`templates/short/${f}`, "utf8")) as never));
  for (const [id, a] of Object.entries<any>(aliases)) { const t = index.templates.find((x: any) => x.id === a.template); out[`ws/${id}`] = sha(expand(genericOf(t.shape, t.id, t.name, rd(`${O}/${t.id}.utopia.json`).description), a.options)); }
  // Apps that began as aliases are now spec-backed (specs/apps/<id>.spec.json -> apps/<id>.utopia.json): pin each built app so folding aliases into real apps keeps the coverage.
  for (const f of readdirSync("specs/apps").filter((x) => x.endsWith(".spec.json") && KEPT.has(x.slice(0, -10))).sort()) { const id = f.replace(/\.spec\.json$/, ""); out[`app/${id}`] = sha(rd(`apps/${id}.utopia.json`)); }
  return out;
}
if (process.argv[1]?.endsWith("levels-golden.mts")) writeFileSync(process.env.OUT ?? "test/golden/levels.json", JSON.stringify(golden(), null, 1) + "\n");
