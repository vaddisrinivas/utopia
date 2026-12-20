import vocab from "../../packages/spec/vocabulary.json";
import type { Spec } from "../../packages/ai/specfirst";
import { families } from "../../packages/ai/family";
export const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const randomSpec = (r: () => number): Spec => {
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)], fams = families().filter((f) => !["game", "ar", "scene", "play"].includes(f));
  const n = 1 + Math.floor(r() * 7), used = new Set<string>();
  const fields = Array.from({ length: n }, (_, i) => {
    const type = pick(vocab.fieldTypes) as Spec["fields"][number]["type"], base = pick(["title", "amount", "when", "notes", "done", "kind", "mins", "qty", "level", "price", "name"]);
    const key = used.has(base) ? `${base}${i}` : base; used.add(key);
    const ranged = type === "number" && r() < 0.4;
    return { key, label: key, type, options: type === "choice" ? Array.from({ length: 2 + Math.floor(r() * 3) }, (_, k) => `opt${k}`) : [], unit: type === "number" && r() < 0.5 ? pick(vocab.units) : "", min: ranged ? 0 : null, max: ranged ? 10 : null };
  });
  const cell = (f: Spec["fields"][number]) => (f.type === "number" ? String(Math.floor(r() * 9)) : f.type === "bool" ? "true" : f.type === "date" ? "2026-01-02" : f.type === "choice" ? f.options[0] : "sample");
  return { family: pick(fams), id: `app-${Math.floor(r() * 1e6)}`, name: "App", icon: "star", color: "#336699", category: "", desc: "d", item: "thing", items: "things", kind: pick(vocab.kinds) as Spec["kind"], fields, seed: Array.from({ length: 2 }, () => fields.map(cell)) };
};

