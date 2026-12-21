// The static half of the eval, on its own so the shipped self-check loop (selfcheck.ts) does not pull the eval harness and its prompt tiers into the app bundle.
import { check, lint, surfaces, type UtopiaPackage } from "@utopia/runtime/package";
import type { JsonObject } from "@utopia/a2ui/types";
import { AppRuntime, type RuntimeHost } from "@utopia/runtime/runtime";

export type Obj = Record<string, any>;
export const metaOf = (p: UtopiaPackage) => p.utopia as unknown as Obj;
const SAMPLE = (name: string) => (/id$|^id$/.test(name) ? "x1" : /date|due|day|when/.test(name) ? "2027-01-15" : /count|qty|amount|cost|price|num|km|score|value|points|total/.test(name) ? 3 : /done|checked|taken|paid|bool|ok/.test(name) ? true : "Test");
const hasOp = (ops: unknown, key: string): boolean => JSON.stringify(ops).includes(`"${key}":`);
const eventNames = (ops: unknown) => [...new Set([...JSON.stringify(ops).matchAll(/\/\$event\/([A-Za-z0-9_]+)/g)].map((m) => m[1]))];

export type Played = "pass" | "fail" | "n/a";
export type Static = { valid: boolean; problems: string[]; warnings: number; runs: Played; add: Played; edit: Played; run: Played; notes: string[] };

/** Opens the app headless (every screen, no errors) and plays three scripts: add a row, edit one, run another action. `host` is the device stand-in. */
async function play(pkg: UtopiaPackage, host: RuntimeHost = {}): Promise<Pick<Static, "runs" | "add" | "edit" | "run" | "notes">> {
  const notes: string[] = [];
  let rt: AppRuntime;
  const open = () => (rt = new AppRuntime(pkg, undefined, { toast: () => undefined, ask: async () => "ok", ...host }));
  const show = (r: AppRuntime) => { for (const id of surfaces(pkg)) { r.stack = [id]; r.processor.process({ version: "1.0", updateDataModel: { surfaceId: id, path: "/", value: r.data } }); } };
  let runs: Played = "pass";
  try { open(); show(rt!); if (rt!.errors.length || rt!.failures.length) { runs = "fail"; notes.push(`open: ${[...rt!.errors.map(String), ...rt!.failures].slice(0, 2).join("; ")}`); } } catch (e) { runs = "fail"; notes.push(`open: ${(e as Error).message}`); }
  if (runs === "fail") return { runs, add: "n/a", edit: "n/a", run: "n/a", notes };
  const actions = pkg.utopia.actions ?? {};
  const names = Object.keys(actions).filter((n) => !/^(go|back)$/.test(n));
  /** Plays one action on a fresh runtime with drafts filled and event fields made up; true when it ran clean and changed data. */
  const tryAction = async (name: string, arg?: Obj): Promise<boolean> => {
    const r = open();
    const fill = (o: unknown): unknown => (typeof o === "string" ? (o === "" ? "Test" : o) : Array.isArray(o) ? o : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fill(v)])) : o);
    for (const [k, v] of Object.entries(r.data)) if (v && typeof v === "object" && !Array.isArray(v)) r.data[k] = fill(v) as JsonObject;
    for (const k of ["draft", "new", "form"]) if (typeof r.data[k] === "string") r.data[k] = "Test";
    // `draft_<field>` strings get a value of the field's type: an add that validates (numeric, date) otherwise looks like "changed no data"
    const types = Object.assign({}, ...Object.values(metaOf(pkg).lists ?? {})) as Obj;
    for (const [k, v] of Object.entries(r.data)) { const f = /^(?:draft|new|form)[_-]?(.+)$/i.exec(k)?.[1]; if (f && typeof v === "string") { const t = types[f]; r.data[k] = t === "number" || t === "money" ? "3" : t === "date" ? "2027-01-15" : t === "time" ? "09:00" : t ? "Test" : String(SAMPLE(f)); } }
    const event: Obj = { ...arg };
    const target = /"(?:patch|remove|toggle|inc|move)":"\/(\w+)"/.exec(JSON.stringify(actions[name]))?.[1]; // the list the action edits: its row id is the one to hand it
    for (const n of eventNames(actions[name])) if (!(n in event)) event[n] = n === "id" ? ((Array.isArray(r.data[target ?? ""]) ? r.data[target!] : Object.values(r.data).flatMap((v) => (Array.isArray(v) ? v : []))) as Obj[]).find((x) => x?.id)?.id ?? "x1" : SAMPLE(n);
    const before = JSON.stringify(r.data), failed = r.failures.length;
    try { await r.onAction({ action: { name, context: event } } as never); } catch (e) { notes.push(`${name}: ${(e as Error).message}`); return false; }
    if (r.failures.length > failed) { notes.push(`${name}: ${r.failures.at(-1)}`); return false; }
    const changed = JSON.stringify(r.data) !== before;
    if (!changed) { const list = target && Array.isArray(r.data[target]) ? target : Object.entries(r.data).find(([, v]) => Array.isArray(v))?.[0]; notes.push(`${name} ran but changed no data${list ? ` (the list is at /${list}: an add, patch or set should write there)` : ""}`); }
    return changed;
  };
  const first = async (pick: (n: string) => boolean): Promise<Played> => {
    const cands = names.filter(pick);
    if (!cands.length) return "n/a";
    for (const n of cands.slice(0, 4)) if (await tryAction(n)) return "pass";
    return "fail";
  };
  const add = await first((n) => hasOp(actions[n], "add") && !/session|move|start|branch/i.test(n));
  const edit = await first((n) => hasOp(actions[n], "patch") && !/advance|next|state|move/i.test(n));
  const run = await first((n) => !hasOp(actions[n], "add") && !hasOp(actions[n], "remove") && !/^(edit|cancel|save)/i.test(n) && !hasOp(actions[n], "native"));
  return { runs, add, edit, run, notes };
}

export async function staticScore(pkg: unknown, host?: RuntimeHost): Promise<Static> {
  let problems: string[] = [];
  try { problems = check(pkg, false, true); } catch (e) { problems = [(e as Error).message]; }
  if (problems.length) return { valid: false, problems: problems.slice(0, 5), warnings: 0, runs: "n/a", add: "n/a", edit: "n/a", run: "n/a", notes: [] };
  const p = pkg as UtopiaPackage;
  return { valid: true, problems: [], warnings: lint(p).length, ...(await play(p, host)) };
}
