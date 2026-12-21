// SVG inspector/optimizer/converters on svgo (parser, optimizer, serializer), and DOT (Graphviz) graphs laid out by dagre.
import { UserError } from "@utopia/util/say";
import { optimize as svgo, type CustomPlugin, type PluginConfig, type XastElement } from "svgo/browser";
import dagre from "@dagrejs/dagre";
import { formatHex } from "culori";
import { file, str, utf8, b64, type Bytes, type Inputs, type Tool } from "./kit";
import { bool, ch, fil, long, N, nf, S, T } from "./devutil-lib";

/** Run svgo with these plugins; `visit` sees every element (the first is checked to be <svg>). */
const run = (src: string, plugins: PluginConfig[], visit?: (e: XastElement) => void, pretty = false) => {
  const check: CustomPlugin = { name: "check", fn: (root) => { const r = root.children.find((n) => n.type === "element"); if (!r || r.name.replace(/^.*:/, "") !== "svg") throw new UserError("Not an SVG (no <svg> root element)"); return visit ? { element: { enter: visit } } : null; } };
  return svgo(src, { plugins: [check, ...plugins], js2svg: pretty ? { pretty: true, indent: 2 } : {} }).data.trim();
};
const COLOR_ATTR = new Set(["fill", "stroke", "stop-color", "flood-color", "lighting-color", "color"]);
type OptOpts = { precision: number; removeIds: boolean; keepTitle: boolean };
const optimize = (src: string, o: OptOpts) => run(src, [{ name: "preset-default", params: { floatPrecision: o.precision, overrides: o.removeIds ? {} : { cleanupIds: false } } }, ...(o.keepTitle ? [] : (["removeTitle", "removeDesc"] as const))]);

