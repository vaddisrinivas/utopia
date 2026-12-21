// App files as YAML (ADR 0077): parse with line numbers, find a key path's line, and turn a short file into the full app. JSON is still read: it is YAML.
import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Document, type Node } from "yaml";
import { fullApp, isShort, ShortError } from "@utopia/blocks/shortForm";
import { locate } from "@utopia/spec/src/where";

export type Problem = { line: number; col: number; endCol?: number; message: string };
export type Loaded = { value?: unknown; app?: unknown; short: boolean; doc: Document; where: (path: (string | number)[]) => { line: number; col: number } | undefined; pos: (offset: number) => { line: number; col: number }; nodeAt: (path: (string | number)[]) => Node | undefined; problems: Problem[] };

/** Parse a YAML (or JSON) app file. `problems` are syntax errors and short-form errors with their line, each saying how to fix it; `app` is the full app (a short file expanded). */
export function loadYaml(text: string): Loaded {
  const lc = new LineCounter(), doc = parseDocument(text.replace(/^﻿/, ""), { lineCounter: lc, prettyErrors: false });
  const pos = (o: number) => { const p = lc.linePos(o); return { line: p.line, col: p.col }; };
  // a path's node, or its key when it is a map entry (so the line is the one that says `broken:`, not the one under it)
  const nodeAt = (path: (string | number)[]) => {
    const parent = path.length ? doc.getIn(path.slice(0, -1), true) : undefined, last = path.at(-1);
    const pair = isMap(parent) ? parent.items.find((i) => isScalar(i.key) && i.key.value === last) : undefined;
    return (pair?.key as Node | undefined) ?? (doc.getIn(path, true) as Node | undefined);
  };
  const where = (path: (string | number)[]) => { for (let n = path.length; n >= 0; n--) { const node = nodeAt(path.slice(0, n)); if (node?.range) return pos(node.range[0]); } };
  const problems: Problem[] = doc.errors.map((e) => ({ ...pos(e.pos[0]), message: `${e.message.split("\n")[0]} (YAML: check the indentation and that every "key:" has a space after the colon)` }));
  if (problems.length) return { short: false, doc, where, pos, nodeAt, problems };
  const value = doc.toJS({ maxAliasCount: 20 });
  const short = isShort(value);
  try { return { value, app: fullApp(value), short, doc, where, pos, nodeAt, problems }; } catch (e) {
    if (e instanceof ShortError) return { value, short, doc, where, pos, nodeAt, problems: [{ ...(where(e.path) ?? { line: 1, col: 1 }), message: e.message }] };
    throw e;
  }
}

/** Where a check()/lint() message about a full app points in its YAML (the top of `lists` for a short file, the first line when it names nothing). */
export function whereInYaml(l: Loaded, message: string): { line: number; col: number } {
  if (l.short) return l.where(["lists"]) ?? { line: 1, col: 1 };
  const comps = (): Node[] => { const out: Node[] = []; const ms = l.doc.getIn(["messages"], true); if (isSeq(ms)) for (const m of ms.items) { const cs = isMap(m) ? m.getIn(["createSurface", "components"], true) : undefined; if (isSeq(cs)) out.push(...(cs.items as Node[])); } return out; };
  const node = locate<Node>(message, (...p) => l.nodeAt(p), (id) => comps().find((c) => isMap(c) && c.get("id") === id));
  return (node?.range && l.pos(node.range[0])) || { line: 1, col: 1 };
}
