// Changes found in your storage that nobody vouches for: under a key that a removal ended, or with no seal (ADR 0168). They are kept here, out of the
// library, until a person takes or drops them. Sync goes on meanwhile, nothing expires, and what one of your own devices sends again under today's key leaves by itself.
import { getHlcFunctions, type MergeableStore } from "tinybase";
import * as crdt from "@utopia/runtime/session/crdt";
import { clashKeys, isLocked, isSealed, isShut, opensWith } from "./applock";
import { boxOf } from "./clashseal";
import { shaHex } from "@utopia/util/hash";
import { parseJson, tryParse } from "@utopia/util/json";
import { moment, UserError, w } from "@utopia/util/say";
import { ls, readJson, writeJson } from "@utopia/util/store";
import { SORT } from "./devicesync";
import { utf8ToBytes } from "@noble/hashes/utils.js";

type Json = unknown;
type Cell = [value: string | null, stamp: string];
type Tables = Record<string, [Record<string, [Record<string, Cell>]>]>;
/** `name`: what the content claims made these ("" when it names nothing). `cells` by [table, row, cell]. */
type Group = { name: string; at: number; cells: Record<string, Cell>; /** from a round that never finished (folder.ts) */ half?: true; /** the stamp id of its author, for what a device brought from under an earlier sync code (startOver.ts): two devices can have one name */ came?: string };
/** There while a device starts from the place of a new sync code (startOver.ts): what it typed itself, until that is done. */
export const MIDWAY = "utopia:startOverOwn";
type Held = { groups: Group[]; dropped: string[] };
const DATA = '["data"]', AT = "utopia:heldChanges", [, , , decode] = getHlcFunctions();
const tables = (c: Json): Tables => (c as [[Tables]] | undefined)?.[0]?.[0] ?? {};
const kept = () => readJson<Held>(AT, { groups: [], dropped: [] });
/** The app a cell is about, "" for none. */
const appOf = (key: string, cells: Group["cells"]): string => {
  const [t, r, k] = parseJson(key) as [string, string, string], [field, id] = t === "k" ? ["data", cells[JSON.stringify([t, r, "a"])]?.[0]] : tryParse<Json[]>(r, []);
  return field === "data" && !(t === "k" && k === "a") ? String(id ?? k.split("\0")[0]) : "";
};
const eachText = (h: Held, f: (app: string, v: string) => string | undefined): Held => ({ ...h, groups: h.groups.map((g) => ({ ...g, cells: Object.fromEntries(Object.entries(g.cells).map(([key, [v, at]]) => [key, [(v && f(appOf(key, g.cells), v)) || v, at] satisfies Cell])) })) });
/** A locked app's texts lie here sealed under its key, as its questions do in the store's file (ADR 0143); one no key here opens is given as it lies. */
const read = (keys = clashKeys()) => eachText(kept(), (app, v) => { const b = boxOf(v); return b ? keys.open(app, b) : v; });
/** Also where something lies readable of an app whose lock was turned on since. */
const saveNews = (h: Held, before: string) => { if (JSON.stringify(h) !== before || kept().groups.some((g) => Object.entries(g.cells).some(([key, [v]]) => v && !boxOf(v) && isLocked(appOf(key, g.cells))))) save(h); };
const save = (h: Held, keys = clashKeys()) => { if (!writeJson(AT, eachText(h, (app, v) => { const b = app && !boxOf(v) && keys.seal(app, v); return b ? JSON.stringify({ $clash: 1, ...b }) : v; }))) throw new UserError("Couldn't keep a copy on this device"); };
const jsonHash = (v: Json) => shaHex(utf8ToBytes(JSON.stringify(v)), 16);
const idOf = (g: Group) => jsonHash([g.name, g.cells]); // names what was shown: a choice never covers changes that came in since
const clean = (v: Json) => [...String(v ?? "").replace(/[\s\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim()].slice(0, 40).join("");

/** Library cells and kept conflicts. Never the floors and device rows: a planted one would delete cells here, or claim that an edit was seen. */
function* each(c: Json): Generator<[key: string, cell: Cell, who: string]> {
  for (const t of ["j", "k"]) for (const [r, row] of Object.entries(tables(c)[t]?.[0] ?? {})) for (const [k, x] of Object.entries(row?.[0] ?? {})) {
    const [v, stamp] = Array.isArray(x) ? x : [];
    if (typeof stamp !== "string" || !/^[\w-]{16}$/.test(stamp) || (t === "j" && !Array.isArray(tryParse<Json>(r, null))) || !(v === null || (typeof v === "string" && (t === "k" || tryParse<Json>(v, undefined) !== undefined)))) continue; // from a file anyone with the login can write
    yield [JSON.stringify([t, r, k]), [v, stamp], decode(stamp)[2]];
  }
}
/** Nothing new here: the same value, an old seed beside a value or an empty one, or made no later than the last thing this device has from its author (`came`: not that one, as its author starts from the new place and never sends it again; nor, for `typed`, a seed that is somebody's text, or all of a locked app). */
function known(mine: Tables, key: string, [v, stamp]: Cell, came = false, typed?: ReturnType<typeof crdt.typedIn>) {
  const [t, r, k] = parseJson(key) as [string, string, string], was = mine[t]?.[0][r]?.[0][k], [ms, , who] = decode(stamp);
  const seed = () => v === "{}" || (!!was && !(was[0] != null && typed?.(r, k, v)));
  return (was?.[0] ?? null) === v || (ms <= 1 && seed()) || (!came && String(mine.d?.[0][who]?.[0].t?.[0] ?? "") >= stamp);
}

const groupOf = (h: Held, name: string, half: boolean, came: string | undefined) => h.groups.find((x) => x.name === name && !!x.half === half && x.came === came) ?? h.groups[h.groups.push({ name, at: Date.now(), cells: {}, ...(half && { half }), ...(came !== undefined && { came }) }) - 1]!;
/**
 * Keeps what `store` lacks of content nobody vouches for (`content`: the merge's file) and of readable files that differ from what the folder held
 * (`was` → `now`, as snapshots). Throws when it can't be kept, so that the round ends before anything there is written over.
 */
export function keepBack(store: MergeableStore, content: Json, was: Json = {}, now: Json = was, how: "" | "half" | "came" = "") {
  const all = store.getMergeableContent(), mine = tables(all), text = crdt.typedIn(all, content as crdt.Content | undefined), typed = (came: boolean): typeof text => (came ? text : (r, k, v) => r === DATA && text(r, k, v)), h = read(), before = JSON.stringify(h), files = crdt.load();
  crdt.edit(files, was, now);
  const names = tables(content).d?.[0] ?? {}, theirs = [...each(content)].map(([key, cell, who]) => [key, cell, clean(names[who]?.[0]?.n?.[0]), who] as const);
  const said = new Set(theirs.map(([key, [v]]) => key + v)); // a readable file repeats what the content says
  for (const [key, cell, name, who] of [...theirs, ...[...each(files.getMergeableContent())].filter(([key, [v]]) => !said.has(key + v)).map(([key, cell]) => [key, cell, "", ""] as const)]) {
    if (known(mine, key, cell, false, typed(how === "came")) || h.dropped.includes(jsonHash([key, cell[0]]))) continue;
    const g = groupOf(h, name, how === "half", how === "came" ? who : undefined), had = g.cells[key];
    if (!had || (had[0] !== cell[0] && had[1] < cell[1])) g.cells[key] = cell;
  }
  for (const g of h.groups) g.cells = Object.fromEntries(Object.entries(g.cells).filter(([key, cell]) => !known(mine, key, cell, g.came !== undefined, typed(g.came !== undefined))));
  h.groups = h.groups.filter((g) => Object.keys(g.cells).length);
  saveNews(h, before);
}

/** After any round: what the library has by now, whichever way it came, is no longer held. */
export const tidyHeld = (store: MergeableStore) => { if (read().groups.length) keepBack(store, undefined); };
const STEP = 360_000, WAIT = 600_000;
type Wait = [sum: string, last: number, ms: number];
/** The wait after another look at `now`. One look adds six minutes at most, and a clock put back adds none: a clock that jumps can't end the wait, nor make it longer. */
export const waitStep = (was: Wait | undefined, sum: string, now: number): Wait => (was?.[0] === sum ? [sum, now, was[2] + Math.min(Math.max(now - was[1], 0), STEP)] : [sum, now, 0]);
/** Whether a file that isn't what the index names has been the same for ten minutes of looking: until then it may be an upload whose index is still to come. */
export function waited(n: string, sum: string, now = Date.now()) {
  const all = readJson<Record<string, Wait>>("utopia:heldWait", {}), next = waitStep(all[n], sum, now);
  writeJson("utopia:heldWait", { ...all, [n]: next });
  return next[2] > WAIT;
}
type Wrote = { index: string; files: Record<string, string> };
/** The files a round of this device's wrote over `index` and broke off before a new one: read again, they are no news here. Noted before each write, and only by a round with nothing in it from a file. */
export const wroteOver = (index: string | undefined) => { const x = readJson<Wrote | null>("utopia:heldWrote", null), at = jsonHash(index ?? ""); return x?.index === at ? x : { index: at, files: {} }; };
export function noteWrote(index: string | undefined, n: string, sum: string) {
  const x = wroteOver(index);
  try { writeJson("utopia:heldWrote", { ...x, files: { ...x.files, [n]: sum } }); } catch { /* storage full: the file is asked about */ }
}

export const heldGroups = () => read().groups.map((g) => ({ id: idOf(g), name: g.name, half: g.half, came: g.came, at: g.at, n: Object.keys(g.cells).length }));
const find = (id: string) => {
  const g = read().groups.find((x) => idOf(x) === id);
  if (!g) throw new UserError("These changes are different now. Look again before you choose.");
  return g;
};
/** Where each change goes and what it says; `value` null for a deletion, undefined for one that is locked. */
export const lookInside = (id: string): { path: string[]; value: string | null | undefined }[] => {
  const { cells } = find(id); // once: each look reads, opens and hashes all that is held
  return Object.entries(cells).map(([key, [v]]) => {
    const [t, r, k] = parseJson(key) as [string, string, string], app = appOf(key, cells), x = (v && boxOf(v)) || isShut(app) ? { $sealed: 1 } : v === null ? null : t === "k" ? v : (parseJson(v) as Json);
    return { path: t === "k" ? [] : [...(parseJson(r) as Json[]).slice(1).flat().map(String), k.replace("\0o", "")].filter(Boolean), value: x === null || typeof x === "string" ? x : (x as { $sealed?: Json }).$sealed ? undefined : JSON.stringify(x) };
  });
};
const forget = (id: string, drop: boolean) => {
  const g = find(id), h = read();
  save({ groups: h.groups.filter((x) => idOf(x) !== id), dropped: drop ? [...h.dropped, ...Object.entries(g.cells).map(([key, [v]]) => jsonHash([key, v]))] : h.dropped });
};
/** `into` merges what it is given into the library as any sync does (a clash with an edit here is shown as a conflict); only then does the group go. */
export function takeHeld(id: string, into: (theirs: Json) => void) {
  if ([SORT, MIDWAY].every((k) => ls().getItem(k))) throw new UserError("This device has a new sync code and hasn't started from the new place yet. Your changes stay here. Tap Sync now"); // taken now, what the stopped try had put away would count as removed
  const out: Tables = {}, its = Object.entries(find(id).cells);
  const row = (r: string) => Object.fromEntries(its.flatMap(([key, [v]]) => { const [t, at, k] = parseJson(key) as [string, string, string]; return t === "j" && at === r && v !== null ? [[k, parseJson(v)]] : []; })), locks = row('["locks"]');
  if (its.some(([, [v]]) => boxOf(v)) || Object.entries(row(DATA)).some(([app, v]) => isSealed(v) && !opensWith(app, v, locks))) throw new UserError("This app is locked, and this device doesn't have its key. Don't remove the app: your entries may still be on this device."); // as they lie they would go in as the texts themselves: the group waits for the key
  for (const [key, cell] of its) { const [t, r, k] = parseJson(key) as [string, string, string]; ((out[t] ??= [{}])[0][r] ??= [{}])[0][k] = cell; }
  into({ crdt: [[out], [{}], 1] });
  forget(id, false);
}
/** Remembered by content, so that the same file isn't asked about twice. */
export const dropHeld = (id: string) => forget(id, true);

/** The groups as Settings › Devices shows them: a list of one when there are any. */
export function heldView() {
  const groups = heldGroups().map((g) => ({ id: g.id, line: `${g.half ? w("From an upload that was never finished") : g.name ? w("Says it is from “{name}”", { name: g.name }) : w("Doesn't say which device it is from")} · ${w("changes: {n}", { n: g.n })} · ${moment(g.at)}` }));
  const all = heldGroups(), about = [all.some((g) => g.came !== undefined) && w("Your other devices don't have these changes. They were on this one before it took the new sync code, and it can't tell whether you made them or the lost device did. Take what is yours."), all.some((g) => !g.half && g.came === undefined) && w("Your storage has changes sealed with a key that ended when you removed a device, or not sealed at all. The removed device may have written them, or one of yours that hasn't caught up. The name is only what the file claims. Sync goes on, and these wait here until you choose."), all.some((g) => g.half) && w("An upload from one of your devices stopped before it was finished. What was complete is in your library. What the folder has beyond that waits here until you choose.")];
  return groups.length ? [{ about: about.filter(Boolean).join("\n\n"), groups }] : [];
}
/** The apps held changes are about; `shut`: only those whose lock is on, or that wait sealed. */
export const heldApps = (shut?: boolean) => [...new Set(heldGroups().flatMap(({ id }) => { const { cells } = find(id); return Object.entries(cells).flatMap(([key, [v]]) => { const app = appOf(key, cells); return app && (!shut || isLocked(app) || isSealed(tryParse<Json>(v ?? "", null))) ? [app] : []; }); }))];
/** For a page a person looks at before Devices: what waits there, and where. "" when nothing does. */
export const heldText = () => heldView().map((x) => `${x.about}\n\n${w("Settings › Devices says what is left to do.")}`).join("");
/** Look inside, take, drop, for the screen. */
export const heldOps = (lib: { get(id: string): { name: string } | null; nearTake(x: Json): void; syncSoon(): void }) => {
  let sure = ""; // the group a first tap on Drop named
  return {
    inside(id: string) {
      if (!heldGroups().some((g) => g.id === id)) return [];
      const lines = lookInside(id).map(({ path: [app = "", ...rest], value }) => ({ line: `${app ? [lib.get(app)?.name ?? app, ...rest].join(" › ") : w("Conflicts")}: ${value === undefined ? w("Locked") : value === null ? w("deleted it") : [...value].slice(0, 200).join("")}` }));
      return lines.length > 200 ? [...lines.slice(0, 200), { line: `+ ${lines.length - 200}` }] : lines;
    },
    take(id: string) { takeHeld(id, (x) => lib.nearTake(x)); lib.syncSoon(); return w("✓ Taken. Where you changed the same thing, both versions are under Conflicts."); },
    drop(id: string) {
      if (sure !== id) return (sure = id), w("Dropped changes can't be brought back. Tap Drop again to go on.");
      dropHeld(id);
      return w("✓ Dropped");
    },
  };
};
