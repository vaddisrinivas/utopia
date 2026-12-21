// The proof matrix (MATRIX1): for each feature row x device column, is there a run that proved it? Journeys (test/journeys/*.json, data) say which rows and
// columns a flow covers; runners append one record per run to test-results/matrix/<column>.jsonl; a cell is covered only from such a record, never typed.
//   npx tsx scripts/features.mts --write-matrix-baseline   write test/journeys/matrix-baseline.json (the pending ratchet: only ever lower it)
//   npx tsx scripts/features.mts --matrix                  print the summary
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
export const DEVICES = ["phoneIos", "phoneAndroid", "tablet", "mac", "windows", "web", "watch", "androidTv", "car"] as const;
export type Device = (typeof DEVICES)[number];
export type Proof = "covered" | "n/a" | "pending";
export type Journey = { id: string; rows: string[]; columns: Device[]; steps: { do: string }[]; twoDevice?: boolean };
/** One runner line: "device-id" says which emulator, simulator or phone ran it; a column may carry a `:emu` / `:real` suffix. */
export type RunRecord = { journey: string; column: string; commit: string; date: string; pass: boolean; "device-id": string };
type RowLike = { feature: string; kind: string; id: string; usedBy: string[]; devices: Record<Device, string> };
export type RowProof = { proof: Record<Device, Proof>; proofBy: Partial<Record<Device, string[]>>; naWhy: Partial<Record<Device, string>> };

/** How long a passing run keeps a cell covered. */
export const MAX_AGE_DAYS = 30;
const jsonl = (p: string) => readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as RunRecord);
export const loadJourneys = (dir = join(root, "test/journeys")): Journey[] => (existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".json") && !n.endsWith(".schema.json") && !n.startsWith("matrix-")).sort().map((n) => JSON.parse(readFileSync(join(dir, n), "utf8")) as Journey).filter((j) => Array.isArray(j.columns)) : []);
export const loadRecords = (dir = join(root, "test-results/matrix")): RunRecord[] => (existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".jsonl")).sort().flatMap((n) => jsonl(join(dir, n))) : []);
const inHistory = (commit: string) => { try { execFileSync("git", ["merge-base", "--is-ancestor", commit, "HEAD"], { cwd: root, stdio: "ignore" }); return true; } catch { return false; } };

/** `kind:id`, `kind:<kind>` (all rows of a kind), `feature:<Name>`, `app:<showcase id>`, or a bare row id. */
export function refMatches(ref: string, n: RowLike): boolean {
  const i = ref.indexOf(":"), head = ref.slice(0, i), tail = ref.slice(i + 1);
  if (i < 0) return n.id === ref;
  if (head === "feature") return n.feature === tail;
  if (head === "app") return n.usedBy.includes(tail);
  if (head === "kind") return n.kind === tail;
  return n.kind === head && n.id === tail;
}

/** Journeys with a passing latest record, per column, on HEAD or an ancestor and no older than MAX_AGE_DAYS: { journey -> columns that are proven }. */
export function proven(records: RunRecord[], isAncestor: (commit: string) => boolean = inHistory, now = new Date()): Map<string, Set<Device>> {
  const latest = new Map<string, RunRecord>(), seen = new Map<string, boolean>();
  const anc = (c: string) => seen.get(c) ?? (seen.set(c, isAncestor(c)), seen.get(c)!);
  for (const r of records) {
    const column = r.column.split(":")[0] as Device, k = `${r.journey}\u0000${column}`;
    if (!(DEVICES as readonly string[]).includes(column) || !anc(r.commit)) continue;
    if (!latest.has(k) || latest.get(k)!.date < r.date) latest.set(k, r);
  }
  const out = new Map<string, Set<Device>>();
  for (const [k, r] of latest) {
    if (!r.pass || (now.getTime() - Date.parse(r.date)) / 864e5 > MAX_AGE_DAYS) continue;
    const [j, c] = k.split("\u0000");
    out.set(j, (out.get(j) ?? new Set()).add(c as Device));
  }
  return out;
}

/** Per row and device: covered (a passing run record of a journey that lists the row and the column), n/a (with the reason), else pending. */
export function proofOf(nodes: RowLike[], journeys: Journey[], records: RunRecord[], isAncestor?: (c: string) => boolean, now?: Date): RowProof[] {
  const ok = proven(records, isAncestor, now);
  return nodes.map((n) => {
    const proof = {} as Record<Device, Proof>, proofBy: RowProof["proofBy"] = {}, naWhy: RowProof["naWhy"] = {};
    for (const d of DEVICES) {
      const by = n.devices[d] === "n/a" || n.devices[d] === "missing" ? [] : journeys.filter((j) => j.columns.includes(d) && ok.get(j.id)?.has(d) && j.rows.some((r) => refMatches(r, n))).map((j) => j.id);
      if (by.length) { proof[d] = "covered"; proofBy[d] = by; }
      else if (n.devices[d] === "n/a") { proof[d] = "n/a"; naWhy[d] = `no ${d} surface for ${n.kind} ${n.id} (first-class)`; }
      else proof[d] = "pending";
    }
    return { proof, proofBy, naWhy };
  });
}

export type Summary = { rows: number; columns: number; covered: number; na: number; pending: number; perColumn: Record<Device, { covered: number; na: number; pending: number }>; undeclared: string[]; orphanRefs: string[]; uncoveredRows: number };
/** Totals over rows x columns. `undeclared`: a native or web cell no journey declares (row, column) for; `orphanRefs`: journey refs that match no row. */
export function summarize(nodes: RowLike[], proofs: RowProof[], journeys: Journey[]): Summary {
  const perColumn = Object.fromEntries(DEVICES.map((d) => [d, { covered: 0, na: 0, pending: 0 }])) as Summary["perColumn"], undeclared: string[] = [];
  nodes.forEach((n, i) => {
    for (const d of DEVICES) {
      const s = proofs[i].proof[d];
      perColumn[d][s === "n/a" ? "na" : s]++;
      if (s === "pending" && (n.devices[d] === "native" || n.devices[d] === "web") && !journeys.some((j) => j.columns.includes(d) && j.rows.some((r) => refMatches(r, n)))) undeclared.push(`${n.kind}:${n.id} on ${d}`);
    }
  });
  const sum = (k: "covered" | "na" | "pending") => DEVICES.reduce((a, d) => a + perColumn[d][k], 0);
  const orphanRefs = journeys.flatMap((j) => j.rows.filter((r) => !nodes.some((n) => refMatches(r, n))).map((r) => `${j.id}: ${r}`));
  const uncoveredRows = nodes.filter((n) => !journeys.some((j) => j.rows.some((r) => refMatches(r, n)))).length;
  return { rows: nodes.length, columns: DEVICES.length, covered: sum("covered"), na: sum("na"), pending: sum("pending"), perColumn, undeclared, orphanRefs, uncoveredRows };
}

export const BASELINE = "test/journeys/matrix-baseline.json";
export const baselineOf = (s: Summary) => ({ note: "The pending ratchet (scripts/matrix.mts): pending cells per column may only fall. Rewrite with `npx tsx scripts/features.mts --write-matrix-baseline` after a lower count.", pending: s.pending, perColumn: Object.fromEntries(DEVICES.map((d) => [d, s.perColumn[d].pending])) });
export const line = (s: Summary) => `matrix: ${s.rows} rows x ${s.columns} columns = ${s.rows * s.columns} cells: covered ${s.covered}, n/a ${s.na}, pending ${s.pending} (undeclared ${s.undeclared.length}; rows no journey covers ${s.uncoveredRows})`;
