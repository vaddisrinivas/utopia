// Rules that must hold for every app and every list, checked by running the app's own actions on data: no screen, no network, no author input.
// A finding names the rule, the app, the action and what the rows were before and after. Same seed, same findings (ids are compared by place, not value).
import fc from "fast-check";
import { initialData, parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";
import "@utopia/tools/register"; // the script sandbox, as in the app

type Obj = Record<string, unknown>;
export type Row = Obj & { id: string };
export type Finding = { app: string; rule: string; action: string; detail: string; before?: unknown; after?: unknown };
export type Undo = (before: Obj, after: Obj) => Obj | undefined; // the shell's Undo: the data after it, or undefined when none was offered
export type Tally = { actions: Set<string>; runs: number; lists: number; unexercised: string[] };

const SCREEN = new Set(["view", "ui", "draft", "stats"]);
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const clone = <T>(v: T): T => structuredClone(v);
const json = (v: unknown) => JSON.stringify(v);
const short = (v: unknown) => { const s = json(v) ?? "undefined"; return s.length > 300 ? `${s.slice(0, 300)}…` : s; };
const rowList = (v: unknown): v is Row[] => Array.isArray(v) && v.every((r) => isObj(r) && typeof r.id === "string");
/** The person's lists: the top-level arrays of rows with ids. */
export const listsOf = (d: Obj): [string, Row[]][] => Object.entries(d).filter((e): e is [string, Row[]] => !e[0].startsWith("$") && !SCREEN.has(e[0]) && rowList(e[1]));
const own = (d: Obj) => Object.fromEntries(listsOf(d));

/** Every op of an action, through if/each/call. */
function opsOf(pkg: UtopiaPackage, ops: unknown, loops = true, seen = new Set<string>()): Obj[] {
  if (!Array.isArray(ops)) return [];
  return ops.flatMap((o: Obj) => {
    const called = typeof o.call === "string" && !seen.has(o.call) ? (seen.add(o.call), opsOf(pkg, pkg.utopia.actions?.[o.call], loops, seen)) : [];
    return [o, ...opsOf(pkg, o.then, loops, seen), ...opsOf(pkg, o.else, loops, seen), ...(loops ? opsOf(pkg, o.do, loops, seen) : []), ...called];
  });
}
const listAt = (p: unknown) => (typeof p === "string" && /^\/[^/$]+$/.test(p) ? p.slice(1) : undefined);
const refs = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) v.forEach((x) => refs(x, out));
  else if (isObj(v)) { if (typeof v["@path"] === "string") out.push(v["@path"]); Object.values(v).forEach((x) => refs(x, out)); }
  else if (typeof v === "string") for (const m of v.matchAll(/\$\{(\/[^}]+)\}/g)) out.push(m[1]);
  return out;
};

/** Values no screen may end up showing. */
function broken(d: unknown, at = "", out: string[] = []): string[] {
  if (typeof d === "number") { if (!Number.isFinite(d)) out.push(`${at}=${d}`); }
  else if (typeof d === "string") { if (/^(NaN|Invalid Date|undefined|\[object Object\])$|Invalid Date|\bNaN\b|\[object Object\]/.test(d)) out.push(`${at}=${d.slice(Math.max(0, d.search(/Invalid Date|\bNaN\b|\[object|undefined/) - 30)).slice(0, 80)}`); }
  else if (d && typeof d === "object") for (const [k, v] of Object.entries(d)) if (!k.startsWith("$")) broken(v, `${at}/${k}`, out);
  return out;
}

type Session = { rt: AppRuntime; said: string[]; effects: number; saved: () => Obj };
/** A calendar file with one event no app has. */
const ICS = ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:selftest-1", "DTSTART:20260704T100000Z", "SUMMARY:Selftest picnic", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");

function session(pkg: UtopiaPackage, data: Obj | undefined, file?: string): Session {
  const s = { said: [] as string[], effects: 0 } as Session;
  let last: Obj | undefined;
  s.rt = new AppRuntime(pkg, clone(data) as never, {
    toast: (m) => void s.said.push(m), failed: () => {}, save: (d) => { last = clone(d) as Obj; },
    native: async (kind) => (s.effects++, kind === "pickFile" && file ? { name: "selftest.ics", text: file } : undefined), ask: async () => (s.effects++, ""),
  });
  s.saved = () => last ?? (clone(s.rt.data) as Obj);
  return s;
}

