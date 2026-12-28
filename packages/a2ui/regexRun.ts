// Whether a pattern is found in a text, in steps that grow with the text and never double with it. The browser's own matcher tries one way after another, and "(a|a)*" holds
// millions of ways on thirty letters: the screen is frozen meanwhile. This one walks all ways at once, as the set of places reached so far. A yes or no is all it can give.
import { ExpressionError } from "./expressions";
type At = Set<number>;
type Step = (from: At) => At;
const PART = /^(?:\[(?:\\.|[^\]\\])*\]|\\u[dD][89abAB][\da-fA-F]{2}\\u[dD][c-fC-F][\da-fA-F]{2}|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\}|\\x[\da-fA-F]{2}|\\.|[^])/u, MANY = /^(?:([*+?])|\{(\d+)(,?)(\d*)\})\??/, MOST = 3e6;

/** Whether the form alone keeps the browser's matcher quick: letters one after another, each once or a set number of times, and only the last as often as it likes. Nothing comes after that one, so no way is tried twice. */
const plain = (pattern: string, text: string) => {
  for (let at = pattern[0] === "^" ? 1 : 0, work = 1; ; ) {
    if (at === pattern.length) return true;
    const p = PART.exec(pattern.slice(at))![0], [all, sign, least, open] = MANY.exec(pattern.slice(at += p.length)) ?? [""];
    at += all.length;
    work += Number(least ?? 1);
    if (/^(?:[()|^$]|\\[b1-9k])$/i.test(p) || work * text.length > 1e8 || ((sign || open) && at < pattern.length)) return false;
  }
};

/** `re`: one with the "u" flag alone, and no look behind, back reference or named group. */
export function found(re: RegExp, text: string): boolean {
  const pattern = re.source;
  if (plain(pattern, text)) return re.test(text);
  const t = [...text], word = (i: number) => /^\w$/.test(t[i] ?? ""), all = (keep: (i: number) => boolean): Step => (from) => new Set([...from].filter(keep));
  let at = 0, steps = 0;
  const cost = (n: number) => { if ((steps += n) > MOST) throw new ExpressionError("regex takes too long on this text"); };
  const letter = (part: string): Step => {
    const one = new RegExp(`^(?:${part})$`, "u"), known = new Map<string, boolean>(), fits = (x: string) => known.get(x) ?? (known.set(x, one.test(x)), known.get(x)!);
    return (from) => { cost(from.size + 1); const to: At = new Set(); for (const i of from) if (i < t.length && fits(t[i])) to.add(i + 1); return to; };
  };
  const times = (step: Step, least: number, most: number): Step => (from) => {
    let now = from;
    for (let n = 0; n < least && now.size; n++) { const next = step(now); if (n > t.length && next.size === now.size) break; now = next; } // longer than the text: only empty turns are left
    const out = new Set(now);
    for (let n = least; n < most && now.size; n++) { now = new Set([...step(now)].filter((i) => !out.has(i))); now.forEach((i) => out.add(i)); }
    return out;
  };
  const group = (): Step => {
    const kind = /^\((?:\?[:=!])?/.exec(pattern.slice(at))![0];
    at += kind.length;
    const inside = ways();
    at++;
    return kind === "(?=" || kind === "(?!" ? all((i) => inside(new Set([i])).size > 0 === (kind === "(?=")) : inside;
  };
  const part = (): Step => {
    const p = PART.exec(pattern.slice(at))![0];
    at += p.length;
    return p === "^" ? all((i) => i === 0) : p === "$" ? all((i) => i === t.length) : /^\\b$/i.test(p) ? all((i) => (word(i - 1) !== word(i)) === (p === "\\b")) : letter(p);
  };
  const many = (step: Step): Step => {
    const [all, sign, least, comma, most] = MANY.exec(pattern.slice(at)) ?? [];
    if (!all) return step;
    at += all.length;
    return sign ? times(step, sign === "+" ? 1 : 0, sign === "?" ? 1 : Infinity) : times(step, Number(least), comma ? Number(most || Infinity) : Number(least));
  };
  const ways = (): Step => {
    const rows: Step[][] = [[]];
    while (at < pattern.length && pattern[at] !== ")") {
      if (pattern[at] === "|") { at++; rows.push([]); } else rows[rows.length - 1].push(many(pattern[at] === "(" ? group() : part()));
    }
    return (from) => { const to: At = new Set(); for (const row of rows) { let now = from; for (const s of row) { if (!now.size) break; now = s(now); } now.forEach((i) => to.add(i)); } cost(to.size + 1); return to; };
  };
  return ways()(new Set(Array.from({ length: t.length + 1 }, (_, i) => i))).size > 0;
}
