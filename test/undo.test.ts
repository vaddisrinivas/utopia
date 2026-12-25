// @no-shell
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { undo } from "../packages/runner/undo";

type Row = { id: string; t?: string; done?: boolean };
type Data = { a: Row[]; b: Row[] };

describe("taking a run's changes back", () => {
  it("keeps the whole row the run added once the person edited it", () => {
    const row = (t: string) => ({ id: "n", t, done: false });
    expect(undo({ l: [row("mine")] }, { l: [] }, { l: [row("auto")] })).toEqual({ l: [row("mine")] });
    expect(undo({ o: { x: 2, y: 1 } }, {}, { o: { x: 1, y: 1 } })).toEqual({ o: { x: 2, y: 1 } });
  });
  it("leaves a moved and then edited row where it is, once", () => {
    const x = { id: "x", t: "old", done: false }, mine = { ...x, t: "mine" };
    expect(undo({ a: [], b: [mine] }, { a: [x], b: [] }, { a: [], b: [x] })).toEqual({ a: [], b: [mine] });
    expect(undo({ a: [], b: [x] }, { a: [x], b: [] }, { a: [], b: [x] })).toEqual({ a: [x], b: [] });
  });
  it("on random runs and edits: ids whole and single, edits kept, and without edits the result is what was there before", () => {
    const op = fc.record({ kind: fc.constantFrom("add", "remove", "move", "t", "done"), at: fc.nat(20), v: fc.nat(3) });
    const apply = (d: Data, ops: { kind: string; at: number; v: number }[], who: string) => {
      const next = structuredClone(d), edits: [string, "t" | "done", unknown][] = [];
      ops.forEach((o, n) => {
        const all = (["a", "b"] as const).flatMap((k) => next[k].map((r) => ({ k, r }))), hit = all[o.at % Math.max(1, all.length)];
        if (o.kind === "add") next[o.v % 2 ? "a" : "b"].splice(o.at % 3, 0, { id: `${who}${n}`, t: "new", done: false });
        else if (!hit) return;
        else if (o.kind === "remove" || o.kind === "move") {
          next[hit.k] = next[hit.k].filter((r) => r !== hit.r);
          if (o.kind === "move") next[hit.k === "a" ? "b" : "a"].push(hit.r);
        } else if (o.kind === "t") { hit.r.t = `${who}${n}`; edits.push([hit.r.id, "t", hit.r.t]); } else { hit.r.done = !hit.r.done; edits.push([hit.r.id, "done", hit.r.done]); }
      });
      return { next, edits };
    };
    fc.assert(fc.property(fc.nat(4), fc.array(op, { maxLength: 6 }), fc.array(op, { maxLength: 5 }), (size, run, person) => {
      const before: Data = { a: Array.from({ length: size }, (_, i) => ({ id: `s${i}`, t: "seed", done: false })), b: [] };
      const after = apply(before, run, "r").next;
      expect(undo(after, before, after)).toEqual(before);
      const { next: now, edits } = apply(after, person, "p");
      const out = undo(now, before, after) as Data, rows = [...out.a, ...out.b];
      expect(rows.every((r) => typeof r.id === "string")).toBe(true);
      expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
      const last = new Map(edits.map(([id, f, v]) => [`${id}.${f}`, [id, f, v] as const]));
      const changed = new Map([...after.a, ...after.b].map((r) => [r.id, r]));
      for (const r of [...now.a, ...now.b]) for (const f of ["t", "done"] as const) {
        const e = last.get(`${r.id}.${f}`);
        if (e && changed.get(r.id)?.[f] !== e[2]) expect(rows.find((x) => x.id === r.id)?.[f]).toBe(e[2]);
      }
    }), { numRuns: 500 });
  });
});
