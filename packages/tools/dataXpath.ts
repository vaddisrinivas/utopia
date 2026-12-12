// XPath 1.0 over the `xpath` library and an xmldom copy of the document (plus ends-with / lower-case / upper-case from XPath 2).
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import xpath from "xpath";
import { serialize, type XEl } from "./dataXml";

type Str = { stringValue(): string };
const functions = (name: string) => ({
  "ends-with": (_: unknown, a: Str, b: Str) => a.stringValue().endsWith(b.stringValue()),
  "lower-case": (_: unknown, a: Str) => a.stringValue().toLowerCase(),
  "upper-case": (_: unknown, a: Str) => a.stringValue().toUpperCase(),
} as Record<string, unknown>)[name];

/** Result as text: node-sets one per line (elements as XML, attributes/text as values), other values as their string. */
export function evalXpath(doc: XEl, expr: string): string {
  const dom = new DOMParser().parseFromString(serialize(doc), "text/xml");
  const r = xpath.parse(expr).evaluate({ node: dom as never, functions } as never) as unknown as { toArray?(): { nodeType: number; value?: string; data?: string }[]; stringValue(): string };
  return r.toArray ? r.toArray().map((n) => (n.nodeType === 2 ? n.value : n.nodeType === 3 || n.nodeType === 4 ? n.data : new XMLSerializer().serializeToString(n as never))).join("\n") : r.stringValue();
}
