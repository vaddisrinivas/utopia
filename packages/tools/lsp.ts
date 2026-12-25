// The app-file language server's logic (U071), apart from the wiring: JSON-Schema completion and hover (vscode-json-languageservice),
// diagnostics from check() and lint() placed on the node they name, and go-to-definition for action names and component ids.
// bin/utopia-lsp.mts speaks LSP over stdio; an editor runs it for *.utopia.json.
import { findNodeAtLocation, findNodeAtOffset, getNodePath, parseTree, type Node } from "jsonc-parser";
import { getLanguageService, TextDocument, type Diagnostic, type Position } from "vscode-json-languageservice";
import { check, lint, type UtopiaPackage } from "@utopia/runtime/package";
import { v2to1 } from "@utopia/spec/src/v1to2";
import { schemasV2 } from "@utopia/spec/src/validate";
import { locate } from "@utopia/spec/src/where";
import { loadYaml, whereInYaml } from "./yamlFile";

// The app schema is spec 2's (packages/spec/v2/app.schema.json); the parts it points at are served from memory by their ids.
// Ids are bundle-local (`ui.schema.json`), so the editor reads them under one made-up scheme and resolves the parts' relative `$ref`s against it.
const BASE = "utopia-spec:/", at = (id: string) => (/^[a-z][\w+.-]*:/i.test(id) ? id : BASE + id);
const docs = new Map(schemasV2().map(([s, id]) => [at(id ?? (s as { $id: string }).$id), JSON.stringify(s)]));
const SCHEMA_URI = at("app.schema.json");
const service = getLanguageService({ schemaRequestService: async (uri) => docs.get(uri.split("#")[0]) ?? Promise.reject(new Error(`no schema ${uri}`)), workspaceContext: { resolveRelativePath: (rel, base) => new URL(rel, base).href } });
service.configure({ allowComments: false, schemas: [{ uri: SCHEMA_URI, fileMatch: ["*.utopia.json", "*"] }] });

export const open = (text: string, uri = "file:///app.utopia.json") => TextDocument.create(uri, /\.ya?ml$/.test(uri) ? "yaml" : "json", 1, text);

const range = (doc: TextDocument, n: Node | undefined) => (n ? { start: doc.positionAt(n.offset), end: doc.positionAt(n.offset + n.length) } : { start: { line: 0, character: 0 }, end: doc.positionAt(0) });
const comps = (root: Node) => (findNodeAtLocation(root, ["messages"])?.children ?? []).flatMap((m) => findNodeAtLocation(m, ["createSurface", "components"])?.children ?? []);
const prop = (n: Node, k: string) => n.children?.find((c) => c.type === "property" && c.children?.[0].value === k)?.children?.[1];
const componentNode = (root: Node, id: string) => comps(root).find((c) => prop(c, "id")?.value === id);

/** Where a check()/lint() message points: the action, component, list or utopia key it names; the whole file's start when it names none. */
const where = (root: Node, message: string): Node | undefined => locate<Node>(message, (...p) => findNodeAtLocation(root, p), (id) => componentNode(root, id));

/** Problems for a whole file: not JSON, check() errors, then lint() warnings and the schema's complaints. */
export async function diagnostics(doc: TextDocument): Promise<Diagnostic[]> {
  if (doc.languageId === "yaml") return yamlDiagnostics(doc);
  const text = doc.getText(), root = parseTree(text, [], { allowTrailingComma: false });
  let app: unknown;
  try { app = JSON.parse(text); } catch (e) { return [{ message: `not JSON: ${(e as Error).message}`, severity: 1 as const, range: range(doc, root), source: "utopia" }]; }
  const errors = check(app), out: Diagnostic[] = errors.map((message) => ({ message, severity: 1 as const, range: range(doc, root && where(root, message)), source: "utopia-check" }));
  if (errors.length) return out;
  lint(v2to1(app as Record<string, unknown>) as unknown as UtopiaPackage).forEach((message) => out.push({ message, severity: 2 as const, range: range(doc, root && where(root, message)), source: "utopia-lint" }));
  const shape = await service.doValidation(doc, service.parseJSONDocument(doc));
  return [...out, ...shape.map((d) => ({ ...d, severity: 2 as const, source: "utopia-schema" }))];
}

/** The same for a YAML file, short form or full (ADR 0077): syntax and short-form errors on their line with the fix, then check() and lint() on the app it makes. */
function yamlDiagnostics(doc: TextDocument): Diagnostic[] {
  const l = loadYaml(doc.getText()), at = (p: { line: number; col: number }) => ({ start: { line: p.line - 1, character: p.col - 1 }, end: { line: p.line - 1, character: 1000 } });
  if (l.problems.length) return l.problems.map((p) => ({ message: p.message, severity: 1 as const, range: at(p), source: "utopia-check" }));
  const errors = check(l.app), out: Diagnostic[] = errors.map((message) => ({ message, severity: 1 as const, range: at(whereInYaml(l, message)), source: "utopia-check" }));
  if (errors.length) return out;
  return [...out, ...lint(v2to1(l.app as Record<string, unknown>) as unknown as UtopiaPackage).map((message) => ({ message, severity: 2 as const, range: at(whereInYaml(l, message)), source: "utopia-lint" }))];
}

const ID_KEYS = new Set(["child", "componentId", "trigger", "content"]);
/** What a string points at, by where it stands: an action's name, or a component's id (a list entry, or one of ID_KEYS). */
function targetOf(root: Node, name: string, path: (string | number)[]): Node | undefined {
  const key = path.at(-1);
  if ((key === "name" && path.at(-2) === "event") || key === "call" || key === "run") return findNodeAtLocation(root, ["utopia", "actions", name])?.parent;
  if (typeof key !== "number" && !ID_KEYS.has(key!)) return undefined;
  const c = componentNode(root, name);
  return c && prop(c, "id");
}
/** Go to definition: an action name (a button's event, a `call`, a schedule's `run`) → the action; a component id used as child/children → its definition. */
export function definition(doc: TextDocument, pos: Position) {
  if (doc.languageId === "yaml") return null;
  const root = parseTree(doc.getText());
  const here = root && findNodeAtOffset(root, doc.offsetAt(pos), true);
  if (!root || here?.type !== "string") return null;
  const target = targetOf(root, String(here.value), getNodePath(here));
  return target ? { uri: doc.uri, range: range(doc, target) } : null;
}

export const complete = (doc: TextDocument, pos: Position) => doc.languageId === "yaml" ? null : service.doComplete(doc, pos, service.parseJSONDocument(doc));
export const hover = (doc: TextDocument, pos: Position) => doc.languageId === "yaml" ? null : service.doHover(doc, pos, service.parseJSONDocument(doc));