/** The sample rows as they are, one row, none, 200, and rows with very long, emoji and right-to-left text. */
export function datasets(base: Obj, seed: number): [string, Obj][] {
  const lists = listsOf(base);
  if (!lists.length) return [["sample", base]];
  const made = (name: string, f: (rows: Row[]) => Row[]): [string, Obj] => [name, { ...clone(base), ...Object.fromEntries(lists.map(([k, l]) => [k, f(clone(l))])) }];
  const free = (k: string, v: unknown): v is string => typeof v === "string" && /^(name|title|note|notes|text|desc|description|what|item|task|label|person|who)$/i.test(k) && !!v;
  const text = (s: string) => (rows: Row[]) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, free(k, v) ? s : v])) as Row);
  const [salt] = fc.sample(fc.integer({ min: 1, max: 999 }), { seed, numRuns: 1 });
  return [["sample", base], made("empty", () => []), made("one", (l) => l.slice(0, 1)),
    made("200", (l) => (l.length ? Array.from({ length: 200 }, (_, i) => ({ ...clone(l[i % l.length]), id: `r${salt}_${i}` })) : [])),
    made("long", text("Very long words ".repeat(300))), made("emoji", text("🧑‍🚀🎉 é ✈️ 👨‍👩‍👧")), made("rtl", text("مرحبا ‏שלום עולם"))];
}

/** A figure on screen that is a plain count or sum of a list, worked out again from the rows. */
function figure(expr: unknown, data: Obj): number | undefined {
  if (!isObj(expr) || !isObj(expr.args)) return;
  const a = expr.args, path = (v: unknown) => (isObj(v) ? listAt(v["@path"]) : undefined);
  const where = a.where === undefined ? {} : a.where;
  if (!isObj(where) || Object.values(where).some((v) => v !== null && typeof v === "object") || Object.keys(a).some((k) => !["value", "list", "where", "field"].includes(k))) return;
  const key = path(a.list ?? a.value), rows = key ? data[key] : undefined;
  if (!Array.isArray(rows)) return;
  const hit = (rows as Obj[]).filter((r) => Object.entries(where).every(([k, v]) => r[k] === v));
  if (expr["@call"] === "length" && a.where === undefined) return rows.length;
  if (expr["@call"] === "count") return hit.length;
  if (expr["@call"] === "sum" && typeof a.field === "string") return +hit.reduce((n, r) => n + (Number(r[a.field as string]) || 0), 0).toFixed(6);
}

