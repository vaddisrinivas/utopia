// Where to draw a diagram's boxes and lines (native graphLayout): nodes and edges in, positions out, with dagre (layers; MIT, plain JavaScript, the same answer on every device).
import type { Call } from "./registry";
import { UserError } from "@utopia/util/say";
import { appMistake } from "./appMistake";

type Node = { id: string; label?: string; w?: number; h?: number };
type Edge = { from: string; to: string };
type At = { x: number; y: number };
const MOST = 1000;
/** `dir` TB (top to bottom), BT, LR or RL; `gap` between boxes. A box's x and y are its top left corner. */
export async function layout(nodes: (string | Node)[], edges: Edge[], o: { dir?: unknown; gap?: unknown } = {}) {
  const { graphlib, layout: lay } = await import("@dagrejs/dagre"), g = new graphlib.Graph({ multigraph: true }), dir = String(o.dir ?? "TB").toUpperCase(), gap = Math.max(0, Number(o.gap ?? 40) || 0);
  if (nodes.length > MOST || edges.length > MOST * 2) throw new UserError("That diagram is too big: {nodes} boxes and {lines} lines is the most", { nodes: MOST, lines: MOST * 2 });
  g.setGraph({ rankdir: ["TB", "BT", "LR", "RL"].includes(dir) ? dir : "TB", nodesep: gap, ranksep: gap * 1.5 } as never);
  for (const n of nodes.map((x): Node => (typeof x === "string" ? { id: x } : x))) {
    const id = String(n?.id ?? "");
    if (!id) throw appMistake("Every node needs an id");
    if (g.hasNode(id)) throw appMistake(`Two nodes have the id "${id}"`);
    g.setNode(id, { width: Number(n.w) || Math.max(60, String(n.label ?? id).length * 8 + 24), height: Number(n.h) || 36 });
  }
  edges.forEach((e, i) => {
    if (!g.hasNode(String(e?.from)) || !g.hasNode(String(e?.to))) throw appMistake(`The edge from "${e?.from}" to "${e?.to}" needs both to be nodes`);
    g.setEdge(String(e.from), String(e.to), {}, String(i));
  });
  lay(g);
  const r = Math.round, size = g.graph() as { width?: number; height?: number };
  return {
    nodes: g.nodes().map((id) => { const n = g.node(id) as At & { width: number; height: number }; return { id, x: r(n.x - n.width / 2), y: r(n.y - n.height / 2), w: n.width, h: n.height }; }),
    edges: g.edges().map((k) => ({ from: k.v, to: k.w, points: (g.edge(k) as unknown as { points: At[] }).points.map((p) => ({ x: r(p.x), y: r(p.y) })) })),
    width: nodes.length ? r(size.width ?? 0) : 0, height: nodes.length ? r(size.height ?? 0) : 0,
  };
}
export const ops = {
  graphLayout: ({ a }: Call) => {
    if (!Array.isArray(a.nodes)) throw appMistake("graphLayout needs nodes: a list of ids or {id, label?, w?, h?}");
    return layout(a.nodes as (string | Node)[], Array.isArray(a.edges) ? (a.edges as Edge[]) : [], a);
  },
};
