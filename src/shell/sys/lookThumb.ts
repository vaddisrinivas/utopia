// The Look picker's thumbnails: a small picture of each look drawn from its own tokens (page, card, icon tile, figure, button), so what is shown is what is applied (ADR 0061).
import { lookPalette, lookSets, type LookId, type Mode } from "../../renderer/theme";

/** A CSS colour as an SVG paint (`#rrggbb`) and its opacity. */
const paint = (css: string): { c: string; o: number } => {
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(css);
  return m ? { c: `#${[m[1], m[2], m[3]].map((v) => (+v).toString(16).padStart(2, "0")).join("")}`, o: m[4] === undefined ? 1 : +m[4] } : { c: css, o: 1 };
};
const fill = (css: string) => { const p = paint(css); return `fill="${p.c}" fill-opacity="${p.o}"`; };
const W = 132, H = 92;

/** A look's picture for a mode, as SVG: its page (base and radial layers), a card with its corner, shadow edge and fill, an icon tile in its shape, two figure bars (heavy or light), and a pill in its accent. */
export const lookThumb = (id: LookId, mode: Mode): string => {
  const L = lookSets[id], p = lookPalette(id, mode), amb = L.ambient?.[mode], layers = amb ? Object.values(amb.layers) : [];
  const k = 0.34, card = Math.min(L.round.widget * k, 14), tile = 18 * L.icon.radius, num = L.type.weight.num;
  const defs = layers.map((g, i) => `<radialGradient id="a${i}" cx="${(g.x / 100) * W}" cy="${(g.y / 100) * H}" r="${(Math.max(g.rx * W, g.ry * H) / 100) * 1.1}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${paint(g.color).c}"/><stop offset="${g.stop / 100}" stop-color="${paint(g.color).c}" stop-opacity="0"/></radialGradient>`).join("");
  const blobs = layers.map((_, i) => `<rect width="${W}" height="${H}" rx="14" fill="url(#a${i})"/>`).join("");
  const edge = paint(p.edge), body = paint(p.surface), ink = paint(p.text), soft = paint(p.muted), acc = paint(p.accent), accInk = paint(p.accentText);
  const tileFill = L.icon.gradient ? `<linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${paint(p.accent).c}" stop-opacity="0.7"/><stop offset="1" stop-color="${acc.c}"/></linearGradient>` : "";
  const hard = L.icon.hard ? `<rect x="${12 + L.icon.hard}" y="${52 + L.icon.hard}" width="18" height="18" rx="${tile}" ${fill(p.hard)}/>` : "";
  const back = L.icon.layer ? `<rect x="10" y="53" width="18" height="18" rx="${tile}" ${fill(p.accent)} fill-opacity="${L.icon.layer}" transform="rotate(-12 19 62)"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${defs}${tileFill}</defs>`
    + `<rect width="${W}" height="${H}" rx="14" fill="${paint(amb?.base ?? p.bg).c}"/>${blobs}`
    + `<rect x="7" y="8" width="${W - 14}" height="${H - 16}" rx="${card}" ${fill(p.surface)} stroke="${edge.c}" stroke-opacity="${Math.max(edge.o, 0.35)}"/>`
    + `${hard}${back}<rect x="12" y="52" width="18" height="18" rx="${tile}" ${L.icon.gradient ? 'fill="url(#t)"' : fill(p.accent)}/>`
    + `<rect x="14" y="20" width="${40 + (num >= 700 ? 16 : 0)}" height="${num >= 700 ? 9 : 5}" rx="3" fill="${ink.c}"/>`
    + `<rect x="14" y="36" width="52" height="4" rx="2" fill="${soft.c}" fill-opacity="0.8"/>`
    + `<rect x="${W - 54}" y="${H - 34}" width="40" height="18" rx="${L.round.sm >= 14 ? 9 : 6}" fill="${acc.c}"/><rect x="${W - 46}" y="${H - 27}" width="24" height="4" rx="2" fill="${accInk.c}"/>`
    + `<rect x="${W - 60}" y="20" width="${46}" height="${body.o ? 4 : 4}" rx="2" fill="${soft.c}" fill-opacity="0.5"/></svg>`;
};