export async function selftest(raw: unknown, seed: number, undo: Undo, tally: Tally): Promise<Finding[]> {
  const out: Finding[] = [];
  let pkg: UtopiaPackage, app = String((raw as { utopia?: { id?: string } }).utopia?.id);
  const bad = (rule: string, action: string, detail: string, before?: unknown, after?: unknown) =>
    void (out.some((f) => f.rule === rule && f.action === action) || out.push({ app, rule, action, detail, ...(before !== undefined && { before: short(before) }), ...(after !== undefined && { after: short(after) }) }));
  try { pkg = parsePackage(raw); app = pkg.utopia.id ?? app; } catch (e) { bad("parse", "open", (e as Error).message.slice(0, 300)); return out; }
  await loadTypes(); // money and date libraries, as an app has them once open
  const actions = pkg.utopia.actions ?? {}, computed = (pkg.utopia.computed ?? {}) as Obj;

  const wrong = (action: string, set: string, s: Session, start: Obj) => {
    const failed = s.rt.failures.filter((f) => !/AI's answer didn't fit/.test(f)); // the stand-in AI answers nothing
    if (failed.length) bad("action-fails", action, `${set}: ${failed[0].slice(0, 200)}`);
    if (s.rt.errors.length) bad("screen-error", action, `${set}: ${s.rt.errors[0].path ?? ""} ${s.rt.errors[0].message.slice(0, 200)}`);
    const was = new Set(broken(start)), now = broken(s.rt.data).filter((x) => !was.has(x));
    if (now.length) bad("bad-value", action, `${set}: ${now.slice(0, 3).join(", ")}`);
    for (const [k, l] of listsOf(start)) {
      const after = (s.rt.data as Obj)[k];
      if (after != null && !Array.isArray(after)) bad("list-lost", action, `${set}: /${k} is no longer a list`, l, after);
      else if (after && rowList(after) && new Set(l.map((r) => r.id)).size === l.length && new Set(after.map((r) => r.id)).size !== after.length) bad("duplicate-id", action, `${set}: /${k}`, l, after);
    }
  };
  const run = async (s: Session, name: string, event: Obj = {}) => { tally.runs++; try { await s.rt.call(name, event); } catch (e) { bad("action-throws", name, (e as Error).message.slice(0, 200)); } };

  // every data set: it opens, its figures are right, and save then reopen keeps it
  let base: Obj;
  try { base = clone(session(pkg, undefined).rt.data) as Obj; } catch (e) { bad("action-throws", "open", (e as Error).message.slice(0, 200)); return out; }
  base = { ...clone(initialData(pkg) as Obj), ...own(base) };
  const sets = datasets(base, seed);
  tally.lists += listsOf(base).length;
  for (const [name, data] of sets) {
    let s: Session;
    try { s = session(pkg, data); } catch (e) { bad("action-throws", "open", `${name}: ${(e as Error).message.slice(0, 200)}`); continue; }
    wrong("open", name, s, data);
    for (const path of Object.keys(computed)) { // worked-out text a screen binds to is not in the saved data
      const v = s.rt.read(path);
      if (typeof v === "string" && broken(v).length) bad("bad-value", path, `${name}: shows ${v.slice(0, 80)}`);
    }
    for (const [path, expr] of Object.entries(computed)) {
      const want = figure(expr, s.rt.data as Obj);
      if (want === undefined) continue;
      const got = s.rt.read(path);
      if (typeof got !== "number" || Math.abs(got - want) > 1e-6) bad("wrong-figure", path, `${name}: shows ${short(got)}, rows give ${want}`);
    }
    const again = session(pkg, JSON.parse(json(s.saved())));
    for (const [k] of listsOf(data)) if (json((again.rt.data as Obj)[k]) !== json((s.rt.data as Obj)[k])) bad("reopen-differs", "open", `${name}: /${k}`, (s.rt.data as Obj)[k], (again.rt.data as Obj)[k]);
  }

  const lists = listsOf(base);
  const where = new Map<string, string>();
  // Only between lists whose rows an action adds or removes: a fixed catalog, a leaderboard or a worked-out copy (fitness programs and rank, spot-saver spots_by_revisit) loses no row to a shared id.
  const written = new Set(Object.values(actions).flatMap((ops) => opsOf(pkg, ops)).flatMap((o) => ["add", "remove"].map((op) => listAt(o[op]))));
  for (const [k, l] of lists.filter(([k]) => written.has(k))) for (const x of l) { const was = where.get(x.id); if (was && was !== k) bad("shared-id", "sample", `id ${x.id} is in /${was} and /${k}`); where.set(x.id, k); }
  const pick = (l: Row[], n = 0) => l[(fc.sample(fc.nat(), { seed: seed + n, numRuns: 1 })[0] + n) % l.length];
  const forms = Object.entries(actions).map(([name, ops]) => ({ name, all: opsOf(pkg, ops) }));
  /** The action that opens a row for editing: takes the event's id into screen state and changes no list. */
  const openers = (key?: string) => forms.filter((f) => f.all.some((o) => listAt(o.set) === undefined && typeof o.set === "string" && refs(o.to ?? o.value).includes("/$event/id")) && !f.all.some((o) => ["add", "remove", "patch", "set"].some((k) => k in o && lists.some(([l]) => listAt(o[k]) === l))))
    .filter((f) => !key || refs(f.all).includes(`/${key}`));
  const event = (row: Row) => ({ ...row, id: row.id, v: false });
  /** What a person types: the form's fields take another row's values (or a value of their kind). */
  const type = (s: Session, names: string[], row: Row | undefined, mark: string) => {
    const paths = new Set(forms.filter((f) => names.includes(f.name)).flatMap((f) => refs(f.all)).filter((p) => /^\/(?!ui\/|view\/|settings\/|\$)[^/]+\/[^/]+/.test(p) && !lists.some(([k]) => p.startsWith(`/${k}/`))));
    for (const p of paths) {
      const field = p.split("/").pop()!, cur = s.rt.read(p), v = row?.[field];
      const next = typeof v === "string" ? (/^\d{4}-|^\d{1,2}:\d\d|^[A-Z]{3}$/.test(v) || !v ? v : // dates, times and currency codes stay what they are
         `${v}${mark}`) : typeof v === "number" ? v + 1 : typeof v === "boolean" ? !v
        : Array.isArray(cur) ? cur : typeof cur === "boolean" ? !cur : typeof cur === "number" ? 5 : /date|^at$|due|day/i.test(field) ? "2026-03-04" : /qty|amount|price|count|num|mins|kcal|hours|cost|pts/i.test(field) ? "5" : `Typed ${field}${mark}`;
      if (dated.has(p)) { s.rt.write(p, dated.get(p)!); continue; }
      s.rt.write(p, Array.isArray(cur) && !Array.isArray(next) ? [next] : next);
    }
    return paths.size;
  };
  // A date control gives a date or nothing: typed words in one are something no person can send.
  const dated = new Map<string, string>(), find = (v: unknown) => { if (isObj(v) && v.component === "DateTimeInput" && isObj(v.value)) dated.set(String(v.value["@path"]), !v.enableTime ? "2026-03-04" : v.enableDate ? "2026-03-04T22:00" : "22:00"); if (v && typeof v === "object") Object.values(v).forEach(find); };
  find((pkg as { messages?: unknown }).messages);
  const others = (a: Row[], b: Row[], but: Set<string>) => json(a.filter((r) => !but.has(r.id))) === json(b.filter((r) => !but.has(r.id)));

  for (const { name, all } of forms) {
    tally.actions.add(`${app}.${name}`);
    const removes = opsOf(pkg, actions[name], false).filter( // a remove inside `each` takes what goes with the row
      (o) => "remove" in o && "id" in o && listAt(o.remove));
    const adds = all.filter((o) => "add" in o && listAt(o.add));
    const edits = all.filter((o) => ["patch", "set", "toggle", "inc"].some((k) => k in o) && "id" in o && lists.some(([k]) => k === listAt(o.patch ?? o.set ?? o.toggle ?? o.inc)));

    // once as a button on a row would send it: nothing throws, breaks a list or writes NaN
    const first = lists[0]?.[1], start = session(pkg, base), from = clone(start.rt.data) as Obj;
    await run(start, name, first?.length ? event(pick(first)) : {});
    wrong(name, "sample", start, from);

    // reading a calendar file with a new event in it adds it: saying it worked is not enough
    const text = json(all);
    if (lists.length && /"pickFile"/.test(text) && /Ics"/.test(text)) {
      const s = session(pkg, base, ICS), before = json(own(s.rt.data as Obj));
      await run(s, name);
      wrong(name, "calendar file", s, base);
      if (json(own(s.rt.data as Obj)) === before) bad("import-adds-nothing", name, `read a calendar file with one new event, said "${s.said.join("; ")}", and no list changed`);
    }

    for (const del of /cancel/i.test(name) ? [] : removes) { // cancel drops only a blank new row
      const key = listAt(del.remove)!, rows = lists.find(([k]) => k === key)?.[1];
      if (!rows?.length) { tally.unexercised.push(`${app}.${name}: no sample row in /${key}`); continue; }
      const row = pick(rows, 1), direct = refs(del.id).some((p) => p.startsWith("/$event/"));
      const opener = direct ? undefined : openers(key)[0] ?? openers()[0];
      const held = !direct && !opener ? refs(del.id)[0] : undefined; // the open row is picked by the screen itself (a list or a map bound to /sel)
      if (!direct && !opener && !held) { tally.unexercised.push(`${app}.${name}: no way found to open a row of /${key}`); continue; }
      const gone: string[] = [];
      for (const tamper of direct ? [false] : [false, true]) {
        const s = session(pkg, base);
        if (opener) await run(s, opener.name, event(row));
        if (held) s.rt.write(held, row.id);
        if (tamper && !type(s, [name, ...openers(key).map((o) => o.name), ...forms.map((f) => f.name)], rows.find((r) => r.id !== row.id), "")) continue;
        const before = clone(own(s.rt.data as Obj)), said = s.said.length;
        await run(s, name, direct ? event(row) : {});
        const after = own(s.rt.data as Obj);
        if ((after[key] ?? []).some((r) => r.id === row.id)) {
          if (s.said.length === said && !s.effects && json(after) === json(before)) bad("delete-does-nothing", name, `/${key} still has the row, and nothing is said`, row);
          else tally.unexercised.push(`${app}.${name}: delete refused or asks first`);
          continue;
        }
        const lost = Object.entries(before).flatMap(([k, l]) => l.filter((r) => !(after[k] ?? []).some((x) => x.id === r.id)).map((r) => [k, r] as const));
        gone.push(json(lost.map(([k, r]) => `${k}:${r.id}`).sort()));
        const marks = [row.id, row.name, row.title, row.value, row.label].filter((v) => typeof v === "string" && v); // a group is pointed at by its value or label
        const stray = lost.filter(([k, r]) => (k === key ? r.id !== row.id : !Object.values(r).some((v) => marks.includes(v as string))));
        const rebuilt = adds.some((o) => listAt(o.add) === key); // a save that writes a form's rows afresh
        if (rebuilt) continue;
        if (stray.length && removes.length === 1) bad("delete-takes-more", name, `deleting one /${key} row also removed ${stray.length} unrelated row(s)`, stray.map(([k, r]) => ({ list: k, row: r })).slice(0, 2), { deleted: row });
        if (!others(before[key], after[key], new Set([row.id]))) bad("delete-changes-others", name, `/${key}: other rows changed or moved`, before[key], after[key]);
        if (!tamper) {
          const back = undo(clone(before), clone(after));
          if (!back) bad("no-undo", name, `/${key}: no Undo offered`, row);
          else for (const [k, l] of Object.entries(before)) if (json((back[k] as Row[] | undefined)?.filter((r) => l.some((b) => b.id === r.id))) !== json(l)) // a log line the delete wrote may stay
             bad("undo-differs", name, `/${k}`, l, back[k]);
        }
      }
      if (gone.length === 2 && gone[0] !== gone[1]) bad("delete-follows-form", name, `/${key}: what Delete removes depends on what is typed in the form`, gone[0], gone[1]);
    }

    // add twice in the same moment
    if (adds.length && !removes.length && !adds.some((o) => isObj(o.item) && "@call" in o.item)) { // a computed row (a game move) comes from the game's state, not a form
      const key = listAt(adds[0].add)!, sample = lists.find(([k]) => k === key)?.[1];
      const s = session(pkg, base), blank = forms.find((f) => /^(new|add_new|open_add|compose)$/.test(f.name));
      const counts: number[] = [], before = clone(own(s.rt.data as Obj))[key] ?? [];
      for (let i = 0; i < 2; i++) {
        if (blank && blank.name !== name) await run(s, blank.name);
        type(s, [name], sample?.length ? pick(sample, 2) : undefined, ` ${i + 2}`);
        const n = (own(s.rt.data as Obj)[key] ?? []).length, said = s.said.length;
        await run(s, name, sample?.length ? { ...pick(sample, 2), id: "" } : {});
        counts.push((own(s.rt.data as Obj)[key] ?? []).length - n);
        if (!counts[i] && s.said.length === said && !s.effects && json(own(s.rt.data as Obj)[key]) === json(before)) tally.unexercised.push(`${app}.${name}: added nothing, said nothing`);
      }
      wrong(name, "add twice", s, base);
      const after = own(s.rt.data as Obj)[key] ?? [];
      if (counts[0] === 1 && counts[1] > 1) bad("add-count", name, `/${key}: the second add made ${counts[1]} rows`, before, after);
      if (counts[0] === 1 && !others(before, after, new Set(after.filter((r) => !before.some((b) => b.id === r.id)).map((r) => r.id)))) bad("add-changes-others", name, `/${key}`, before, after);
      if (!counts[0]) tally.unexercised.push(`${app}.${name}: could not add (needs other input)`);
    }

    // edit changes one row only
    for (const op of all.some((o) => "each" in o) ? [] : edits.slice(0, 2)) { // an action over every row is meant to
      const key = listAt(op.patch ?? op.set ?? op.toggle ?? op.inc)!, rows = lists.find(([k]) => k === key)![1];
      if (rows.length < 2) continue;
      const row = pick(rows, 3), direct = refs(op.id).some((p) => p.startsWith("/$event/")), opener = direct ? undefined : openers(key)[0] ?? openers()[0];
      if (!direct && !opener) { tally.unexercised.push(`${app}.${name}: no way found to open a row of /${key}`); continue; }
      const s = session(pkg, base);
      if (opener) { await run(s, opener.name, event(row)); type(s, [name], rows.find((r) => r.id !== row.id), " edited"); }
      const before = clone(own(s.rt.data as Obj));
      await run(s, name, direct ? event(row) : {});
      wrong(name, "edit", s, base);
      const after = own(s.rt.data as Obj)[key] ?? [];
      if (!removes.length && !adds.length && (after.length !== before[key].length || !others(before[key], after, new Set([row.id])))) bad("edit-changes-others", name, `/${key}: editing ${row.id}`, before[key], after);
    }

    if (/^cancel$/i.test(name)) for (const [key, rows] of lists) {
      const opener = openers(key)[0];
      if (!opener || !rows.length) continue;
      const s = session(pkg, base);
      await run(s, opener.name, event(pick(rows, 4)));
      type(s, forms.map((f) => f.name), rows[rows.length - 1], " cancelled");
      const before = json(own(s.rt.data as Obj));
      await run(s, name);
      if (json(own(s.rt.data as Obj)) !== before) bad("cancel-changes", name, `/${key}`, JSON.parse(before), own(s.rt.data as Obj));
      break;
    }
  }
  return out;
}
