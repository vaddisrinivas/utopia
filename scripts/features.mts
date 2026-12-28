// The feature map (RELEASE-2.7 §17, ADR 0059): one generated tree, feature -> subfeature -> setting, read from the code only, with each row's status on the
// eight device classes and which of the 10 locked showcase apps use it. Built on scripts/first-class.mts (its cells are reused, not recomputed).
// Sources: packages/spec/v2/capabilities.json (capability families and their ops), the component and native-op lists, OS surfaces (first-class), the workflow
// triggers (packages/runner/flows.ts) and an app's own triggers, the action ops (packages/spec/src/language.gen.ts), connector presets (src/shell/sys/mcp-presets.json),
// Settings sections (src/shell/settings/map.json) with their screens' controls (apps/system/*.utopia.json), the config keys (`utopia:*`, the runner config),
// shell commands (src/shell/commands.ts), keyboard shortcuts (keys.web.ts, utopia.keys) and voice (packages/device/voice.ts, src/shell/voice.ts).
//   npx tsx scripts/features.mts              write docs/reference/features.md and .json
//   npx tsx scripts/features.mts --check      exit 1 when either is out of date
//   npx tsx scripts/features.mts --matrix     print the proof matrix (rows x columns: covered, n/a, pending; scripts/matrix.mts)
//   npx tsx scripts/features.mts --write-matrix-baseline   lock the pending count (test/journeys/matrix-baseline.json, hand-ratcheted)
//   npx tsx scripts/features.mts --coverage   print the features no showcase app uses; exit 1 when any (F1 turns this into a gate)
// @ts-expect-error tsx-only script path (a .mts import)
import { BASELINE, DEVICES, baselineOf, line, loadJourneys, loadRecords, proofOf, summarize, type Device, type RowProof } from "./matrix.mts";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { OP_V2 } from "@utopia/spec/src/language.gen";
import { MANIFESTS } from "@utopia/capabilities/registry.gen";
import { BASIC_COMPONENT_TYPES } from "@utopia/a2ui/catalog";
import { KIT_COMPONENTS, NATIVE, UTOPIA_COMPONENTS } from "@utopia/runtime/package";
// @ts-expect-error tsx-only script path (a .mts import)
import { COLUMNS, FINE, build, columnOf, type Cell, type Entry, type Fine, type Row as FcRow } from "./first-class.mts";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p: string) => readFileSync(join(root, p), "utf8");
const json = <T,>(p: string) => JSON.parse(read(p)) as T;

// ---- the eight device classes (columns of first-class's fine platforms) --------------------------------------------------------------------------------------
export { DEVICES };
export type { Device };
export type Cells = Record<Device, Cell>;
const DEVICE_LABEL: Record<Device, string> = { phoneIos: "iPhone", phoneAndroid: "Android", tablet: "Tablet", mac: "Mac", windows: "Windows", web: "Web", watch: "Watch", androidTv: "Android TV", car: "Car" };
const fineOf = (fine: Record<Fine, Entry>): Cells => {
  const row = { fine } as FcRow, col = (c: keyof typeof COLUMNS) => columnOf(row, c).cell;
  return { phoneIos: fine.ios.cell, phoneAndroid: fine.android.cell, tablet: fine.ipados.cell, mac: fine.mac.cell, windows: fine.windows.cell, web: fine.web.cell, watch: col("watch"), androidTv: fine.tvAndroid.cell, car: col("car") };
};
const all = (c: Cell, over: Partial<Cells> = {}): Cells => ({ phoneIos: c, phoneAndroid: c, tablet: c, mac: c, windows: c, web: c, watch: c, androidTv: c, car: c, ...over });

