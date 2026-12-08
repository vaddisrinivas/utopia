// SVG inspector/optimizer/converters and a small DOT (Graphviz) layout engine, on a tiny XML parser.
import { file, str, utf8, b64, type Bytes, type Inputs, type Tool } from "./kit";
import { bool, ch, fil, long, N, nf, S, T } from "./devutil-lib";

type El = { name: string; attrs: [string, string][]; kids: Node[] };
type Node = El | { text: string; raw?: boolean } | { comment: string } | { pi: string } | { doctype: string };
const isEl = (n: Node): n is El => "name" in n;

const unent = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()]));
const escT = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escA = (s: string) => escT(s).replace(/"/g, "&quot;");

/** Parses XML into a node list (top level). Throws on mismatched tags. */
function parseXml(src: string): Node[] {
  const root: El = { name: "#root", attrs: [], kids: [] }, stack = [root];
  const top = () => stack[stack.length - 1];
  let i = 0;
  while (i < src.length) {
    if (src[i] !== "<") { const j = src.indexOf("<", i), t = src.slice(i, j < 0 ? src.length : j); top().kids.push({ text: unent(t) }); i = j < 0 ? src.length : j; continue; }
    if (src.startsWith("<!--", i)) { const j = src.indexOf("-->", i); if (j < 0) throw new Error("Unclosed comment"); top().kids.push({ comment: src.slice(i + 4, j) }); i = j + 3; continue; }
    if (src.startsWith("<![CDATA[", i)) { const j = src.indexOf("]]>", i); if (j < 0) throw new Error("Unclosed CDATA"); top().kids.push({ text: src.slice(i + 9, j), raw: true }); i = j + 3; continue; }
    if (src.startsWith("<?", i)) { const j = src.indexOf("?>", i); top().kids.push({ pi: src.slice(i + 2, j) }); i = j + 2; continue; }
    if (src.startsWith("<!", i)) { let d = 0, j = i; for (; j < src.length; j++) { if (src[j] === "[") d++; else if (src[j] === "]") d--; else if (src[j] === ">" && !d) break; } top().kids.push({ doctype: src.slice(i + 2, j) }); i = j + 1; continue; }
    if (src[i + 1] === "/") {
      const j = src.indexOf(">", i), name = src.slice(i + 2, j).trim();
      if (top().name !== name) throw new Error(`Mismatched </${name}> (open: <${top().name}>)`);
      stack.pop(); i = j + 1; continue;
    }
    const m = /^<([^\s/>]+)/.exec(src.slice(i, i + 200));
    if (!m) throw new Error(`Bad tag at ${i}`);
    const el: El = { name: m[1], attrs: [], kids: [] }, re = /\s*([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')|\s*(\/?)>/y;
    re.lastIndex = i + m[0].length;
    for (;;) {
      const a = re.exec(src);
      if (!a) throw new Error(`Malformed attributes in <${el.name}>`);
      if (a[1]) { el.attrs.push([a[1], unent(a[3] ?? a[4])]); continue; }
      top().kids.push(el);
      if (!a[5]) stack.push(el);
      i = re.lastIndex;
      break;
    }
  }
  if (stack.length > 1) throw new Error(`Unclosed <${top().name}>`);
  return root.kids;
}
type SerOpts = { indent?: string; keep?: boolean };
function serialize(nodes: Node[], o: SerOpts = {}, depth = 0): string {
  const pad = o.indent ? "\n" + o.indent.repeat(depth) : "";
  return nodes.map((n) => {
    if ("comment" in n) return `${pad}<!--${n.comment}-->`;
    if ("pi" in n) return `${pad}<?${n.pi}?>`;
    if ("doctype" in n) return `${pad}<!${n.doctype}>`;
    if ("text" in n) return n.raw ? `<![CDATA[${n.text}]]>` : o.indent ? (n.text.trim() ? escT(n.text.trim()) : "") : escT(n.text);
    const at = n.attrs.map(([k, v]) => ` ${k}="${escA(v)}"`).join("");
    if (!n.kids.length) return `${pad}<${n.name}${at}/>`;
    const inline = n.kids.every((k) => "text" in k);
    return `${pad}<${n.name}${at}>${inline ? serialize(n.kids, { ...o, indent: "" }) : serialize(n.kids, o, depth + 1) + pad}</${n.name}>`;
  }).join("").replace(depth ? /^$/ : /^\n/, "");
}
const walk = (ns: Node[], f: (e: El, parent?: El) => void, parent?: El) => { for (const n of ns) if (isEl(n)) { f(n, parent); walk(n.kids, f, n); } };
const attr = (e: El, k: string) => e.attrs.find((a) => a[0] === k)?.[1];
const svgRoot = (ns: Node[]) => { const r = ns.find((n): n is El => isEl(n)); if (!r || r.name.replace(/^.*:/, "") !== "svg") throw new Error("Not an SVG (no <svg> root element)"); return r; };

// ---- optimizer
const fmtNum = (x: number, p: number) => { let s = String(+x.toFixed(p)); if (s === "-0") s = "0"; return s.replace(/^(-?)0\./, "$1."); };
const NUM = /[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi;
function minPath(d: string, p: number) {
  const toks = d.match(/[a-df-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) ?? [];
  let o = "", last = "", prevNum = "";
  for (const t of toks) {
    if (/^[a-z]$/i.test(t)) { if (t !== last || "Mm".includes(t)) { o += t; prevNum = ""; } last = t === "M" ? "L" : t === "m" ? "l" : t; continue; }
    const s = fmtNum(+t, p);
    o += prevNum && !s.startsWith("-") && !(s.startsWith(".") && /[.e]/i.test(prevNum)) ? " " + s : s;
    prevNum = s;
  }
  return o;
}
const NAMED_HEX: Record<string, string> = { white: "#fff", black: "#000", yellow: "#ff0", fuchsia: "#f0f", magenta: "#f0f", cyan: "#0ff", aqua: "#0ff" };
const minColor = (v: string) => {
  let c = v.trim().toLowerCase();
  const rgb = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(c);
  if (rgb) c = "#" + rgb.slice(1).map((x) => Math.min(255, +x).toString(16).padStart(2, "0")).join("");
  if (NAMED_HEX[c]) c = NAMED_HEX[c];
  const h = /^#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3$/.exec(c);
  return h ? `#${h[1]}${h[2]}${h[3]}` : /^#[0-9a-f]{3,8}$/.test(c) ? c : v;
};
const EDITOR_NS = /^(inkscape|sodipodi|sketch|serif|figma|xmlns:(inkscape|sodipodi|sketch|serif|figma|dc|cc|rdf))(:|$)/;
const COLOR_ATTR = new Set(["fill", "stroke", "stop-color", "flood-color", "lighting-color", "color"]);
const NUM_ATTR = new Set(["x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height", "stroke-width", "opacity", "fill-opacity", "stroke-opacity", "offset", "font-size"]);
type OptOpts = { precision: number; removeIds: boolean; keepTitle: boolean };
function optimize(src: string, o: OptOpts): string {
  const nodes = parseXml(src), root = svgRoot(nodes), used = new Set<string>();
  walk([root], (e) => { for (const [k, v] of e.attrs) { for (const m of v.matchAll(/url\(\s*['"]?#([^'")\s]+)/g)) used.add(m[1]); if (/(^|:)href$/.test(k) && v.startsWith("#")) used.add(v.slice(1)); } if (e.name === "style") for (const k of e.kids) if ("text" in k) for (const m of k.text.matchAll(/#([\w-]+)/g)) used.add(m[1]); });
  const usesXlink = src.includes("xlink:");
  const clean = (ns: Node[], parent: El | null): Node[] => {
    const out: Node[] = [];
    for (const n of ns) {
      if ("comment" in n) { if (n.comment.startsWith("!")) out.push(n); continue; }
      if ("pi" in n || "doctype" in n) continue;
      if ("text" in n) { if (n.raw || (parent && /^(text|tspan|textPath|style|script|title|desc)$/.test(parent.name))) out.push(n); else if (n.text.trim()) out.push({ text: n.text.trim() }); continue; }
      const local = n.name;
      if (/^(metadata|sodipodi:namedview|inkscape:.*)$/.test(local) || (local === "title" && !o.keepTitle) || (local === "desc" && !o.keepTitle)) continue;
      n.attrs = n.attrs.filter(([k, v]) => !EDITOR_NS.test(k) && !(k === "xmlns:xlink" && !usesXlink) && k !== "version" && k !== "xml:space" && k !== "enable-background" && !(k === "id" && o.removeIds && !used.has(v)) && v.trim() !== "")
        .map(([k, v]): [string, string] => {
          if (k === "d") return [k, minPath(v, o.precision)];
          if (k === "points" || k === "viewBox" || k === "transform" || NUM_ATTR.has(k)) return [k, v.replace(NUM, (x) => fmtNum(+x, o.precision)).replace(/\s*,\s*|\s+/g, (s) => (s.includes(",") ? "," : " ")).trim()];
          if (COLOR_ATTR.has(k)) return [k, minColor(v)];
          if (k === "style") return [k, v.split(";").map((d) => d.trim()).filter(Boolean).map((d) => { const [p, ...r] = d.split(":"), val = r.join(":").trim(), pp = p.trim(); return `${pp}:${COLOR_ATTR.has(pp) ? minColor(val) : /^-?[\d.]+$/.test(val) ? fmtNum(+val, o.precision) : val}`; }).join(";")];
          return [k, v];
        });
      n.kids = clean(n.kids, n);
      if ((local === "g" || local === "defs") && !n.kids.length) continue;
      if (local === "g" && !n.attrs.length && parent) { out.push(...n.kids); continue; } // unwrap bare groups
      out.push(n);
    }
    return out;
  };
  return serialize(clean(nodes, null));
}

function inspect(src: string, bytes: number) {
  const nodes = parseXml(src), root = svgRoot(nodes), counts: Record<string, number> = {}, colors = new Set<string>(), fonts = new Set<string>(), ids: string[] = [], images: string[] = [], risks = new Set<string>();
  let commands = 0;
  walk([root], (e) => {
    counts[e.name] = (counts[e.name] ?? 0) + 1;
    if (e.name === "script") risks.add("contains <script>");
    if (e.name === "foreignObject") risks.add("contains <foreignObject> (embedded HTML)");
    for (const [k, v] of e.attrs) {
      if (k === "id") ids.push(v);
      if (/^on/i.test(k)) risks.add(`event handler attribute ${k}`);
      if (COLOR_ATTR.has(k) && !/^(none|currentcolor|inherit|transparent)$/i.test(v) && !v.startsWith("url(")) colors.add(minColor(v));
      if (k === "style") for (const d of v.split(";")) { const [p, val] = d.split(":").map((s) => s?.trim()); if (p && val && COLOR_ATTR.has(p) && !/^(none|currentcolor|inherit|transparent)$/i.test(val) && !val.startsWith("url(")) colors.add(minColor(val)); if (p === "font-family" && val) fonts.add(val); }
      if (k === "font-family") fonts.add(v);
      if (k === "d") commands += (v.match(/[a-df-z]/gi) ?? []).length;
      if (/(^|:)href$/.test(k) && !v.startsWith("#")) { images.push(v.startsWith("data:") ? `${v.slice(0, v.indexOf(",") > 0 ? v.indexOf(",") : 30)} (${v.length} chars inline)` : v); if (/^(https?:)?\/\//i.test(v)) risks.add(`external reference ${v}`); if (/^javascript:/i.test(v)) risks.add("javascript: link"); }
    }
  });
  const vb = attr(root, "viewBox");
  return {
    bytes, width: attr(root, "width") ?? null, height: attr(root, "height") ?? null, viewBox: vb ?? null,
    elements: Object.values(counts).reduce((a, b) => a + b, 0), byTag: Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
    pathCommands: commands, colors: [...colors], fonts: [...fonts], ids, images, comments: (src.match(/<!--/g) ?? []).length,
    risks: [...risks], ...(vb ? {} : { note: "No viewBox: the drawing will not scale cleanly" }),
  };
}

// ---- converters
const toJsx = (src: string) => {
  const nodes = parseXml(src); svgRoot(nodes);
  const camel = (k: string) => (k === "class" ? "className" : k === "for" ? "htmlFor" : k.startsWith("data-") || k.startsWith("aria-") ? k : k.replace(/[:-]([a-z])/g, (_, c: string) => c.toUpperCase()));
  const conv = (ns: Node[]): Node[] => ns.filter((n) => isEl(n) || ("text" in n && n.text.trim())).map((n) => {
    if (!isEl(n)) return n;
    return { name: n.name, attrs: n.attrs.filter(([k]) => !/^xmlns:/.test(k)).map(([k, v]): [string, string] => [k === "style" ? "style" : camel(k), v]), kids: conv(n.kids) };
  });
  return serialize(conv(nodes.filter(isEl)), { indent: "  " }).replace(/ style="([^"]*)"/g, (_, s: string) => ` style={{ ${s.split(";").filter((d) => d.trim()).map((d) => { const [p, ...r] = d.split(":"); return `${p.trim().replace(/-([a-z])/g, (_x, c: string) => c.toUpperCase())}: ${JSON.stringify(r.join(":").trim())}`; }).join(", ")} }}`);
};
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
  if (kind !== "digraph" && kind !== "graph") throw new Error("DOT must start with 'digraph' or 'graph'");
  if (peek() !== "{") next();
  if (next() !== "{") throw new Error("Expected { after the graph name");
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

function layoutDot(src: string) {
  const G = parseDot(src);
  if (!G.nodes.length) throw new Error("The graph has no nodes");
  const idx = new Map(G.nodes.map((n, k) => [n.id, k])), n = G.nodes.length;
  // Break cycles with a DFS, then rank by longest path.
  const out: number[][] = Array.from({ length: n }, () => []), state = new Uint8Array(n), E: [number, number, number][] = [];
  G.edges.forEach((e, k) => { const a = idx.get(e.a)!, b = idx.get(e.b)!; if (a !== b) out[a].push(k); });
  const dir = G.edges.map(() => true);
  const dfs = (v: number) => { state[v] = 1; for (const k of out[v]) { const w = idx.get(G.edges[k].b)!; if (state[w] === 1) dir[k] = false; else if (!state[w]) dfs(w); } state[v] = 2; };
  for (let v = 0; v < n; v++) if (!state[v]) dfs(v);
  G.edges.forEach((e, k) => { const a = idx.get(e.a)!, b = idx.get(e.b)!; if (a !== b) E.push(dir[k] ? [a, b, k] : [b, a, k]); });
  const rank = new Array(n).fill(0);
  for (let it = 0; it < n; it++) { let ch = false; for (const [a, b] of E) if (rank[b] < rank[a] + 1) { rank[b] = rank[a] + 1; ch = true; } if (!ch) break; }
  // Dummy nodes split long edges so every segment spans one rank.
  const vrank = [...rank], chains: number[][] = [];
  for (const [a, b] of E) { const c = [a]; for (let r = rank[a] + 1; r < rank[b]; r++) { vrank.push(r); c.push(vrank.length - 1); } c.push(b); chains.push(c); }
  const layers: number[][] = [];
  vrank.forEach((r, v) => (layers[r] ??= []).push(v));
  const up: number[][] = vrank.map(() => []), down: number[][] = vrank.map(() => []);
  for (const c of chains) for (let k = 1; k < c.length; k++) { down[c[k - 1]].push(c[k]); up[c[k]].push(c[k - 1]); }
  const pos = new Map<number, number>();
  const setPos = () => layers.forEach((l) => l.forEach((v, k) => pos.set(v, k)));
  setPos();
  for (let it = 0; it < 8; it++) {
    const order = it % 2 ? [...layers.keys()].reverse() : [...layers.keys()], nb = it % 2 ? down : up;
    for (const r of order) {
      const bc = (v: number) => (nb[v].length ? nb[v].reduce((a, w) => a + pos.get(w)!, 0) / nb[v].length : pos.get(v)!);
      layers[r] = layers[r].map((v) => [v, bc(v)] as const).sort((x, y) => x[1] - y[1]).map((x) => x[0]);
      layers[r].forEach((v, k) => pos.set(v, k));
    }
  }
  const lr = G.rankdir === "LR" || G.rankdir === "RL";
  const size = (v: number): [number, number] => {
    if (v >= n) return [0, 0];
    const lines = G.nodes[v].label.split("\n"), w = Math.max(...lines.map((l) => l.length)) * 7.5 + 28, h = lines.length * 16 + 20;
    return G.nodes[v].shape === "circle" ? [Math.max(w, h), Math.max(w, h)] : G.nodes[v].shape === "diamond" ? [w * 1.4, h * 1.5] : [w, h];
  };
  const GAP = 28, RANK = lr ? 90 : 70;
  const across = layers.map((l) => l.reduce((a, v) => a + (lr ? size(v)[1] : size(v)[0]) + GAP, -GAP)), wide = Math.max(...across);
  const xy = new Map<number, [number, number]>();
  let along = 20;
  layers.forEach((l, r) => {
    const deep = Math.max(...l.map((v) => (lr ? size(v)[0] : size(v)[1])), 0);
    let c = 20 + (wide - across[r]) / 2;
    for (const v of l) { const [w, h] = size(v), s = lr ? h : w; xy.set(v, lr ? [along + deep / 2, c + s / 2] : [c + s / 2, along + deep / 2]); c += s + GAP; }
    along += deep + RANK;
  });
  const W = Math.ceil(lr ? along - RANK + 20 : wide + 40), H = Math.ceil(lr ? wide + 40 : along - RANK + 20);
  const f = (x: number) => +x.toFixed(1), flip = G.rankdir === "BT" || G.rankdir === "RL";
  const P = (v: number): [number, number] => { const [x, y] = xy.get(v)!; return flip ? (lr ? [W - x, y] : [x, H - y]) : [x, y]; };
  // Clip an edge end to the node's border (box approximation; ellipse for round shapes).
  const clip = (v: number, [tx, ty]: [number, number]): [number, number] => {
    const [x, y] = P(v), [w, h] = size(v), dx = tx - x, dy = ty - y;
    if (v >= n || (!dx && !dy)) return [x, y];
    const round = /ellipse|circle|oval/.test(G.nodes[v].shape), t = round ? 1 / Math.hypot(dx / (w / 2), dy / (h / 2)) : Math.min(Math.abs(w / 2 / dx || Infinity), Math.abs(h / 2 / dy || Infinity));
    return [x + dx * t, y + dy * t];
  };
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const parts: string[] = [];
  E.forEach(([, , k], j) => {
    const c = chains[j], e = G.edges[k], pts = c.map(P);
    if (!dir[k]) { c.reverse(); pts.reverse(); }
    pts[0] = clip(c[0], pts[1]); pts[pts.length - 1] = clip(c[c.length - 1], pts[pts.length - 2]);
    parts.push(`<polyline class="edge" points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" fill="none" stroke="#333"${G.directed ? ' marker-end="url(#a)"' : ""}/>`);
    if (e.label) { const m = pts[Math.floor(pts.length / 2)], m0 = pts[Math.floor(pts.length / 2) - 1] ?? m; parts.push(`<text x="${f((m[0] + m0[0]) / 2 + 6)}" y="${f((m[1] + m0[1]) / 2)}" font-size="12" fill="#333">${esc(e.label)}</text>`); }
  });
  G.nodes.forEach((nd, v) => {
    const [x, y] = P(v), [w, h] = size(v), st = `fill="${esc(nd.fill ?? "#fff")}" stroke="${esc(nd.color ?? "#333")}"`;
    const shape = /^(box|rect|rectangle|square|record)$/.test(nd.shape) ? `<rect x="${f(x - w / 2)}" y="${f(y - h / 2)}" width="${f(w)}" height="${f(h)}" ${st}/>`
      : nd.shape === "diamond" ? `<polygon points="${f(x)},${f(y - h / 2)} ${f(x + w / 2)},${f(y)} ${f(x)},${f(y + h / 2)} ${f(x - w / 2)},${f(y)}" ${st}/>`
        : /^(plaintext|plain|none)$/.test(nd.shape) ? "" : `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(w / 2)}" ry="${f(h / 2)}" ${st}/>`;
    const lines = nd.label.split("\n");
    parts.push(`<g class="node" id="${esc(nd.id)}">${shape}${lines.map((l, k) => `<text x="${f(x)}" y="${f(y + (k - (lines.length - 1) / 2) * 16 + 4.5)}" text-anchor="middle" font-size="14">${esc(l)}</text>`).join("")}</g>`);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica, Arial, sans-serif"><defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#333"/></marker></defs><rect width="100%" height="100%" fill="#fff"/>${parts.join("")}</svg>`;
}

const PREC = nf("precision", 3, { hint: "decimal places kept" });
const svgIn = (i: Inputs) => { const f = i.file as Bytes | undefined; const s = f ? str(f.data) : S(i.svg); if (!s.trim()) throw new Error("Paste SVG markup or pick an .svg file"); return { s, name: f?.name ?? "image.svg" }; };
const SVG_A = '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<!-- Created with Inkscape -->\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="100.000" height="100" viewBox="0 0 100 100" inkscape:version="1.2">\n  <metadata><rdf:RDF/></metadata>\n  <g>\n    <g id="layer1">\n      <path id="p1" d="M 10.0000,10.5000 L 90.25,10.5 L 90.25,-0.75 Z" fill="#FFFFFF" stroke="rgb(255, 0, 0)" style="stroke-width: 2.000; fill-opacity: 0.5"/>\n    </g>\n    <g></g>\n  </g>\n  <circle cx="50.0004" cy="50" r="20" fill="url(#grad)"/>\n  <defs><linearGradient id="grad"><stop offset="0" stop-color="#000000"/></linearGradient></defs>\n</svg>\n';
const SVG_A_MIN = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path d="M10 10.5 90.25 10.5 90.25-.75Z" fill="#fff" stroke="#f00" style="stroke-width:2;fill-opacity:.5"/><circle cx="50" cy="50" r="20" fill="url(#grad)"/><defs><linearGradient id="grad"><stop offset="0" stop-color="#000"/></linearGradient></defs></svg>';
const SVG_B = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" onload="alert(1)"><style>.a{fill:red}</style><a href="https://evil.example/x"><text font-family="Inter">Hi</text></a><image href="data:image/png;base64,AAAA"/><script>alert(2)</script></svg>';

export const tools: Tool[] = [
  T("svg-inspector", "SVG Inspector", "image", "What an SVG contains: size, viewBox, element counts, colours, fonts, embedded images and risky content (scripts, handlers, external links).",
    [fil("file", "image/svg+xml", { optional: true }), long("svg", "", { hint: "or paste SVG markup" })],
    (i) => { const { s } = svgIn(i); return inspect(s, utf8(s).length); },
    [[{ svg: SVG_A }, { bytes: 729, width: "100.000", height: "100", viewBox: "0 0 100 100", elements: 11, byTag: { g: 3, circle: 1, defs: 1, linearGradient: 1, metadata: 1, path: 1, "rdf:RDF": 1, stop: 1, svg: 1 }, pathCommands: 4, colors: ["#fff", "#f00", "#000"], fonts: [], ids: ["layer1", "p1", "grad"], images: [], comments: 1, risks: [] }],
      [{ svg: SVG_B }, (o) => { const x = o as { risks: string[]; fonts: string[]; images: string[]; note?: string }; return x.risks.length === 3 && x.risks.includes("contains <script>") && x.risks.includes("event handler attribute onload") && x.fonts[0] === "Inter" && x.images.length === 2 && x.images[1] === "data:image/png;base64 (26 chars inline)" && !!x.note; }]]),

  T("svg-optimizer", "SVG Optimizer", "image", "Shrink an SVG file: drop editor metadata, comments and unused ids, unwrap empty groups, round numbers and shorten paths and colours.",
    [fil("file", "image/svg+xml"), PREC, bool("removeUnusedIds", true), bool("keepTitle", true)],
    (i) => {
      const { s, name } = svgIn(i), out = optimize(s, { precision: N(i.precision, 3), removeIds: i.removeUnusedIds !== false, keepTitle: i.keepTitle !== false });
      return [file(name.replace(/(\.min)?\.svg$/i, "") + ".min.svg", out, "image/svg+xml"), file("report.txt", `${utf8(s).length} → ${utf8(out).length} bytes (${Math.round((1 - utf8(out).length / utf8(s).length) * 1000) / 10}% smaller)`, "text/plain")];
    },
    [[{ file: file("a.svg", SVG_A, "image/svg+xml") }, [file("a.min.svg", SVG_A_MIN, "image/svg+xml"), file("report.txt", "729 → 342 bytes (53.1% smaller)", "text/plain")]]]),

  T("svgo", "SVG Minify (text)", "image", "Minify pasted SVG markup with the same cleanups as the optimizer, choosing numeric precision.",
    [long("svg", ""), PREC, bool("removeUnusedIds", true), bool("keepTitle", true)],
    (i) => optimize(svgIn(i).s, { precision: N(i.precision, 3), removeIds: i.removeUnusedIds !== false, keepTitle: i.keepTitle !== false }),
    [[{ svg: SVG_A }, SVG_A_MIN],
      [{ svg: '<svg xmlns="http://www.w3.org/2000/svg"><title>Logo</title><!--! keep --><path id="x" d="M 0.123456 -0.5 l 1e2 3.33333"/><g><g/></g></svg>', precision: 2, removeUnusedIds: false }, '<svg xmlns="http://www.w3.org/2000/svg"><title>Logo</title><!--! keep --><path id="x" d="M.12-.5l100 3.33"/></svg>']]),

  T("svg-tools", "SVG Tools", "image", "Pretty-print, minify, make CSS data URIs (URL-encoded or base64), convert to JSX, or recolour to currentColor.",
    [fil("file", "image/svg+xml", { optional: true }), long("svg", "", { hint: "or paste SVG markup" }), ch("action", ["pretty", "minify", "data-uri", "base64", "jsx", "currentColor", "strip-size"])],
    (i) => {
      const { s } = svgIn(i), a = S(i.action, "pretty");
      if (a === "pretty") return serialize(parseXml(s).filter((n) => !("text" in n)), { indent: "  " });
      if (a === "minify") return optimize(s, { precision: 3, removeIds: true, keepTitle: true });
      if (a === "data-uri") return dataUri(optimize(s, { precision: 3, removeIds: true, keepTitle: true }));
      if (a === "base64") return `data:image/svg+xml;base64,${b64(utf8(s.trim()))}`;
      if (a === "jsx") return toJsx(s);
      const ns = parseXml(s), root = svgRoot(ns);
      if (a === "strip-size") { const w = attr(root, "width"), h = attr(root, "height"); if (!attr(root, "viewBox") && w && h) root.attrs.push(["viewBox", `0 0 ${parseFloat(w)} ${parseFloat(h)}`]); root.attrs = root.attrs.filter(([k]) => k !== "width" && k !== "height"); }
      else walk([root], (e) => { e.attrs = e.attrs.map(([k, v]) => [k, (k === "fill" || k === "stroke") && !/^(none|url\()/i.test(v) ? "currentColor" : v]); });
      return serialize(ns);
    },
    [[{ svg: '<svg xmlns="http://www.w3.org/2000/svg"><g><path d="M0 0"/><text>a &amp; b</text></g></svg>', action: ["pretty"] }, '<svg xmlns="http://www.w3.org/2000/svg">\n  <g>\n    <path d="M0 0"/>\n    <text>a &amp; b</text>\n  </g>\n</svg>'],
      [{ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="#FF0000"/></svg>', action: ["data-uri"] }, "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'%3E%3Ccircle cx='4' cy='4' r='4' fill='%23f00'/%3E%3C/svg%3E"],
      [{ svg: "<svg/>", action: ["base64"] }, "data:image/svg+xml;base64,PHN2Zy8+"],
      [{ svg: '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" class="i"><path stroke-width="2" fill-rule="evenodd" style="stroke-linecap: round; fill: red"/><use xlink:href="#a"/></svg>', action: ["jsx"] }, '<svg xmlns="http://www.w3.org/2000/svg" className="i">\n  <path strokeWidth="2" fillRule="evenodd" style={{ strokeLinecap: "round", fill: "red" }}/>\n  <use xlinkHref="#a"/>\n</svg>'],
      [{ svg: '<svg width="24" height="16"><path fill="#123" stroke="none"/><rect fill="url(#g)" stroke="red"/></svg>', action: ["currentColor"] }, '<svg width="24" height="16"><path fill="currentColor" stroke="none"/><rect fill="url(#g)" stroke="currentColor"/></svg>'],
      [{ svg: '<svg width="24px" height="16"></svg>', action: ["strip-size"] }, '<svg viewBox="0 0 24 16"/>']]),

  T("design.graphviz", "Graph Diagram (DOT)", "design", "Lay out a Graphviz DOT graph (layered, top-down or left-right) and draw it as SVG.",
    [fil("file", "text/vnd.graphviz,.dot,.gv", { optional: true }), long("dot", "digraph G {\n  rankdir=TB\n  start [shape=box]\n  start -> parse -> check\n  check -> done [label=\"ok\"]\n  check -> parse [label=\"retry\"]\n}")],
    (i) => { const f = i.file as Bytes | undefined, src = f ? str(f.data) : S(i.dot); return file(`${(f?.name ?? "graph.dot").replace(/\.(dot|gv)$/i, "")}.svg`, layoutDot(src), "image/svg+xml"); },
    [[{ dot: "digraph { a -> b -> c; a -> c }" }, (o) => {
      const s = str((o as Bytes).data), y = (id: string) => +new RegExp(`id="${id}"><ellipse cx="[\\d.]+" cy="([\\d.]+)"`).exec(s)![1];
      return (s.match(/class="edge"/g) ?? []).length === 3 && y("a") < y("b") && y("b") < y("c") && (s.match(/marker-end/g) ?? []).length === 3 && parseXml(s).length === 1;
    }],
      [{ dot: 'graph "x" { rankdir=LR; node [shape=box]; "long name" -- b; b -- {c d} [label="2"] /* c */ }' }, (o) => {
        const s = str((o as Bytes).data), x = (id: string) => +new RegExp(`id="${id}"><rect x="([-\\d.]+)"`).exec(s)![1];
        return x("long name") < x("b") && x("b") < x("c") && x("c") === x("d") && !s.includes("marker-end") && (s.match(/>2<\/text>/g) ?? []).length === 2;
      }],
      [{ dot: "digraph { a -> b; b -> a; a -> a }" }, (o) => (str((o as Bytes).data).match(/class="edge"/g) ?? []).length === 2]]),
];