function inspect(src: string, bytes: number) {
  const counts: Record<string, number> = {}, colors = new Set<string>(), fonts = new Set<string>(), ids: string[] = [], images: string[] = [], risks = new Set<string>();
  let commands = 0, root: XastElement | undefined;
  const color = (v: string) => { if (!/^(none|currentcolor|inherit|transparent)$/i.test(v) && !v.startsWith("url(")) colors.add(formatHex(v) ?? v); };
  run(src, [], (e) => {
    root ??= e;
    counts[e.name] = (counts[e.name] ?? 0) + 1;
    if (e.name === "script") risks.add("contains <script>");
    if (e.name === "foreignObject") risks.add("contains <foreignObject> (embedded HTML)");
    for (const [k, v] of Object.entries(e.attributes)) {
      if (k === "id") ids.push(v);
      if (/^on/i.test(k)) risks.add(`event handler attribute ${k}`);
      if (COLOR_ATTR.has(k)) color(v);
      if (k === "style") for (const d of v.split(";")) { const [p, val] = d.split(":").map((x) => x?.trim()); if (p && val && COLOR_ATTR.has(p)) color(val); if (p === "font-family" && val) fonts.add(val); }
      if (k === "font-family") fonts.add(v);
      if (k === "d") commands += (v.match(/[a-df-z]/gi) ?? []).length;
      if (/(^|:)href$/.test(k) && !v.startsWith("#")) { images.push(v.startsWith("data:") ? `${v.slice(0, v.indexOf(",") > 0 ? v.indexOf(",") : 30)} (${v.length} chars inline)` : v); if (/^(https?:)?\/\//i.test(v)) risks.add(`external reference ${v}`); if (/^javascript:/i.test(v)) risks.add("javascript: link"); }  // error-ok: a regex test or fixed label, not an error message
    }
  });
  const at = root!.attributes, vb = at.viewBox;
  return {
    bytes, width: at.width ?? null, height: at.height ?? null, viewBox: vb ?? null,
    elements: Object.values(counts).reduce((a, b) => a + b, 0), byTag: Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
    pathCommands: commands, colors: [...colors], fonts: [...fonts], ids, images, comments: (src.match(/<!--/g) ?? []).length,
    risks: [...risks], ...(vb ? {} : { note: "No viewBox: the drawing will not scale cleanly" }),
  };
}

// ---- converters
const mapAttrs = (e: XastElement, f: (k: string, v: string) => [string, string] | null) => { e.attributes = Object.fromEntries(Object.entries(e.attributes).map(([k, v]) => f(k, v)).filter((x): x is [string, string] => !!x)); };
const camel = (k: string) => (k === "class" ? "className" : k === "for" ? "htmlFor" : k.startsWith("data-") || k.startsWith("aria-") ? k : k.replace(/[:-]([a-z])/g, (_, c: string) => c.toUpperCase()));
const toJsx = (src: string) => run(src, [], (e) => mapAttrs(e, (k, v) => (/^xmlns:/.test(k) ? null : [k === "style" ? k : camel(k), v])), true)
  .replace(/ style="([^"]*)"/g, (_, s: string) => ` style={{ ${s.split(";").filter((d) => d.trim()).map((d) => { const [p, ...r] = d.split(":"); return `${p.trim().replace(/-([a-z])/g, (_x, c: string) => c.toUpperCase())}: ${JSON.stringify(r.join(":").trim())}`; }).join(", ")} }}`);
const dataUri = (svg: string) => `data:image/svg+xml,${svg.replace(/\s+/g, " ").replace(/"/g, "'").replace(/[%#<>{}]/g, (c) => encodeURIComponent(c))}`;

// ---- DOT
type DotNode = { id: string; label: string; shape: string; color?: string; fill?: string };
type DotEdge = { a: string; b: string; label?: string };
function parseDot(src: string) {
  const s = src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\n)\s*#[^\n]*/g, "\n").replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*/g, (_m, q) => q ?? "");
  const toks = s.match(/"(?:\\.|[^"\\])*"|->|--|[{}[\];,=]|[^\s{}[\];,="]+/g) ?? [];
  let p = 0;
  const peek = () => toks[p], next = () => toks[p++], id = (t: string) => (t.startsWith('"') ? t.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, "\n") : t);
  if (peek()?.toLowerCase() === "strict") next();
  const kind = next()?.toLowerCase();
  if (kind !== "digraph" && kind !== "graph") throw new UserError("DOT must start with 'digraph' or 'graph'");
  if (peek() !== "{") next();
  if (next() !== "{") throw new UserError("{m}", { m: "Expected { after the graph name" });
  const nodes = new Map<string, DotNode>(), edges: DotEdge[] = [], g: Record<string, string> = {};
  const defs: Record<string, string>[] = [{}];
  const attrs = () => { const a: Record<string, string> = {}; while (peek() === "[") { next(); while (peek() && peek() !== "]") { const k = id(next()); if (peek() === "=") { next(); a[k] = id(next()); } if (peek() === "," || peek() === ";") next(); } next(); } return a; };
  const node = (n: string, a: Record<string, string> = {}) => {
    const d = { ...defs[defs.length - 1], ...a }, cur = nodes.get(n);
    const v: DotNode = { id: n, label: d.label ?? cur?.label ?? n, shape: d.shape ?? cur?.shape ?? "ellipse", color: d.color ?? cur?.color, fill: d.fillcolor ?? cur?.fill };
    nodes.set(n, v);
  };
  const block = (): string[] => {
    const seen: string[] = [];
    while (peek() && peek() !== "}") {
      let t = next();
      if (t === ";" || t === ",") continue;
      const lt = t.toLowerCase();
      if (lt === "node" || lt === "edge" || lt === "graph") { const a = attrs(); if (lt === "node") Object.assign(defs[defs.length - 1], a); else if (lt === "graph") Object.assign(g, a); continue; }
      const group = (): string[] => { if (t.toLowerCase() === "subgraph") { if (peek() !== "{") next(); t = next(); } if (t === "{") { defs.push({ ...defs[defs.length - 1] }); const ids = block(); defs.pop(); next(); return ids; } const n = id(t); if (peek() === ":") { next(); next(); } return [n]; };
      if (peek() === "=" && t !== "{") { next(); g[id(t)] = id(next()); continue; }
      let left = group();
      const chain: string[][] = [left];
      while (peek() === "->" || peek() === "--") { next(); t = next(); left = group(); chain.push(left); }
      const a = attrs();
      if (chain.length === 1) { for (const n of chain[0]) { node(n, a); seen.push(n); } continue; }
      for (const ids of chain) for (const n of ids) { if (!nodes.has(n)) node(n); seen.push(n); }
      for (let k = 1; k < chain.length; k++) for (const x of chain[k - 1]) for (const y of chain[k]) edges.push({ a: x, b: y, label: a.label });
    }
    return seen;
  };
  block();
  return { directed: kind === "digraph", nodes: [...nodes.values()], edges, rankdir: (g.rankdir ?? "TB").toUpperCase(), label: g.label };
}