// ---- the locked showcase apps (docs/roadmap/prep/progress.md "LOCKED"): found by app id, in the app's six families when they exist -------------------------------
export const SHOWCASE = ["workspace", "fitness", "food", "party-game", "home-finder", "ar-sports", "media-studio", "automations", "live-hub", "echo-game"] as const;
type Used = { caps: Set<string>; natives: Set<string>; comps: Set<string>; ops: Set<string>; when: Set<string>; trig: Set<string>; conn: boolean; keys: boolean; files: string[] };
const walk = (v: unknown, f: (o: Record<string, unknown>) => void) => { if (Array.isArray(v)) v.forEach((x) => walk(x, f)); else if (v && typeof v === "object") { f(v as Record<string, unknown>); Object.values(v).forEach((x) => walk(x, f)); } };
function usage(): Record<string, Used> {
  const files = readdirSync(join(root, "apps")).filter((n) => n.endsWith(".utopia.json")), out: Record<string, Used> = {};
  for (const id of SHOWCASE) {
    const u: Used = { caps: new Set(), natives: new Set(), comps: new Set(), ops: new Set(), when: new Set(), trig: new Set(), conn: false, keys: false, files: [] };
    for (const n of files.filter((x) => new RegExp(`^${id}(-(simple|pro|ai|onebox|one-box|glance|shared))?\\.utopia\\.json$`).test(x))) {
      u.files.push(`apps/${n}`);
      const app = json<{ utopia?: Record<string, unknown> } & Record<string, unknown>>(`apps/${n}`), ut = (app.utopia ?? {}) as Record<string, unknown>;
      for (const c of (ut.capabilities as string[] | undefined) ?? []) u.caps.add(c);
      for (const k of Object.keys((ut.triggers as object | undefined) ?? {})) u.trig.add(k);
      const pc = (ut.permissions as { connectors?: unknown[] } | undefined)?.connectors;
      if ((ut.connectors && Object.keys(ut.connectors as object).length) || pc?.length) u.conn = true; // v2 files list them under permissions
      if (ut.keys && Object.keys(ut.keys as object).length) u.keys = true;
      walk(app, (o) => {
        if (typeof o.component === "string") u.comps.add(o.component);
        if (typeof o.op === "string") { u.ops.add(o.op); if (o.op === "native" && typeof o.name === "string") u.natives.add(o.name); }
        if (typeof o.native === "string") u.natives.add(o.native);
        if (typeof o.when === "string") u.when.add(o.when);
      });
    }
    out[id] = u;
  }
  return out;
}

// ---- the tree -----------------------------------------------------------------------------------------------------------------------------------------------
export type Node = { feature: string; sub: string; leaf?: string; kind: string; id: string; about: string; values?: string[]; params?: string[]; devices: Cells; usedBy: string[] } & Partial<RowProof>;
type Draft = Omit<Node, "usedBy"> & { used?: (u: Used) => boolean };
const one = (s: string) => (/^(.{20,160}?[.:;])(\s|$)/.exec(s.trim())?.[1] ?? s.trim().slice(0, 160)).replace(/\s+/g, " ");
const strs = (s: string) => [...s.matchAll(/"([^"]+)"/g)].map((m) => m[1]);

/** Names a TS constant holds: an array of strings, or an object's keys, found in src/ (a const that is not a literal gives nothing). */
const SRC = ["packages/theme/theme.ts", "packages/util/week.ts", "src/shell/strings/index.ts", "packages/core/trial.ts", "src/shell/commands.ts"].map(read).join("\n");
function constVals(name: string): string[] {
  const arr = new RegExp(`const ${name}\\b[^=\\n]*=\\s*\\[([^\\]]*)\\]`).exec(SRC);
  if (arr) return strs(arr[1]);
  const obj = new RegExp(`const ${name}\\b[^=\\n]*=\\s*\\{`).exec(SRC);
  if (!obj) return [];
  const inner = balanced(SRC, obj.index + obj[0].length - 1, "{", "}");
  let d = 0, top = "";
  for (const ch of inner) { if (ch === "{" || ch === "[" || ch === "(") d++; else if (ch === "}" || ch === "]" || ch === ")") d--; top += d === 0 ? ch : ch === "{" || ch === "[" || ch === "(" ? ch : " "; }
  return [...top.matchAll(/(?:^|[,\n])\s*"?([\w-]+)"?\s*:/g)].map((m) => m[1]);
}
/** The values a param's enum expression lists: quoted strings, `...NAME`, `Object.keys(NAME)`, or a bare NAME. */
function enumOf(expr: string): string[] {
  const out = strs(expr);
  for (const m of expr.matchAll(/Object\.keys\((\w+)\)|\.\.\.(?!Object)(\w+)|^\s*(\w+)\s*$/g)) out.push(...constVals(m[1] ?? m[2] ?? m[3]));
  return [...new Set(out)];
}
const balanced = (s: string, at: number, open: string, close: string) => { let d = 0; for (let i = at; i < s.length; i++) { if (s[i] === open) d++; else if (s[i] === close && --d === 0) return s.slice(at + 1, i); } return ""; };

