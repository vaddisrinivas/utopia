// Spec deprecation (ADR 0067, 0069): spec 2 -> 3 and the table of deprecated fields. A deprecated field stays readable for 2 releases after its
// replacement ships (DEPRECATION_MIN_RELEASES in spec/v3/sync.ts); utopia-check warns with the release it goes away in.
type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => !!v && typeof v === "object" && !Array.isArray(v);

export type Deprecated = { path: string; when?: (v: unknown) => boolean; replacedBy: string; since: string; removeIn: string; version?: true /** the whole spec version: shown only when asked for (utopia-check --deprecations), so spec 2 apps stay quiet until spec 3 is the default */ };
export const DEPRECATED: Deprecated[] = [
  { path: "/spec", when: (v) => v === "2", replacedBy: 'spec "3" (utopia-check --upgrade)', since: "2.7", removeIn: "2.9", version: true },
  { path: "/x-utopia-v1", replacedBy: "spec 2 or 3 fields (the converter could not say this entry)", since: "2.7", removeIn: "2.9" },
];

const find = (root: unknown, parts: string[]): unknown => parts.reduce<unknown>((o, k) => (isObj(o) ? o[k] : undefined), root);
/** One sentence per deprecated field this app still uses. */
export function deprecations(app: unknown, all = false): string[] {
  return DEPRECATED.filter((d) => all || !d.version).flatMap((d) => {
    const v = find(app, d.path.slice(1).split("/"));
    return v !== undefined && (!d.when || d.when(v)) ? [`${d.path} is deprecated since ${d.since}: use ${d.replacedBy}; it is removed in ${d.removeIn}`] : [];
  });
}

/** D1: a hand-written `script` step that is exactly one of the `data` tools, and nothing else, becomes that tool's call (`native: tool`, which tool.call checks against `uses`). Only forms that behave the same on every input: filtering rows by `row.field === args.value` with a plain text, number or yes/no value. Anything else stays a script. */
const FILTER_EQ = /^\s*return args\.rows\.filter\(\((\w+)\) => \1\.([A-Za-z_]\w*) === args\.value\);?\s*$/;
export function dataStep(op: unknown): J | null {
  if (!isObj(op) || typeof op.script !== "string" || typeof op.into !== "string" || !isObj(op.args) || Object.keys(op).some((k) => !["script", "args", "into"].includes(k))) return null;
  const m = FILTER_EQ.exec(op.script), { rows, value, ...more } = op.args;
  if (!m || Object.keys(more).length || rows === undefined || !["string", "number", "boolean"].includes(typeof value) || (typeof value === "number" && !Number.isFinite(value))) return null;
  return { native: "tool", args: { id: "data.filter", input: { rows, where: { [m[2]]: value } } }, into: op.into };
}
const swap = (ops: unknown, used: Set<string>): unknown => Array.isArray(ops) ? ops.map((op) => {
  const d = dataStep(op);
  if (d) return used.add("data.filter"), d;
  return isObj(op) ? Object.fromEntries(Object.entries(op).map(([k, v]) => [k, ["then", "else", "do"].includes(k) ? swap(v, used) : v])) : op;
}) : ops;

/** Spec 2 -> 3. Spec 3 only adds top-level fields (spec/v3/app.schema.json), so the app's own content is kept as is and only the version moves; a script that is exactly a data tool (dataStep) becomes the tool call. Idempotent. */
export const v2to3 = <T extends J>(app: T): J => {
  if (String(app.spec) !== "2") return app;
  const u = isObj(app.utopia) ? app.utopia : undefined, actions = u && isObj(u.actions) ? u.actions : undefined;
  if (!u || !actions) return { ...app, spec: "3" };
  const used = new Set<string>(), next = Object.fromEntries(Object.entries(actions).map(([k, ops]) => [k, swap(ops, used)]));
  if (!used.size) return { ...app, spec: "3" };
  const uses = [...new Set([...(Array.isArray(u.uses) ? u.uses as string[] : []), ...used])];
  return { ...app, spec: "3", utopia: { ...u, actions: next, uses } };
};

/** Spec 3 fields spec 2 cannot say: an app using one is refused by name, never opened with the field ignored (ADR 0067). */
const V3_ONLY = ["modules", "imports", "logic", "components", "slots", "demo"];
const eqScript = (f: string) => `return args.rows.filter((r) => r.${f} === args.value);`; // dataStep takes any variable name; `r` is the one the data tests and docs use, and behaves the same
type Back = { app: J; notes: string[] } | { refuse: string };
/** Spec 3 -> 2, the inverse of v2to3 for everything v2to3 makes: a `data.filter` tool call (equality on one field) becomes its script step again, `uses` is dropped (spec 2 has no tool list). A tool call spec 2 cannot run, or a v3-only field, gives `{refuse}` naming it. `notes` records what was dropped. Not for spec 2 (returned as is). */
export const v3to2 = (app: J): Back => {
  if (String(app.spec) !== "3") return { app, notes: [] };
  const named = V3_ONLY.filter((k) => app[k] !== undefined);
  if (named.length) return { refuse: `This app is spec 3 and uses ${named.map((k) => `"${k}"`).join(", ")}, which this Utopia cannot open: update Utopia to open it` };
  const u = isObj(app.utopia) ? app.utopia : undefined, notes: string[] = [];
  let refuse = "";
  const back = (ops: unknown): unknown => Array.isArray(ops) ? ops.map((op) => {
    if (!isObj(op)) return op;
    if (op.native === "tool") {
      const a = op.args, inp = isObj(a) && isObj(a.input) ? a.input : undefined, w = inp && isObj(inp.where) ? inp.where : undefined, ks = w ? Object.keys(w) : [];
      const ok = isObj(a) && a.id === "data.filter" && inp && w && ks.length === 1 && /^[A-Za-z_]\w*$/.test(ks[0]) && Object.keys(a).length === 2 && Object.keys(inp).length === 2 && inp.rows !== undefined && ["string", "number", "boolean"].includes(typeof w[ks[0]]) && typeof op.into === "string" && Object.keys(op).length === 3;
      if (!ok) { refuse ||= `This app is spec 3 and calls the tool ${JSON.stringify(isObj(a) ? a.id : undefined)} (or uses it in a way spec 2 cannot say), which this Utopia cannot run: update Utopia to open it`; return op; }
      return { script: eqScript(ks[0]), args: { rows: inp!.rows, value: w![ks[0]] }, into: op.into };
    }
    return Object.fromEntries(Object.entries(op).map(([k, v]) => [k, ["then", "else", "do"].includes(k) ? back(v) : v]));
  }) : ops;
  const { uses, ...rest } = u ?? {}, actions = u && isObj(u.actions) ? Object.fromEntries(Object.entries(u.actions).map(([k, ops]) => [k, back(ops)])) : undefined;
  if (refuse) return { refuse };
  if (uses !== undefined) notes.push(`utopia.uses dropped: spec 2 has no tool list (${JSON.stringify(uses)})`);
  return { app: { ...app, spec: "2", ...(u ? { utopia: { ...rest, ...(actions ? { actions } : {}) } } : {}) }, notes };
};
