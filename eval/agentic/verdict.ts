// Turns the checker's result into plain words an agent can act on, and the exit code.
export type Result = { variant: number; stage?: string; problems?: string[]; valid?: boolean; warnings?: number; add?: string; edit?: string; run?: string; notes?: string[]; renders?: boolean; render?: string; fixes?: string[]; score?: number; hints?: { code: string; fix: string }[] };
/** Turns the runner's play notes into coded one-line fixes. */
export function coded(n: string): string {
  const m = /^(\w+) ran but changed no data(?: \(the list is at \/(\w+))?/.exec(n);
  if (m) return `[D-nodata] action "${m[1]}" ran but changed nothing${m[2] ? `: it must write the list at /${m[2]}, e.g. {"add":"/${m[2]}","item":{"title":{"@path":"/draft"}}} or {"patch":"/${m[2]}","id":{"@path":"/$event/id"},"with":{"done":true}}` : ": make it add, patch, set or inc a path in the starting data"}.`;
  if (/no sandbox|aren.t available/i.test(n)) return `[D-noscript] ${n.split(":")[0]}: scripts do not run here; do it with ops (set/add/patch/inc/if/each) or computed/@call functions; a game uses the Game component (SKILL.md "Games").`;
  return n;
}
const hintLines = (r: Result) => (r.hints?.length ? [`Hints (read each against requirements.md, fix the ones that apply, then run ./validate again until none are left):`, ...r.hints.map((h) => `- [${h.code}] ${h.fix}`)] : []);
const step = (n: string, s?: string, hint = "") => (s === "fail" ? [`- the scripted "${n}" step failed${hint}`] : []);
export function verdict(r: Result): { ok: boolean; text: string } {
  const file = r.variant === 2 ? "app.spec.json" : "app.utopia.json", lines: string[] = [];
  if (r.stage === "read") lines.push(`- ${file} could not be read as ${r.variant === 2 ? "a spec that follows spec.schema.json" : "JSON"}: ${r.problems?.[0] ?? "unknown"}`);
  else if (!r.valid) lines.push(...(r.problems ?? ["unknown problem"]).map((p) => `- invalid: ${p}`), "  (the app format is in SKILL.md; fix the first problem first, later ones often follow from it)");
  else {
    lines.push(...step("add", r.add, ": adding an entry through the app's add action did not work (check the add action and its form fields)"), ...step("edit", r.edit, ": editing an entry did not work (patch action)"), ...step("run", r.run, ": a button action errored when run"));
    if (r.renders === false) lines.push(`- a screen does not open: ${r.render ?? "unknown"}`);
    for (const n of r.notes ?? []) lines.push(`- note: ${coded(n)}`);
  }
  const ok = !lines.some((l) => !l.startsWith("- note:"));
  return { ok, text: ok ? [`PASS: ${file} is valid, every screen opens, add/edit/run work.${r.warnings ? ` (${r.warnings} style warnings)` : ""}`, ...lines, ...hintLines(r)].join("\n") : [`FAIL: ${file}`, ...lines, ...hintLines(r)].join("\n") };
}
