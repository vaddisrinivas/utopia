// The app-file language server's logic (U071), apart from the wiring: JSON-Schema completion and hover (vscode-json-languageservice),
// diagnostics from check() and lint() placed on the node they name, and go-to-definition for action names and component ids.
// bin/utopia-lsp.mts speaks LSP over stdio; an editor runs it for *.utopia.json.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findNodeAtLocation, findNodeAtOffset, getNodePath, parseTree, type Node } from "jsonc-parser";
import { getLanguageService, TextDocument, type Diagnostic, type Position } from "vscode-json-languageservice";
import { check, lint, type UtopiaPackage } from "../../../src/utopia/package";

const schema = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../utopia-v1.schema.json"), "utf8"));
const SCHEMA_URI = "inmemory://schema/utopia-v1.json"; // an id only: the service never fetches it
const service = getLanguageService({ schemaRequestService: async (uri) => (uri === SCHEMA_URI ? JSON.stringify(schema) : Promise.reject(new Error(`no schema ${uri}`))) });
service.configure({ allowComments: false, schemas: [{ uri: SCHEMA_URI, fileMatch: ["*.utopia.json", "*"], schema }] });

export const open = (text: string, uri = "file:///app.utopia.json") => TextDocument.create(uri, "json", 1, text);

const range = (doc: TextDocument, n: Node | undefined) => (n ? { start: doc.positionAt(n.offset), end: doc.positionAt(n.offset + n.length) } : { start: { line: 0, character: 0 }, end: doc.positionAt(0) });
const comps = (root: Node) => (findNodeAtLocation(root, ["messages"])?.children ?? []).flatMap((m) => findNodeAtLocation(m, ["createSurface", "components"])?.children ?? []);
const prop = (n: Node, k: string) => n.children?.find((c) => c.type === "property" && c.children?.[0].value === k)?.children?.[1];
const componentNode = (root: Node, id: string) => comps(root).find((c) => prop(c, "id")?.value === id);

/** Where a check()/lint() message points: the action, component, list or utopia key it names; the whole file's start when it names none. */
function where(root: Node, message: string): Node | undefined {
  const m = (re: RegExp) => re.exec(message)?.[1];
  const action = m(/^(?:action|function|call) "?([\w-]+)/) ?? m(/^action ([\w-]+)/), at = (...p: string[]) => findNodeAtLocation(root, p);
  if (action && at("utopia", "actions", action)) return at("utopia", "actions", action);
  const comp = m(/component ([\w-]+)/) ?? m(/at ([\w-]+)$/) ?? m(/^(?:TextField|Button|Image) ([\w-]+)/);
  if (comp && componentNode(root, comp)) return componentNode(root, comp);
  const list = m(/^(?:lists|model|types|accepts) ([\w-]+)/);
  if (list) return at("utopia", "lists", list) ?? at("utopia", "model", list) ?? at("utopia", "types", list);
  const key = m(/^utopia: unknown key "([^"]+)"/);
  if (key) return at("utopia", key);
  const top = m(/^(computed|widget|schedule|migrations|strings|permissions|needs|wants|shares|uses|hosts|connectors|dataVersion)\b/);
  return top ? at("utopia", top) : undefined;
}

/** Problems for a whole file: not JSON, check() errors, then lint() warnings and the schema's complaints. */
export async function diagnostics(doc: TextDocument): Promise<Diagnostic[]> {
  const text = doc.getText(), root = parseTree(text, [], { allowTrailingComma: false });
  let app: unknown;
  try { app = JSON.parse(text); } catch (e) { return [{ message: `not JSON: ${(e as Error).message}`, severity: 1 as const, range: range(doc, root), source: "utopia" }]; }
  const errors = check(app), out: Diagnostic[] = errors.map((message) => ({ message, severity: 1 as const, range: range(doc, root && where(root, message)), source: "utopia-check" }));
  if (errors.length) return out;
  lint(app as UtopiaPackage).forEach((message) => out.push({ message, severity: 2 as const, range: range(doc, root && where(root, message)), source: "utopia-lint" }));
  const shape = await service.doValidation(doc, service.parseJSONDocument(doc));
  return [...out, ...shape.map((d) => ({ ...d, severity: 2 as const, source: "utopia-schema" }))];
}

/** Go to definition: an action name (a button's event, a `call`, a schedule's `run`) → the action; a component id used as child/children → its definition. */
export function definition(doc: TextDocument, pos: Position) {
  const root = parseTree(doc.getText());
  const here = root && findNodeAtOffset(root, doc.offsetAt(pos), true);
  if (!root || here?.type !== "string") return null;
  const name = String(here.value), path = getNodePath(here), key = path.at(-1);
  const target = (key === "name" && path.at(-2) === "event") || key === "call" || key === "run" ? findNodeAtLocation(root, ["utopia", "actions", name])?.parent
    : typeof key === "number" || key === "child" || key === "componentId" || key === "trigger" || key === "content" ? componentNode(root, name) && prop(componentNode(root, name)!, "id")
    : undefined;
  return target ? { uri: doc.uri, range: range(doc, target) } : null;
}

export const complete = (doc: TextDocument, pos: Position) => service.doComplete(doc, pos, service.parseJSONDocument(doc));
export const hover = (doc: TextDocument, pos: Position) => service.doHover(doc, pos, service.parseJSONDocument(doc));
