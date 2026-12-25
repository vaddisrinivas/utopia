// Validate a v2 app file against the composed parts (packages/spec/v2/*.schema.json) and the vendored A2UI v1.0 schemas (spec/a2ui-v1.0).
// Reads files, imports nothing of the app: ajv is the only dependency.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const read = (...p: string[]) => readFileSync(join(here, ...p), "utf8");
const A2UI = "https://a2ui.org/specification/v1_0";

/** Every schema the app schema points at, with the id it is known by (none: its own `$id`): A2UI's vendored ones, the shared definitions and the v2 parts.
 * @public used by packages/tools, which knip skips in a tree without the tools overlay */
export function schemasV2(): [object, string?][] {
  const all: [object, string?][] = [
    [JSON.parse(read("../../../spec/a2ui-v1.0/common_types.json"))],
    // A2UI's basic catalog names its sibling common_types.json as if both sat in one folder; they do not.
    [JSON.parse(read("../../../spec/a2ui-v1.0/basic_catalog.json").replaceAll('"common_types.json#', '"../../common_types.json#'))],
    [JSON.parse(read("../../../spec/a2ui-v1.0/agent_to_renderer.json"))],
    [JSON.parse(read("../utopia-v1.schema.json"))],
  ];
  for (const f of readdirSync(join(here, "../v2")).filter((x) => /\.(schema|catalog)\.json$/.test(x) && x !== "functions.catalog.json")) {
    // the catalog is the `catalog.json` A2UI's message schema asks for
    all.push([JSON.parse(read("../v2", f)), f === "ui.catalog.json" ? `${A2UI}/catalog.json` : undefined]);
  }
  return all;
}

/** The app schema as one document: every part and A2UI's schemas embedded under `$defs` by their ids, so a published copy needs nothing else (contract app.file). */
export function bundleV2(): object {
  const all = schemasV2().map(([s, id]) => ({ ...(s as { $id: string }), $id: id ?? (s as { $id: string }).$id }));
  const app = all.find((s) => s.$id === "app.schema.json")!;
  return { ...app, $defs: { ...(app as { $defs?: object }).$defs, ...Object.fromEntries(all.filter((s) => s !== app).map((s) => [s.$id, s])) } };
}

/** A function that returns the problems of a v2 app as sentences ("/utopia/actions/x/0: must have required property 'op'"); none means it conforms. */
export function validatorV2(): (app: unknown) => string[] {
  const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });
  for (const [s, id] of schemasV2()) ajv.addSchema(s, id);
  const check = ajv.getSchema("app.schema.json")!;
  return (app) => {
    if (check(app)) return [];
    const at = new Map<string, Set<string>>();
    for (const e of check.errors ?? []) at.set(e.instancePath || "/", (at.get(e.instancePath || "/") ?? new Set()).add(e.message ?? "invalid"));
    // one wrong step fails every form it could have been: past a few, the list says nothing, so say it once
    return [...at].flatMap(([path, said]) => (said.size > 3 ? [`schema ${path}: fits none of the allowed forms; check its name ("op" or "component") and its keys against docs/reference`] : [...said].map((m) => `schema ${path}: ${m}`)));
  };
}
