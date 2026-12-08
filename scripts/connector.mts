// A connector (packages/connectors, docs/design/connectors.md) from an OpenAPI spec, for the operations you name:
//   npx tsx scripts/connector.mts <spec.yaml|json> <id> "<Name>" <operationId[=opName]>… [--icon 🗂️] [--out packages/connectors/<id>.json]
// Path and query parameters and JSON body fields become {placeholders}; the security scheme becomes the auth. Multipart bodies
// (file uploads) are left out: a connector sends JSON.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";
import { connectorProblems, type Connector, type Op } from "../src/utopia/connector";

type S = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function fromOpenApi(text: string, id: string, name: string, picks: string[], icon?: string): Connector {
  const spec = (text.trimStart().startsWith("{") ? JSON.parse(text) : load(text)) as S;
  const deref = (x: S): S => (x?.$ref ? deref(x.$ref.split("/").slice(1).reduce((o: S, k: string) => o[k], spec)) : x);
  const schemes = Object.values(spec.components?.securitySchemes ?? {}).map((x) => deref(x as S));
  const s = schemes[0] ?? {};
  const auth: Connector["auth"] = s.type === "http" && s.scheme === "basic" ? { type: "basic" } : s.type === "apiKey" && s.in === "header" ? { type: "header", name: s.name } : s.type === "apiKey" && s.in === "query" ? { type: "query", name: s.name } : schemes.length ? { type: "bearer" } : { type: "none" };
  const ops: Record<string, Op> = {}, want = new Map(picks.map((p) => [p.split("=")[0], p.split("=")[1] ?? p.split("=")[0]]));
  for (const [path, item] of Object.entries(spec.paths as S)) {
    for (const [method, op] of Object.entries(item as S)) {
      if (!want.has(op?.operationId)) continue;
      const ps = [...((item as S).parameters ?? []), ...(op.parameters ?? [])].map(deref);
      const query = Object.fromEntries(ps.filter((p) => p.in === "query").map((p) => [p.name, `{${p.name}}`]));
      const json = deref(op.requestBody ?? {}).content?.["application/json"]?.schema, props = json && deref(json).properties;
      ops[want.get(op.operationId)!] = {
        ...(op.summary ? { name: String(op.summary) } : {}), method: method.toUpperCase() as Op["method"], path,
        ...(Object.keys(query).length ? { query } : {}),
        ...(props ? { body: Object.fromEntries(Object.keys(props).map((k) => [k, `{${k}}`])) } : {}),
      };
      want.delete(op.operationId);
    }
  }
  if (want.size) throw new Error(`Not in the spec: ${[...want.keys()].join(", ")}`);
  const c: Connector = { id, name, ...(icon ? { icon } : {}), base: String(spec.servers?.[0]?.url ?? "ask").replace(/\/+$/, ""), auth, ops };
  const bad = connectorProblems(c);
  if (bad.length) throw new Error(bad.join("\n"));
  return c;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), flag = (f: string) => { const i = args.indexOf(f); return i < 0 ? undefined : args.splice(i, 2)[1]; };
  const icon = flag("--icon"), out = flag("--out"), [spec, id, name, ...ops] = args;
  if (!spec || !id || !name || !ops.length) (console.error('npx tsx scripts/connector.mts <spec> <id> "<Name>" <operationId[=opName]>… [--icon 🗂️] [--out file]'), process.exit(1));
  const file = out ?? `packages/connectors/${id}.json`;
  writeFileSync(file, JSON.stringify(fromOpenApi(readFileSync(spec, "utf8"), id, name, ops, icon), null, 2) + "\n");
  console.log(`wrote ${file}`);
}
