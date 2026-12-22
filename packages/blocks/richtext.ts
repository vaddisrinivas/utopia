// Rich text as Markdown, for any app (notes, journal, book notes): the pure half of the RichText and Sketch blocks (packages/kit/components/richtext.tsx).
// No React here, so the functions apps call (linksTo) and the tests use it directly.

/** A text selection: start and end offsets, start ≤ end. */
export type Sel = { start: number; end: number };
const FORMATS = ["bold", "italic", "strike", "code", "h1", "h2", "h3", "bullet", "number", "check", "quote", "link", "wiki"] as const;
export type Format = (typeof FORMATS)[number];

const INLINE: Partial<Record<Format, string>> = { bold: "**", italic: "*", strike: "~~", code: "`" };
const PREFIX: Partial<Record<Format, string>> = { h1: "# ", h2: "## ", h3: "### ", bullet: "- ", number: "1. ", check: "- [ ] ", quote: "> " };
/** A line's block marker: heading, task, bullet, number or quote (the indent is kept apart). */
const BLOCK = /^(\s*)(#{1,6} |[-*+] \[[ xX]\] |[-*+] |\d+[.)] |> )?/;
const kindOf = (marker: string): Format | "" =>
  !marker ? "" : marker.startsWith("#") ? (`h${Math.min(3, marker.length - 1)}` as Format) : /\[[ xX]\]/.test(marker) ? "check" : /^[-*+]/.test(marker) ? "bullet" : marker.startsWith(">") ? "quote" : "number";

/** Applies one toolbar button to the text: wraps or unwraps the selection (bold, italic, strike, code, link, [[wiki]]) or sets or clears every selected line's marker (headings, lists, checklist, quote). Returns the new text and selection. */
export function format(text: string, sel: Sel, kind: Format): { text: string; sel: Sel } {
  const s = Math.max(0, Math.min(sel.start, sel.end, text.length)), e = Math.min(text.length, Math.max(sel.start, sel.end));
  const picked = text.slice(s, e), mark = INLINE[kind];
  if (mark) {
    const before = text.slice(0, s), after = text.slice(e);
    if (before.endsWith(mark) && after.startsWith(mark) && !(mark === "*" && before.endsWith("**") && !before.endsWith("***")))
      return { text: before.slice(0, -mark.length) + picked + after.slice(mark.length), sel: { start: s - mark.length, end: e - mark.length } };
    return { text: before + mark + picked + mark + after, sel: { start: s + mark.length, end: e + mark.length } };
  }
  if (kind === "link") {
    const label = picked || "link", url = "https://";
    const out = `${text.slice(0, s)}[${label}](${url})${text.slice(e)}`, at = s + label.length + 3;
    return { text: out, sel: { start: at, end: at + url.length } };
  }
  if (kind === "wiki") {
    const name = picked.replace(/[[\]]/g, "");
    return { text: `${text.slice(0, s)}[[${name}]]${text.slice(e)}`, sel: { start: s + 2, end: s + 2 + name.length } };
  }
  const prefix = PREFIX[kind] ?? "";
  const from = text.lastIndexOf("\n", s - 1) + 1, toNl = text.indexOf("\n", e), to = toNl < 0 ? text.length : toNl;
  const lines = text.slice(from, to).split("\n"), parsed = lines.map((l) => { const m = BLOCK.exec(l)!; return { indent: m[1], marker: m[2] ?? "", rest: l.slice(m[0].length) }; });
  const off = parsed.every((p) => kindOf(p.marker) === kind); // every line has it already: the button clears it
  const next = parsed.map((p, i) => p.indent + (off ? "" : kind === "number" ? `${i + 1}. ` : prefix) + p.rest).join("\n");
  const at = from + next.length;
  return { text: text.slice(0, from) + next + text.slice(to), sel: sel.start === sel.end ? { start: at, end: at } : { start: from, end: at } };
}

/** What Return should add after `line`: the same list marker (the next number, an unticked box), "" to end an empty item, or null for a plain new line. */
function continueList(line: string): string | null {
  const m = /^(\s*)([-*+] \[[ xX]\] |[-*+] |(\d+)([.)]) |> )(.*)$/.exec(line);
  if (!m) return null;
  if (!m[5].trim()) return "";
  const marker = m[3] ? `${Number(m[3]) + 1}${m[4]} ` : /\[[ xX]\]/.test(m[2]) ? m[2].replace(/\[[xX]\]/, "[ ]") : m[2];
  return m[1] + marker;
}

