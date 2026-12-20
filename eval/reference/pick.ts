// Reference eval set: apps/*.utopia.json picked by a seeded, family-stratified draw; each gets one similar-but-different example app. Deterministic, RN-free.
import { readdirSync, readFileSync } from "node:fs";
import { facts } from "./score";
type Obj = Record<string, any>;
export type RefApp = { id: string; name: string; description: string; family: string; category: string; bytes: number; json: Obj };
export type RefItem = { id: string; example: string; prompt: string };
export const MAX_TARGET = 16000, MAX_EXAMPLE = 12000;

export function loadApps(dir = "apps"): RefApp[] {
  return readdirSync(dir).filter((f) => f.endsWith(".utopia.json")).sort().flatMap((f) => {
    const raw = readFileSync(`${dir}/${f}`, "utf8"), json = JSON.parse(raw) as Obj, u = json.utopia ?? {};
    return [{ id: f.replace(".utopia.json", ""), name: String(json.name ?? ""), description: String(json.description ?? ""), family: String(u["x-utopia-generated"]?.family ?? "none"), category: String(u.category ?? ""), bytes: raw.length, json }];
  });
}

const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const shuffle = <T>(xs: T[], r: () => number) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** n targets, round-robin over families (shuffled by seed) so no family dominates. Only apps with a description and a size the budget allows. */
export function pickSet(apps: RefApp[], n: number, seed: number): RefApp[] {
  const r = rng(seed), fams = new Map<string, RefApp[]>();
  for (const a of apps.filter((x) => x.description && x.bytes <= MAX_TARGET)) { const k = a.family === "none" ? a.category : a.family; fams.set(k, [...(fams.get(k) ?? []), a]); }
  const queues = shuffle([...fams.keys()].sort(), r).map((f) => shuffle(fams.get(f)!, r)), out: RefApp[] = [];
  while (out.length < n && queues.some((q) => q.length)) for (const q of queues) if (q.length && out.length < n) out.push(q.shift()!);
  return out;
}

/** The most similar other app (never the target): same family 2, same category 1, plus component-kind overlap; ties by id. */
export function nearest(target: RefApp, apps: RefApp[]): RefApp {
  const tk = facts(target.json).kinds;
  const sim = (a: RefApp) => { const k = facts(a.json).kinds; return (a.family === target.family ? 2 : 0) + (a.category === target.category ? 1 : 0) + [...tk].filter((x) => k.has(x)).length / Math.max(1, new Set([...tk, ...k]).size); };
  return apps.filter((a) => a.id !== target.id && a.name !== target.name && a.bytes <= MAX_EXAMPLE).map((a) => [a, sim(a)] as const).sort((x, y) => y[1] - x[1] || (x[0].id < y[0].id ? -1 : 1))[0][0];
}

export const promptFor = (a: RefApp) => `Make this app: ${a.description}`;
export const withExample = (prompt: string, ex: RefApp) => `${prompt}\n\nHere is a similar app that already works, as a reference for structure and conventions only (a different app: do not copy its content):\n${JSON.stringify(ex.json)}`;

export function buildSet(n = 60, seed = 28, dir = "apps"): RefItem[] {
  const apps = loadApps(dir);
  return pickSet(apps, n, seed).map((a) => ({ id: a.id, example: nearest(a, apps).id, prompt: promptFor(a) }));
}

/** Retrieval for arm B: up to 3 fragments of the similar app, picked by kind (its data and actions, its first screen, its first form screen), each capped, instead of the whole file. */
export function fragments(ex: RefApp, cap = 2500): string[] {
  const u = ex.json.utopia ?? {}, surfaces = ((ex.json.messages ?? []) as Obj[]).map((m) => m.createSurface as Obj | undefined).filter(Boolean) as Obj[];
  const comps = (s: Obj) => JSON.stringify(s.components);
  const form = surfaces.slice(1).find((s) => /"(TextField|DateTimeInput|ChoicePicker|Slider)"/.test(comps(s)));
  const part = (label: string, v: unknown) => (v === undefined ? null : `${label}: ${JSON.stringify(v).slice(0, cap)}`);
  return [
    part("data and actions (utopia.lists, permissions, actions)", { lists: u.lists, permissions: u.permissions, actions: u.actions }),
    surfaces[0] ? part("first screen", { surfaceId: surfaces[0].surfaceId, dataModel: surfaces[0].dataModel, components: surfaces[0].components }) : null,
    form ? part("a form screen", { surfaceId: form.surfaceId, components: form.components }) : null,
  ].filter((x): x is string => !!x);
}
export const withFragments = (prompt: string, ex: RefApp) => `${prompt}\n\nFragments of a similar app that already works, for structure and conventions only (a different app: do not copy its content):\n${fragments(ex).join("\n\n")}`;