// -- shell commands: every `{ id: ... }` entry of COMMANDS, with its params and the values they take
type Cmd = { id: string; title: string; about: string; group: string; params: string[]; values: string[]; destructive: boolean };
export function commands(): Cmd[] {
  const lines = read("src/shell/commands.ts").split("\n"), start = lines.findIndex((l) => l.startsWith("export const COMMANDS")), out: Cmd[] = [];
  let group = "other", cur: string[] = [];
  const flush = () => {
    if (!cur.length) return;
    const t = cur.join("\n"), id = /^\s*\{ id: "(\w+)", title: "([^"]*)", about: ["`]((?:[^"`\\]|\\.)*)["`]/.exec(t);
    if (!id) return void (cur = []);
    const params: string[] = [], values: string[] = [], ps = /params: /.exec(t);
    if (ps) {
      const rest = t.slice(ps.index + 8);
      if (rest.startsWith("choice(")) { params.push("value"); values.push(...enumOf(balanced(rest, 6, "(", ")").replace(/^"(?:[^"\\]|\\.)*",/, ""))); }
      else if (rest.startsWith("{")) {
        const body = balanced(rest, 0, "{", "}");
        for (const m of body.matchAll(/(?:^|[{,])\s*(\w+): \{ type: "(\w+)"/g)) params.push(m[1]);
        for (const m of body.matchAll(/enum: (\[|Object\.values)/g)) { const at = body.indexOf("[", m.index!); if (at >= 0 && m[1] === "[") values.push(...enumOf(balanced(body, at, "[", "]"))); }
      } else if (/^(app|on)\b/.test(rest)) params.push(rest.slice(0, 3).startsWith("app") ? "app" : "on");
    }
    out.push({ id: id[1], title: id[2], about: id[3], group, params, values: [...new Set(values)], destructive: /destructive: true/.test(t) });
    cur = [];
  };
  for (const l of lines.slice(start + 1)) {
    if (/^\];/.test(l)) break;
    const g = /^  \/\/ --- (.*?)(?: \(|:| ---)/.exec(l);
    if (g) { flush(); group = g[1].trim(); continue; }
    if (/^  \{ id: "/.test(l)) flush();
    if (cur.length || /^  \{ id: "/.test(l)) cur.push(l);
  }
  flush();
  return out;
}

// -- Settings: each section of the landing, then its screen's controls (an action, or a `what` choice of the shared `settings.set`)
const SETTING_CMD: Record<string, string> = { mode: "set_theme", accent: "set_accent", density: "set_density", font: "set_font", look: "set_look", scale: "set_text_size", motion: "reduce_motion" };
const PLAIN: Record<string, string[]> = { contrast: ["on", "off"], eink: ["on", "off"], target: ["default", "large"], pack: ["none", "(an installed theme pack)"], lang: ["device", "(a language code)"], digits: ["native", "latin"] };
type Section = { id: string; category: string; title: string; summary: string };
const sections = (): Section[] => json<{ sections: Section[] }>("src/shell/settings/map.json").sections.map(({ id, category, title, summary }) => ({ id, category, title, summary }));
type Control = { id: string; values: string[] };
function controls(section: string): Control[] {
  const p = `apps/system/${section}.utopia.json`;
  if (!existsSync(join(root, p))) return [];
  const app = json<{ utopia: { actions?: Record<string, unknown> } }>(p), by = new Map<string, Set<string>>(), add = (k: string, v: string[]) => by.set(k, new Set([...(by.get(k) ?? []), ...v]));
  const cmds = new Map(commands().map((c) => [c.id, c]));
  for (const a of Object.keys(app.utopia.actions ?? {})) add(a, []);
  walk(app, (o) => {
    const ev = (o.action as { event?: { name?: string; context?: Record<string, unknown> } } | undefined)?.event;
    if (!ev?.name) return;
    const ctx = ev.context ?? {}, what = typeof ctx.what === "string" ? ctx.what : "";
    const lit = ["v", "value", "on"].map((k) => ctx[k]).filter((x): x is string | boolean => typeof x === "string" || typeof x === "boolean").map(String);
    if (what) { add(`${ev.name}.${what}`, [...(SETTING_CMD[what] ? cmds.get(SETTING_CMD[what])!.values : PLAIN[what] ?? []), ...lit]); by.delete(ev.name); }
    else add(ev.name, lit);
  });
  // the shared `settings.set` prefs a screen offers by a data path (the pill rows of Appearance, Accessibility, Language): the set of `what` it is given
  const SCREEN_WHAT: Record<string, string[]> = { appearance: ["mode", "accent", "density", "font", "pack", "look"], accessibility: ["scale", "contrast", "motion", "target", "eink"], language: ["lang", "digits"] };
  if (JSON.stringify(app.utopia.actions ?? {}).includes("sys.settings.set")) for (const w of SCREEN_WHAT[section] ?? []) add(`set.${w}`, SETTING_CMD[w] ? cmds.get(SETTING_CMD[w])!.values : PLAIN[w]);
  if (SCREEN_WHAT[section]) by.delete("set");
  return [...by].map(([id, v]) => ({ id, values: [...v] }));
}
function configKeys(): { id: string; about: string; values: string[] }[] {
  const keys = [...new Set([...["packages/theme/theme.ts", "packages/util/week.ts", "packages/core/trial.ts", "src/shell/strings/index.ts", "src/shell/KeepNote.ts", "src/shell/Intro.ts"].filter((p) => existsSync(join(root, p))).flatMap((p) => [...read(p).matchAll(/(\w+_KEY) = "(utopia:[\w.]+)"/g)].map((m) => m[2])), ...["packages/runner/config.ts", "packages/sync/channel.ts", "packages/device/device.ts"].filter((p) => existsSync(join(root, p))).flatMap((p) => [...read(p).matchAll(/"(utopia:[\w.]+)"/g)].map((m) => m[1]))])];
  return keys.sort().map((k) => ({ id: k, about: "saved on this device, and synced", values: [] }));
}
function runnerConfig(): { id: string; about: string; values: string[] }[] {
  const t = read("packages/runner/config.ts"), body = /export type RunnerConfig = \{([\s\S]*?)\n\};/.exec(t)?.[1] ?? "";
  return [...body.matchAll(/\/\*\*\s*([^*]*?)\s*\*\/\s*(\w+): (\w+(?:\[\])?);/g)].map((m) => ({ id: m[2], about: one(m[1]), values: [m[3]] }));
}

// -- keyboard shortcuts and voice
function shortcuts() {
  const k = read("src/shell/keys.web.ts"), line = /return \[(\[[\s\S]*?\])\];/.exec(k)?.[1] ?? "", shell = [...line.matchAll(/\[`?(.+?)`?, w\("([^"]+)"\)\]/g)].map((m) => ({ keys: m[1].replace(/\$\{m\}/g, "Cmd/Ctrl+").replace(/^"|"$/g, ""), what: m[2] }));
  return shell;
}
function voiceVerbs(): string[] { return strs(/export type VoiceAsk = \{ do: ([^;]*?);/.exec(read("packages/device/voice.ts"))?.[1] ?? ""); }
function carWords(): string[] { return [...(/const carWords = \(\) => \(\{([^}]*)\}/.exec(read("src/parts/car/index.ts"))?.[1] ?? "").matchAll(/(\w+): t\(/g)].map((m) => m[1]); }

// -- workflow triggers
function flowTriggers(): string[] {
  const src = read("packages/runner/flows.ts"), on = (/\bON = (\[[^\]]+\])/.exec(src)?.[1] ?? "[]").replace(/'/g, '"');
  return [...(JSON.parse(on) as string[]), ...[...src.matchAll(/addWhen\("(\w+)"/g)].map((m) => m[1])];
}

export function draft(): { drafts: Draft[]; unmapped: string[] } {
  const { rows, unmapped } = build(), by = (kind: string, id: string) => rows.find((r) => r.kind === kind && r.id === id);
  const shell = fineOf(rows.find((r) => r.kind === "capability" && r.feature === "shell")!.fine);
  const caps = json<{ providers: { name: string; description: string }[]; ops: { name: string; description: string; inputSchema?: { properties?: Record<string, unknown> } }[] }>("packages/spec/v2/capabilities.json");
  const out: Draft[] = [];

  // Capabilities: a family, then its ops
  const fams = [...new Set([...caps.providers.map((p) => p.name), ...caps.ops.map((o) => o.name.split(".")[0])])].sort(), about = new Map(caps.providers.map((p) => [p.name, p.description]));
  for (const fam of fams) {
    const fr = by("capability", fam), cells = fr ? fineOf(fr.fine) : shell;
    out.push({ feature: "Capabilities", sub: fam, kind: "capability", id: fam, about: one(about.get(fam) ?? ""), devices: cells, used: (u) => [...u.caps].some((c) => c === fam || c.startsWith(`${fam}.`)) || [...u.natives].some((n) => n.startsWith(`sys.${fam}.`)) });
    for (const o of caps.ops.filter((x) => x.name.split(".")[0] === fam)) {
      const op = o.name.split(".").slice(1).join(".");
      out.push({ feature: "Capabilities", sub: fam, leaf: op, kind: "capability-op", id: o.name, about: one(o.description), params: Object.keys(o.inputSchema?.properties ?? {}), devices: cells, used: (u) => u.caps.has(o.name) || u.natives.has(`sys.${o.name}`) });
    }
  }
  // Components: by block, else by which list names them
  const blockOf = new Map(MANIFESTS.flatMap((m) => Object.keys(m.components).map((c) => [c, m.name] as const)));
  const group = (c: string) => blockOf.get(c) ?? (BASIC_COMPONENT_TYPES.includes(c as never) ? "basic" : (UTOPIA_COMPONENTS as readonly string[]).includes(c) ? "utopia" : "kit");
  const comps = [...new Set([...BASIC_COMPONENT_TYPES, ...UTOPIA_COMPONENTS, ...KIT_COMPONENTS])] as string[];
  for (const g of [...new Set(comps.map(group))].sort()) {
    const members = comps.filter((c) => group(c) === g), b = by("block", `block:${g}`), cs = members.map((c) => by("component", c)!);
    out.push({ feature: "Components", sub: g, kind: "component-group", id: g, about: blockOf.has(members[0]) ? "a block capability (packages/capabilities)" : `the ${g} component list`, devices: b ? fineOf(b.fine) : fineOf(cs[0].fine), used: (u) => members.some((c) => u.comps.has(c)) });
    for (const c of members) out.push({ feature: "Components", sub: g, leaf: c, kind: "component", id: c, about: "", devices: fineOf(by("component", c)!.fine), used: (u) => u.comps.has(c) });
  }
  // Native ops (`{"op":"native"}`) by the OS feature behind them
  const opRows = rows.filter((r) => r.kind === "op");
  for (const f of [...new Set(opRows.map((r) => r.feature))].sort()) {
    const mine = opRows.filter((r) => r.feature === f);
    out.push({ feature: "Native ops", sub: f, kind: "native-group", id: f, about: "the OS API behind these ops", devices: fineOf(mine[0].fine), used: (u) => mine.some((r) => u.natives.has(r.id)) });
    for (const r of mine) out.push({ feature: "Native ops", sub: f, leaf: r.id, kind: "native-op", id: r.id, about: String(Object.values(r.api)[0] ?? ""), devices: fineOf(r.fine), used: (u) => u.natives.has(r.id) });
  }
  // OS surfaces
  for (const r of rows.filter((x) => x.kind === "surface")) out.push({ feature: "OS surfaces", sub: r.id, kind: "surface", id: r.id, about: String(Object.values(r.api)[0] ?? ""), devices: fineOf(r.fine) });
  // Triggers: what a workflow rule starts from, and what an app's own `triggers` hold
  for (const t of flowTriggers()) out.push({ feature: "Triggers", sub: "Workflow when", leaf: t, kind: "trigger", id: t, about: "", devices: shell, used: (u) => u.when.has(t) });
  for (const t of ["schedule", "events", "accepts"]) out.push({ feature: "Triggers", sub: "App triggers", leaf: t, kind: "trigger", id: `triggers.${t}`, about: one(JSON.parse(read("packages/spec/v2/triggers.schema.json")).description.split("`" + t + "`: ")[1] ?? ""), devices: shell, used: (u) => u.trig.has(t) });
  // Connectors: the one-tap MCP presets, plus how an app uses a connector
  const presets = (JSON.parse(read("src/shell/sys/mcp-presets.json")) as { name: string; base: string; auth: string }[]).map((x) => [x.name, x.name, x.base, x.auth]);
  for (const m of presets) out.push({ feature: "Connectors", sub: "MCP presets", leaf: m[1], kind: "connector", id: m[1], about: `${m[2]} (auth ${m[3]})`, devices: shell, used: (u) => u.conn });
  out.push({ feature: "Connectors", sub: "App connectors", leaf: "utopia.connectors", kind: "connector", id: "utopia.connectors", about: "an app's own connectors and the MCP servers it names", devices: shell, used: (u) => u.conn });
  // Actions: the ops
  const ops = [...read("packages/spec/src/language.gen.ts").matchAll(/export const OPS = \[([^\]]*)\]/g)].flatMap((m) => strs(m[1]));
  for (const o of ops) out.push({ feature: "Actions", sub: "Ops", leaf: o, kind: "action-op", id: o, about: "", devices: shell, used: (u) => u.ops.has(o) || u.ops.has(OP_V2[o as keyof typeof OP_V2]?.op) }); // a v2 file spells set/remove/patch/inc/move as add/remove-item/merge/increment/reorder
  // Settings: sections (with their controls), then config keys
  const cmdSettings = commands();
  for (const s of sections()) {
    out.push({ feature: "Settings", sub: `${s.category} / ${s.title}`, kind: "settings-section", id: s.id, about: s.summary, devices: all("native", { watch: "n/a", car: "n/a", androidTv: shell.androidTv }), });
    for (const c of controls(s.id)) out.push({ feature: "Settings", sub: `${s.category} / ${s.title}`, leaf: c.id, kind: "setting", id: `${s.id}.${c.id}`, about: "", values: c.values, devices: all("native", { watch: "n/a", car: "n/a", androidTv: shell.androidTv }) });
  }
  for (const k of configKeys()) out.push({ feature: "Settings", sub: "config keys", leaf: k.id, kind: "setting", id: k.id, about: k.about, devices: shell });
  for (const k of runnerConfig()) out.push({ feature: "Settings", sub: "runner config", leaf: k.id, kind: "setting", id: `runner.${k.id}`, about: k.about, values: k.values, devices: all("native", { watch: "n/a", car: "n/a", androidTv: "n/a", phoneIos: "n/a", phoneAndroid: "n/a", tablet: "n/a", mac: "web", windows: "web", web: "n/a" }) });
  // Shell commands: by group; Siri, Shortcuts, Assistant and the assistant's tools read the same list
  for (const g of [...new Set(cmdSettings.map((c) => c.group))]) {
    out.push({ feature: "Shell commands", sub: g, kind: "command-group", id: g, about: "", devices: shell });
    for (const c of cmdSettings.filter((x) => x.group === g)) out.push({ feature: "Shell commands", sub: g, leaf: c.id, kind: "command", id: c.id, about: one(c.about), params: c.params, values: c.values, devices: shell });
  }
  // Keyboard shortcuts: the shell's (web and Mac), an app's own (`utopia.keys`), the `?` sheet
  const keyDev = all("n/a", { web: "native", mac: "web", windows: "web" });
  for (const s of shortcuts()) out.push({ feature: "Keyboard shortcuts", sub: "Shell", leaf: s.keys, kind: "shortcut", id: s.keys, about: s.what, devices: keyDev });
  out.push({ feature: "Keyboard shortcuts", sub: "App keys", leaf: "utopia.keys", kind: "shortcut", id: "utopia.keys", about: "an app binds keys to its own actions; ? lists them (packages/core/appKeys.tsx)", devices: keyDev, used: (u) => u.keys });
  // Voice: what Siri, Shortcuts and Gemini can ask, and the car's own words
  const phoneVoice = all("n/a", { phoneIos: "native", phoneAndroid: "native", tablet: "native", watch: "fallback", car: "native" });
  for (const v of voiceVerbs()) out.push({ feature: "Voice commands", sub: "Ask verbs", leaf: v, kind: "voice", id: v, about: "packages/device/voice.ts: Siri, Shortcuts and Gemini ask the shell by this verb", devices: phoneVoice, used: (u) => v === "run" && u.ops.size > 0 });
  for (const w of carWords()) out.push({ feature: "Voice commands", sub: "Car words", leaf: w, kind: "voice", id: `car.${w}`, about: "said and drawn by Android Auto and CarPlay in the person's language", devices: all("n/a", { car: "native" }) });
  return { drafts: out, unmapped };
}

export function features() {
  const { drafts, unmapped } = draft(), used = usage(), usedBy = (d: Draft) => (d.used ? SHOWCASE.filter((id) => used[id].files.length && d.used!(used[id])) : []);
  const nodes: Node[] = drafts.map((d) => { const { used: _u, ...n } = d; return { ...n, usedBy: usedBy(d) }; });
  // a subfeature row with leaves is used by whoever uses any of its leaves (its own check adds to that)
  for (const n of nodes) if (!n.leaf) { const kids = nodes.filter((k) => k.feature === n.feature && k.sub === n.sub && k.leaf); n.usedBy = SHOWCASE.filter((id) => n.usedBy.includes(id) || kids.some((k) => k.usedBy.includes(id))); }
  // proof (MATRIX1): covered only from run records of the journeys in test/journeys; added fields, no existing field changes
  const proofs = proofOf(nodes as never, loadJourneys(), loadRecords());
  nodes.forEach((n, i) => Object.assign(n, proofs[i]));
  return { nodes, unmapped, apps: Object.fromEntries(SHOWCASE.map((id) => [id, used[id].files])) };
}

// ---- totals and coverage ------------------------------------------------------------------------------------------------------------------------------------
/** What a showcase app must use: every leaf, and every subfeature with no leaves of its own. */
export const items = (nodes: Node[]) => nodes.filter((n) => n.leaf || !nodes.some((k) => k.feature === n.feature && k.sub === n.sub && k.leaf));
export const uncovered = (nodes: Node[]) => items(nodes).filter((n) => !n.usedBy.length);
export function totals(nodes: Node[]) {
  const subs = new Set(nodes.map((n) => `${n.feature}\u0000${n.sub}`));
  return { features: new Set(nodes.map((n) => n.feature)).size, subfeatures: subs.size, settings: nodes.filter((n) => n.kind === "setting").length, items: items(nodes).length, uncovered: uncovered(nodes).length };
}

// ---- output -------------------------------------------------------------------------------------------------------------------------------------------------
const SYM: Record<Cell, string> = { native: "N", web: "W", fallback: "F", missing: "**M**", "n/a": "·" };
const cells = (c: Cells) => DEVICES.map((d) => SYM[c[d]]).join(" | ");
const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
export function render(nodes: Node[], apps: Record<string, string[]>) {
  const t = totals(nodes), feats = [...new Set(nodes.map((n) => n.feature))];
  const head = `---\ntitle: Feature map\nsummary: Every feature, subfeature and setting, with its status on each device and the showcase apps that use it, generated from the code.\n---\n\n<!-- Generated by scripts/features.mts. Edit that script, not this file. -->\n\n# Feature map\n\nOne tree, feature > subfeature > setting, read from the code (capabilities, components, native ops, OS surfaces, triggers, connectors, actions, Settings, shell commands, keyboard shortcuts, voice). Device cells come from [first-class](first-class.md): N native, W web, F fallback, **M** missing, · cannot. \`usedBy\` lists the locked showcase apps that use the row; \`npx tsx scripts/features.mts --coverage\` prints the rows none uses.\n\n`;
  const sum = `## Totals\n\n| | |\n| --- | --- |\n| Features | ${t.features} |\n| Subfeatures | ${t.subfeatures} |\n| Settings | ${t.settings} |\n| Rows a showcase app must use | ${t.items} |\n| Used by no showcase app | ${t.uncovered} |\n\nShowcase apps (found by app id): ${SHOWCASE.map((id) => `${id} ${apps[id].length ? `(${apps[id].length} file${apps[id].length > 1 ? "s" : ""})` : "(not built yet)"}`).join(", ")}.\n\n`;
  const body = feats.map((f) => {
    const mine = nodes.filter((n) => n.feature === f), subs = [...new Set(mine.map((n) => n.sub))];
    return `## ${f}\n\n` + subs.map((s) => {
      const own = mine.filter((n) => n.sub === s), top = own.find((n) => !n.leaf), kids = own.filter((n) => n.leaf);
      const line = top ? `${top.about ? `${esc(top.about)}. ` : ""}Used by: ${top.usedBy.join(", ") || "none"}.` : "";
      return `### ${s}\n\n${line}\n\n` + (top ? `| Device | ${DEVICES.map((d) => DEVICE_LABEL[d]).join(" | ")} |\n| --- | ${DEVICES.map(() => "---").join(" | ")} |\n| ${s} | ${cells(top.devices)} |\n\n` : "") +
        (kids.length ? `| Row | What | Values | ${DEVICES.map((d) => DEVICE_LABEL[d]).join(" | ")} | Used by |\n| --- | --- | --- | ${DEVICES.map(() => "---").join(" | ")} | --- |\n${kids.map((k) => `| \`${esc(k.leaf!)}\` | ${esc(k.about)}${k.params?.length ? ` (${k.params.join(", ")})` : ""} | ${esc(k.values?.join(", ") ?? "")} | ${cells(k.devices)} | ${k.usedBy.join(", ")} |`).join("\n")}\n\n` : "");
    }).join("");
  }).join("");
  return head + sum + body;
}
export const payload = (nodes: Node[], apps: Record<string, string[]>) => ({ note: "Generated by scripts/features.mts. Cells: native, web, fallback, missing, n/a (from first-class). usedBy: locked showcase apps that use the row. proof (per device): covered | n/a | pending, from run records (scripts/matrix.mts); proofBy: journeys behind a covered cell; naWhy: reason of an n/a cell.", devices: DEVICES, matrix: summarize(nodes as never, nodes as never, loadJourneys()), showcase: apps, totals: totals(nodes), rows: nodes });

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { nodes, unmapped, apps } = features(), md = render(nodes, apps), js = JSON.stringify(payload(nodes, apps), null, 1) + "\n", mdPath = join(root, "docs/reference/features.md"), jsPath = join(root, "docs/reference/features.json");
  if (unmapped.length) { console.error(`features: native ops with no feature: ${unmapped.join(", ")}`); process.exit(1); }
  const t = totals(nodes), mx = summarize(nodes as never, nodes as never, loadJourneys());
  if (process.argv.includes("--matrix")) { console.log(line(mx)); for (const d of DEVICES) console.log(`  ${d}: covered ${mx.perColumn[d].covered}, n/a ${mx.perColumn[d].na}, pending ${mx.perColumn[d].pending}`); }
  else if (process.argv.includes("--write-matrix-baseline")) { writeFileSync(join(root, BASELINE), JSON.stringify(baselineOf(mx), null, 1) + "\n"); console.log(line(mx)); }
  else if (process.argv.includes("--check")) {
    const stale = (p: string, s: string) => !existsSync(p) || readFileSync(p, "utf8") !== s;
    if (stale(mdPath, md) || stale(jsPath, js)) { console.error("features: docs/reference/features.{md,json} are out of date: run npx tsx scripts/features.mts"); process.exit(1); }
  } else if (process.argv.includes("--coverage")) {
    const un = uncovered(nodes), by = new Map<string, number>();
    for (const n of un) by.set(n.feature, (by.get(n.feature) ?? 0) + 1);
    console.log(`features no showcase app uses: ${un.length} of ${t.items}\n${[...by].map(([f, c]) => `  ${f}: ${c}`).join("\n")}`);
    if (process.argv.includes("--list")) console.log(un.map((n) => `${n.feature} > ${n.sub}${n.leaf ? ` > ${n.leaf}` : ""}`).join("\n"));
    if (un.length) process.exitCode = 1;
  } else {
    writeFileSync(mdPath, md); writeFileSync(jsPath, js);
    console.log(`features ${t.features}, subfeatures ${t.subfeatures}, settings ${t.settings}, rows to cover ${t.items}, uncovered ${t.uncovered}`);
  }
}