/** When the user typed a newline (one character more, a "\n" at the caret), carries the list on: the next marker, or ends the list on an empty item. Else null. */
export function onNewline(prev: string, next: string, caret: number): { text: string; sel: Sel } | null {
  if (next.length !== prev.length + 1 || next[caret - 1] !== "\n") return null;
  const lineStart = next.lastIndexOf("\n", caret - 2) + 1, line = next.slice(lineStart, caret - 1), add = continueList(line);
  if (add === null) return null;
  if (add === "") return { text: next.slice(0, lineStart) + next.slice(caret), sel: { start: lineStart, end: lineStart } }; // an empty item ends the list
  const text = next.slice(0, caret) + add + next.slice(caret);
  return { text, sel: { start: caret + add.length, end: caret + add.length } };
}

const TASK = /^(\s*)[-*+] \[([ xX])\] ?(.*)$/;
/** The text cut into runs: Markdown between checklist lines, and each checklist line on its own (its line number, ticked or not, its text). */
export type Segment = { kind: "md"; text: string } | { kind: "task"; line: number; done: boolean; text: string; depth: number };
export function segments(text: string): Segment[] {
  const out: Segment[] = [], buf: string[] = [];
  const flush = () => { if (!buf.length) return; out.push({ kind: "md", text: buf.join("\n") }); buf.length = 0; };
  let fence = false;
  text.split("\n").forEach((l, line) => {
    if (/^\s*```/.test(l)) fence = !fence;
    const m = fence ? null : TASK.exec(l);
    if (m) { flush(); out.push({ kind: "task", line, done: m[2] !== " ", text: m[3], depth: Math.floor(m[1].replace(/\t/g, "  ").length / 2) }); }
    else buf.push(l);
  });
  flush();
  return out;
}

/** Ticks or unticks the checklist item on line `line`; any other line is left as it is. */
export function toggleTask(text: string, line: number): string {
  const lines = text.split("\n"), l = lines[line];
  if (l === undefined || !TASK.test(l)) return text;
  lines[line] = l.replace(/\[([ xX])\]/, (_, x: string) => (x === " " ? "[x]" : "[ ]"));
  return lines.join("\n");
}

const WIKI = /\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/g;
/** The notes a text links to with [[Title]] or [[Title|shown text]]: each title once, in order. */
export const wikiLinks = (text: unknown): string[] => [...new Set([...String(text ?? "").matchAll(WIKI)].map((m) => m[1].trim()).filter(Boolean))];
/** The scheme a [[link]] becomes in rendered Markdown, so a tap can tell it from a web link. */
export const NOTE_SCHEME = "note:";
/** Markdown with every [[Title]] turned into a link the renderer opens in the app (note:Title), shown as its title (or its |text). */
export const withLinks = (text: string) => text.replace(WIKI, (_, t: string, shown?: string) => `[${(shown ?? t).trim()}](${NOTE_SCHEME}${encodeURIComponent(t.trim())})`);
/** The rows of `list` whose `field` (default body) links to `title` with [[…]]: a note's backlinks. Case-blind; `except` leaves one id out (the note itself). */
export function linksTo(list: unknown, title: unknown, field = "body", except?: unknown): Record<string, unknown>[] {
  const want = String(title ?? "").trim().toLowerCase();
  if (!want || !Array.isArray(list)) return [];
  return (list as Record<string, unknown>[]).filter((r) => r && typeof r === "object" && (except === undefined || except === "" || r.id !== except) && wikiLinks(r[field]).some((t) => t.toLowerCase() === want));
}

/** A sketch is text: one stroke per line, "<colour> <x,y x,y …>" in a 1000 × 600 box, so it syncs, diffs and stays small like the rest of the data. The colour is a name (ink, red, blue, green, mark) or a #hex. */
export type Stroke = { color: string; points: [number, number][] };
export const SKETCH_W = 1000, SKETCH_H = 600;
export const parseSketch = (v: unknown): Stroke[] =>
  String(v ?? "").split("\n").flatMap((l) => {
    const [color, ...pts] = l.trim().split(/\s+/);
    const points = pts.map((p) => p.split(",").map(Number) as [number, number]).filter((p) => p.length === 2 && p.every(Number.isFinite));
    return /^(#[0-9a-f]{3,8}|[a-z]{2,12})$/i.test(color ?? "") && points.length ? [{ color, points }] : [];
  });
export const sketchText = (strokes: Stroke[]) => strokes.map((s) => `${s.color} ${s.points.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join(" ")}`).join("\n");
/** An SVG path for one stroke (a dot when it has one point). */
export const strokePath = ({ points: p }: Stroke) => (p.length === 1 ? `M${p[0][0]},${p[0][1]}l0.1,0` : `M${p.map(([x, y]) => `${x},${y}`).join("L")}`);