/** Lay out with dagre (layered, like Graphviz dot) and draw nodes, edges and labels as SVG. Self-loops are left out. */
function layoutDot(src: string) {
  const G = parseDot(src);
  if (!G.nodes.length) throw new UserError("The graph has no nodes");
  const size = (nd: DotNode): [number, number] => {
    const lines = nd.label.split("\n"), w = Math.max(...lines.map((l) => l.length)) * 7.5 + 28, h = lines.length * 16 + 20;
    return nd.shape === "circle" ? [Math.max(w, h), Math.max(w, h)] : nd.shape === "diamond" ? [w * 1.4, h * 1.5] : [w, h];
  };
  const g = new dagre.graphlib.Graph({ multigraph: true }).setGraph({ rankdir: G.rankdir, nodesep: 28, ranksep: 70, marginx: 20, marginy: 20 });
  for (const nd of G.nodes) { const [width, height] = size(nd); g.setNode(nd.id, { width, height }); }
  G.edges.forEach((e, k) => { if (e.a !== e.b) g.setEdge(e.a, e.b, { label: e.label, width: e.label ? e.label.length * 7 + 6 : 0, height: e.label ? 14 : 0 }, String(k)); });
  dagre.layout(g);
  const W = Math.ceil(g.graph().width ?? 0), H = Math.ceil(g.graph().height ?? 0), f = (x: number) => +x.toFixed(1);
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const parts = g.edges().map((ed) => {
    const e = g.edge(ed), pts = (e.points ?? []).map((p: { x: number; y: number }) => `${f(p.x)},${f(p.y)}`).join(" ");
    return `<polyline class="edge" points="${pts}" fill="none" stroke="#333"${G.directed ? ' marker-end="url(#a)"' : ""}/>` + (e.label ? `<text x="${f(e.x!)}" y="${f(e.y! + 4)}" font-size="12" text-anchor="middle" fill="#333">${esc(String(e.label))}</text>` : "");
  });
  for (const nd of G.nodes) {
    const { x, y } = g.node(nd.id), [w, h] = size(nd), st = `fill="${esc(nd.fill ?? "#fff")}" stroke="${esc(nd.color ?? "#333")}"`;
    const shape = /^(box|rect|rectangle|square|record)$/.test(nd.shape) ? `<rect x="${f(x - w / 2)}" y="${f(y - h / 2)}" width="${f(w)}" height="${f(h)}" ${st}/>`  // error-ok: a regex test or fixed label, not an error message
      : nd.shape === "diamond" ? `<polygon points="${f(x)},${f(y - h / 2)} ${f(x + w / 2)},${f(y)} ${f(x)},${f(y + h / 2)} ${f(x - w / 2)},${f(y)}" ${st}/>`
        : /^(plaintext|plain|none)$/.test(nd.shape) ? "" : `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(w / 2)}" ry="${f(h / 2)}" ${st}/>`;  // error-ok: a regex test or fixed label, not an error message
    const lines = nd.label.split("\n");
    parts.push(`<g class="node" id="${esc(nd.id)}">${shape}${lines.map((l, k) => `<text x="${f(x)}" y="${f(y + (k - (lines.length - 1) / 2) * 16 + 4.5)}" text-anchor="middle" font-size="14">${esc(l)}</text>`).join("")}</g>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica, Arial, sans-serif"><defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#333"/></marker></defs><rect width="100%" height="100%" fill="#fff"/>${parts.join("")}</svg>`;
}

const PREC = nf("precision", 3, { hint: "decimal places kept" });
const svgIn = (i: Inputs) => { const f = i.file as Bytes | undefined; const s = f ? str(f.data) : S(i.svg); if (!s.trim()) throw new UserError("Paste SVG markup or pick an .svg file"); return { s, name: f?.name ?? "image.svg" }; };
const SVG_A = '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<!-- Created with Inkscape -->\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="100.000" height="100" viewBox="0 0 100 100" inkscape:version="1.2">\n  <metadata><rdf:RDF/></metadata>\n  <g>\n    <g id="layer1">\n      <path id="p1" d="M 10.0000,10.5000 L 90.25,10.5 L 90.25,-0.75 Z" fill="#FFFFFF" stroke="rgb(255, 0, 0)" style="stroke-width: 2.000; fill-opacity: 0.5"/>\n    </g>\n    <g></g>\n  </g>\n  <circle cx="50.0004" cy="50" r="20" fill="url(#grad)"/>\n  <defs><linearGradient id="grad"><stop offset="0" stop-color="#000000"/></linearGradient></defs>\n</svg>\n';
const SVG_A_MIN = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path fill="#fff" stroke="red" d="M10 10.5h80.25V-.75Z" style="stroke-width:2;fill-opacity:.5"/><circle cx="50" cy="50" r="20" fill="url(#a)"/><defs><linearGradient id="a"><stop offset="0"/></linearGradient></defs></svg>';
const SVG_B = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" onload="alert(1)"><style>.a{fill:red}</style><a href="https://evil.example/x"><text font-family="Inter">Hi</text></a><image href="data:image/png;base64,AAAA"/><script>alert(2)</script></svg>';

export const tools: Tool[] = [
  T("svg-inspector", "SVG Inspector", "image", "What an SVG contains: size, viewBox, element counts, colours, fonts, embedded images and risky content (scripts, handlers, external links).",
    [fil("file", "image/svg+xml", { optional: true }), long("svg", "", { hint: "or paste SVG markup" })],
    (i) => { const { s } = svgIn(i); return inspect(s, utf8(s).length); },
    [[{ svg: SVG_A }, { bytes: 785, width: "100.000", height: "100", viewBox: "0 0 100 100", elements: 11, byTag: { g: 3, circle: 1, defs: 1, linearGradient: 1, metadata: 1, path: 1, "rdf:RDF": 1, stop: 1, svg: 1 }, pathCommands: 4, colors: ["#ffffff", "#ff0000", "#000000"], fonts: [], ids: ["layer1", "p1", "grad"], images: [], comments: 1, risks: [] }],
      [{ svg: SVG_B }, (o) => { const x = o as { risks: string[]; fonts: string[]; images: string[]; note?: string }; return x.risks.length === 3 && x.risks.includes("contains <script>") && x.risks.includes("event handler attribute onload") && x.fonts[0] === "Inter" && x.images.length === 2 && x.images[1] === "data:image/png;base64 (26 chars inline)" && !!x.note; }]]),

  T("svg-optimizer", "SVG Optimizer", "image", "Shrink an SVG file: drop editor metadata, comments and unused ids, unwrap empty groups, round numbers and shorten paths and colours.",
    [fil("file", "image/svg+xml"), PREC, bool("removeUnusedIds", true), bool("keepTitle", true)],
    (i) => {
      const { s, name } = svgIn(i), out = optimize(s, { precision: N(i.precision, 3), removeIds: i.removeUnusedIds !== false, keepTitle: i.keepTitle !== false });
      return [file(name.replace(/(\.min)?\.svg$/i, "") + ".min.svg", out, "image/svg+xml"), file("report.txt", `${utf8(s).length} → ${utf8(out).length} bytes (${Math.round((1 - utf8(out).length / utf8(s).length) * 1000) / 10}% smaller)`, "text/plain")];
    },
    [[{ file: file("a.svg", SVG_A, "image/svg+xml") }, [file("a.min.svg", SVG_A_MIN, "image/svg+xml"), file("report.txt", "785 → 307 bytes (60.9% smaller)", "text/plain")]]]),

  T("svgo", "SVG Minify (text)", "image", "Minify pasted SVG markup with the same cleanups as the optimizer, choosing numeric precision.",
    [long("svg", ""), PREC, bool("removeUnusedIds", true), bool("keepTitle", true)],
    (i) => optimize(svgIn(i).s, { precision: N(i.precision, 3), removeIds: i.removeUnusedIds !== false, keepTitle: i.keepTitle !== false }),
    [[{ svg: SVG_A }, SVG_A_MIN],
      [{ svg: '<svg xmlns="http://www.w3.org/2000/svg"><title>Logo</title><!--! keep --><path id="x" d="M 0.123456 -0.5 l 1e2 3.33333"/><g><g/></g></svg>', precision: 2, removeUnusedIds: false }, '<svg xmlns="http://www.w3.org/2000/svg"><title>Logo</title><!--! keep--><path id="x" d="m.12-.5 100 3.33"/></svg>']]),

  T("svg-tools", "SVG Tools", "image", "Pretty-print, minify, make CSS data URIs (URL-encoded or base64), convert to JSX, or recolour to currentColor.",
    [fil("file", "image/svg+xml", { optional: true }), long("svg", "", { hint: "or paste SVG markup" }), ch("action", ["pretty", "minify", "data-uri", "base64", "jsx", "currentColor", "strip-size"])],
    (i) => {
      const { s } = svgIn(i), a = S(i.action, "pretty");
      if (a === "pretty") return run(s, [], undefined, true);
      if (a === "minify") return optimize(s, { precision: 3, removeIds: true, keepTitle: true });
      if (a === "data-uri") return dataUri(optimize(s, { precision: 3, removeIds: true, keepTitle: true }));
      if (a === "base64") return `data:image/svg+xml;base64,${b64(utf8(s.trim()))}`;
      if (a === "jsx") return toJsx(s);
      let root = true;
      return run(s, [], (e) => {
        if (a === "strip-size" && root) { const { width: w, height: h } = e.attributes; if (!e.attributes.viewBox && w && h) e.attributes.viewBox = `0 0 ${parseFloat(w)} ${parseFloat(h)}`; delete e.attributes.width; delete e.attributes.height; }
        else if (a !== "strip-size") mapAttrs(e, (k, v) => [k, (k === "fill" || k === "stroke") && !/^(none|url\()/i.test(v) ? "currentColor" : v]);
        root = false;
      });
    },
    [[{ svg: '<svg xmlns="http://www.w3.org/2000/svg"><g><path d="M0 0"/><text>a &amp; b</text></g></svg>', action: ["pretty"] }, '<svg xmlns="http://www.w3.org/2000/svg">\n  <g>\n    <path d="M0 0"/>\n    <text>a &amp; b</text>\n  </g>\n</svg>'],
      [{ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="#FF0000"/></svg>', action: ["data-uri"] }, "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'%3E%3Ccircle cx='4' cy='4' r='4' fill='red'/%3E%3C/svg%3E"],
      [{ svg: "<svg/>", action: ["base64"] }, "data:image/svg+xml;base64,PHN2Zy8+"],
      [{ svg: '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" class="i"><path stroke-width="2" fill-rule="evenodd" style="stroke-linecap: round; fill: red"/><use xlink:href="#a"/></svg>', action: ["jsx"] }, '<svg xmlns="http://www.w3.org/2000/svg" className="i">\n  <path strokeWidth="2" fillRule="evenodd" style={{ strokeLinecap: "round", fill: "red" }}/>\n  <use xlinkHref="#a"/>\n</svg>'],
      [{ svg: '<svg width="24" height="16"><path fill="#123" stroke="none"/><rect fill="url(#g)" stroke="red"/></svg>', action: ["currentColor"] }, '<svg width="24" height="16"><path fill="currentColor" stroke="none"/><rect fill="url(#g)" stroke="currentColor"/></svg>'],
      [{ svg: '<svg width="24px" height="16"></svg>', action: ["strip-size"] }, '<svg viewBox="0 0 24 16"/>']]),

  T("design.graphviz", "Graph Diagram (DOT)", "design", "Lay out a Graphviz DOT graph (layered, top-down or left-right) and draw it as SVG.",
    [fil("file", "text/vnd.graphviz,.dot,.gv", { optional: true }), long("dot", "digraph G {\n  rankdir=TB\n  start [shape=box]\n  start -> parse -> check\n  check -> done [label=\"ok\"]\n  check -> parse [label=\"retry\"]\n}")],
    (i) => { const f = i.file as Bytes | undefined, src = f ? str(f.data) : S(i.dot); return file(`${(f?.name ?? "graph.dot").replace(/\.(dot|gv)$/i, "")}.svg`, layoutDot(src), "image/svg+xml"); },
    [[{ dot: "digraph { a -> b -> c; a -> c }" }, (o) => {
      const s = str((o as Bytes).data), y = (id: string) => +new RegExp(`id="${id}"><ellipse cx="[\\d.]+" cy="([\\d.]+)"`).exec(s)![1];
      return (s.match(/class="edge"/g) ?? []).length === 3 && y("a") < y("b") && y("b") < y("c") && (s.match(/marker-end/g) ?? []).length === 3 && !!run(s, []);
    }],
      [{ dot: 'graph "x" { rankdir=LR; node [shape=box]; "long name" -- b; b -- {c d} [label="2"] /* c */ }' }, (o) => {
        const s = str((o as Bytes).data), x = (id: string) => +new RegExp(`id="${id}"><rect x="([-\\d.]+)"`).exec(s)![1];
        return x("long name") < x("b") && x("b") < x("c") && x("c") === x("d") && !s.includes("marker-end") && (s.match(/>2<\/text>/g) ?? []).length === 2;
      }],
      [{ dot: "digraph { a -> b; b -> a; a -> a }" }, (o) => (str((o as Bytes).data).match(/class="edge"/g) ?? []).length === 2]]),
];
