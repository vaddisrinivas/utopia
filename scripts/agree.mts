#!/usr/bin/env -S npx tsx
// AGREE1 (a tool, not a test): run every committed app through the verdicts and print each disagreement with its reason; exit 1 on any unexplained one.
//   install  = check(): what install and utopia-check both refuse (one function, so they cannot disagree; the report proves it by running it once)
//   catalog  = the v2 schema: what the catalog gate refuses (utopia-check prints it as a warning)
// The renderer's verdict is test/agree.test.ts (every catalog component has a renderer): react-native does not load outside vitest.
// INTENDED are the only allowed disagreements. Each one is a rewrite of the app that removes exactly that thing; the disagreement is explained only if the rewritten app then agrees.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { check } from "@utopia/runtime/package";
import { validatorV2 } from "@utopia/spec/src/validate";

type Json = unknown;
const walk = (o: Json, f: (o: Record<string, Json>) => void): void => { if (Array.isArray(o)) o.forEach((x) => walk(x, f)); else if (o && typeof o === "object") { f(o as Record<string, Json>); Object.values(o).forEach((x) => walk(x, f)); } };
const isSys = (s: Json): boolean => !!s && typeof s === "object" && (s as Record<string, Json>).op === "native" && typeof (s as Record<string, Json>).name === "string" && ((s as Record<string, Json>).name as string).startsWith("sys.");

/** Why a system app may differ from the public schema (apps/system only: they are never published to a catalog). Each strips one thing. */
const INTENDED: { reason: string; only: (f: string) => boolean; strip: (app: Record<string, Json>) => void }[] = [
  { reason: "sys.* natives: the schema's native names are the public ones; check(system) lists the shell's own", only: (f) => f.startsWith("apps/system/"),
    strip: (app) => walk(app, (o) => { for (const k of ["actions", "then", "else"]) { if (Array.isArray(o[k])) o[k] = (o[k] as Json[]).filter((s) => !isSys(s)); } for (const v of Object.values(o)) if (v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every(Array.isArray)) for (const [n, steps] of Object.entries(v as Record<string, Json[]>)) (v as Record<string, Json[]>)[n] = steps.filter((s) => !isSys(s)); }) },
  { reason: "@accessibility role, selected, keyshortcuts, testId, checked: Surface.tsx accessibilityProps draws them; A2UI's @accessibility (label, description, live, hidden) has no such keys", only: (f) => f.startsWith("apps/system/"),
    strip: (app) => walk(app, (o) => { const a = o["@accessibility"]; if (a && typeof a === "object") { for (const k of ["role", "selected", "keyshortcuts", "testId", "checked"]) delete (a as Record<string, Json>)[k]; if (!Object.keys(a).length) delete o["@accessibility"]; } }) },
  { reason: "utopia.data.layout: the nav app's breakpoints, read by layoutOf() in src/shell/bootstrap.ts; data.schema.json has no such key", only: (f) => f === "apps/system/nav.utopia.json",
    strip: (app) => { const d = (app.utopia as { data?: Record<string, Json> } | undefined)?.data; if (d) delete d.layout; } },
];

const files = execFileSync("git", ["ls-files", "apps"], { encoding: "utf8" }).split("\n").filter((f) => f.endsWith(".utopia.json"));
const shape = validatorV2();
const counts = { agree: 0, explained: 0, unexplained: 0, refused: 0 };
const byReason = new Map<string, number>();
for (const f of files) {
  const p = JSON.parse(readFileSync(f, "utf8")) as Record<string, Json>;
  const installs = check(p, f.startsWith("apps/system/"));
  if (installs.length) { counts.refused++; console.log(`${f}\n  install refuses: ${installs[0]}`); continue; }
  const seen = shape(p);
  if (!seen.length) { counts.agree++; continue; }
  const copy = structuredClone(p), used = INTENDED.filter((r) => r.only(f));
  used.forEach((r) => r.strip(copy));
  const left = shape(copy);
  if (!left.length) { counts.explained++; for (const r of used) { const one = structuredClone(p); r.strip(one); if (JSON.stringify(one) !== JSON.stringify(p)) byReason.set(r.reason, (byReason.get(r.reason) ?? 0) + 1); } continue; }
  counts.unexplained++;
  console.log(`${f}\n  catalog refuses, not explained: ${left[0]} (+${left.length - 1})`);
}
for (const [r, n] of byReason) console.log(`${String(n).padStart(4)} apps differ only by: ${r}`);
console.log(`${files.length} apps: ${counts.agree} agree, ${counts.explained} explained, ${counts.unexplained} unexplained, ${counts.refused} refused by check()`);
process.exit(counts.unexplained || counts.refused ? 1 : 0);
