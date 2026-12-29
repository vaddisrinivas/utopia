import { banner, lazyApp } from "./kit";
import { router } from "expo-router";
import { Dimensions } from "react-native";
import { library } from "@utopia/device/device";
import { isShut } from "@utopia/sync/applock";
import { heldApps, heldText } from "@utopia/sync/hold";
import { byRecord, compare, draft, fieldOf, marked, propose, recordOf, shown, value, type Field } from "@utopia/sync/conflicts";
import type { Conflict } from "@utopia/runtime/session/crdt";
import { ops, provide, system } from "../capabilities";
import { locale } from "../strings";
import { w } from "../strings/localize";
const app = lazyApp("conflicts");
const one = lazyApp("conflict");

/** Who made a version and when: the device's name (the one that made it) and the time. */
const NAMES: Record<string, () => string> = { backup: () => w("A backup"), here: () => w("This device"), else: () => w("Somebody else") };
const who = (name: string | undefined, at: number | undefined, gone?: boolean) => `${(name && NAMES[name]?.()) || name || w("Another device")} · ${at && at > 864e5 ? new Date(at).toLocaleString(locale()) : w("some time ago")}${gone ? ` · ${w("deleted it")}` : ""}`;
/** Both versions' makers, the one in use first. A question about what was typed here and never sent (crdt.ts `offered`) knows no device and no time: it is yours, against what the others have. */
const makers = (c: Conflict): [keep: string, other: string] => {
  if (c.by || c.at > 864e5 || !c.keepAt || c.keepAt > 864e5) return [who(c.keepBy, c.keepAt, c.keepGone), who(c.by, c.at, c.gone)];
  const no = (gone?: boolean) => (gone ? ` · ${w("deleted it")}` : "");
  return [c.keepBy === "else" ? NAMES.else!() + no(c.keepGone) : w("In use now"), w("You") + no(c.gone)];
};
const appName = (c: Conflict) => library.get(c.app)?.name ?? (c.app === "utopia" ? w("Home folders") : c.app);
const open = () => library.conflicts().filter((c) => !c.done);
/** The path's parts, a list's entry named by its title rather than its id (one deleted here, by the title its question holds). */
function pathOf(c: Conflict) {
  let at: unknown = isShut(c.app) ? undefined : library.data(c.app);
  const title = (r: Record<string, unknown> | undefined) => [r?.title, r?.name, r?.text].find((v): v is string => typeof v === "string" && !!v.trim());
  return c.path.split("/").map((part, i) => {
    if (!i) return part;
    if (!Array.isArray(at)) { at = (at as Record<string, unknown> | undefined)?.[part]; return part; }
    at = at.find((r) => String(r?.id) === part);
    const held = () => library.conflicts().filter((x) => recordOf(x) === recordOf(c) && x.cell).map((x) => ({ [x.cell!]: x.keep ?? x.other }));
    return title(at as Record<string, unknown> | undefined) ?? title(Object.assign({}, ...held())) ?? part;
  });
}
const find = (id: string | undefined) => { const c = open().find((x) => x.id === id); return c && library.asked(c); };
/** The other open fields of `c`'s record that a person can choose between. */
const others = (c: Conflict) => shown([c, ...open().filter((x) => recordOf(x) === recordOf(c))]).filter((x) => x.id !== c.id && x.cell !== "id");

/** `/conflicts` (all) or `/conflicts?app=…`: what is still to settle, and what was settled lately (each with Undo). */
provide("conflicts", "What is still to settle between devices, and what was settled lately; /conflicts?app=<id> narrows to one app", (p = {}) => {
  const mine = (c: Conflict) => !p.app || c.app === p.app, list = open().filter(mine), held = !p.app || heldApps().includes(p.app) ? heldText() : "";
  const done = library.conflicts().filter((c) => c.done && mine(c)).sort((a, b) => b.done!.at - a.done!.at).slice(0, 10);
  return {
    empty: list.length || held ? [] : [{}],
    waits: held ? [{ text: held }] : [],
    open: byRecord(list).map(([c, ...more]) => ({ id: c.id ?? "", title: `${appName(c)} · ${(more.length || c.row !== undefined ? pathOf(c).slice(1, -1) : pathOf(c).slice(1)).join(" › ") || c.path}`, sub: more.length ? w("{n} fields differ: {names}", { n: more.length + 1, names: [c, ...more].map(fieldOf).join(", ") }) : w("{a} against {b}", { a: makers(c)[0], b: makers(c)[1] }), label: w("Compare and choose: {name}", { name: appName(c) }) })),
    anyDone: done.length ? [{}] : [],
    done: done.map((c) => ({ id: c.id ?? "", text: `${appName(c)} · ${pathOf(c).join("/")} · ${c.done!.pick === "merge" ? w("combined") : c.done!.pick === "keep" ? w("kept the newer") : w("kept the other")}`, label: w("Undo: {name}", { name: appName(c) }) })),
  };
});
ops("conflicts", {
  review: ["Open the comparison of one conflict", "id:string", (a) => router.push({ pathname: "/conflict", params: { id: String(a.id) } })],
  undo: ["Take back a settled conflict; returns an error line if it cannot", "id:string", (a) => {
    try { library.settle(String(a.id), "undo"); } catch (e) { return banner(e); }
    return [];
  }, "array"],
});
export const conflicts = system("conflicts", app);

const marks = (f: Field) => { const [keep, other] = marked(f.keep, f.other, w("(nothing)")); return { label: f.label, keep, other }; };
/** Back to the list, also when this page is the first (reloaded, or opened from a link): there is nothing behind it then. */
const leave = () => (router.canGoBack() ? router.back() : router.replace("/conflicts"));
/** After settling `c`: the next open field of the same record, else back to the list. */
const next = (c: Conflict | undefined) => {
  const more = c && others(c)[0];
  if (more) router.replace({ pathname: "/conflict", params: { id: more.id! } });
  else leave();
};
/** A deleted entry is one question: all of it is shown, and what can't come back whole isn't offered. */
function asEntry<V extends { head: { text: string }[] }>(c: Conflict, wide: boolean, all: V) {
  if (!c.entry) return all;
  const fields = [c, ...others(c)].flatMap((x) => compare(x).fields.map((f) => marks({ ...f, label: f.label || fieldOf(x) })));
  const view = { ...all, fwide: wide ? fields : [], fnarrow: wide ? [] : fields, more: [] };
  if (c.entry !== "part") return view;
  return { ...view, head: [...all.head, { text: w("Part of this entry is no longer stored, so it can't be brought back whole. The question stays open.") }], take: [], actions: [], canAsk: [] };
}
/** `/conflict?id=…`: the two versions of one record, field by field, and the ways to settle it. */
provide("conflict", "The two versions of one conflicting record, field by field, and the ways to settle it; /conflict?id=<id>", (p = {}) => {
  const c = find(p.id);
  if (!c) return { missing: [{}], head: [], locked: [], same: [], vwide: [], vnarrow: [], pick: [], take: [], more: [], fwide: [], fnarrow: [], actions: [], canAsk: [] };
  const v = compare(c), wide = Dimensions.get("window").width >= 720, fields = v.fields.map(marks), ok = !v.locked;
  const [keepWho, otherWho] = makers(c), pick = ok ? [{ keepLabel: w("Keep this one: {who}", { who: keepWho }), otherLabel: w("Keep that one: {who}", { who: otherWho }) }] : [];
  const view = {
    missing: [], head: [{ text: `${appName(c)} · ${pathOf(c).join("/")}` }], locked: v.locked ? [{}] : [], same: v.same ? [{}] : [],
    keepWho, otherWho,
    vwide: ok && wide ? [{}] : [], vnarrow: ok && !wide ? [{}] : [], pick, take: pick,
    fwide: wide ? fields : [], fnarrow: wide ? [] : fields,
    more: others(c).length ? [{ text: w("{n} more fields of this record differ: {names}", { n: others(c).length, names: others(c).map(fieldOf).join(", ") }) }] : [],
    actions: ok && !v.same ? [{}] : [], canAsk: ok && !v.same ? [{}] : [],
  };
  return asEntry(c, wide, view);
});
ops("conflict", {
  pick: ["Settle the open conflict by keeping one version, then go back", "pick:string", (a, p = {}) => {
    const c = find(p.id);
    try {
      library.settle(String(p.id), a.pick as "keep" | "other");
    } catch (e) { return banner(e); }
    next(c);
    return [];
  }, "array"],
  pickAll: ["Settle every open field of this record by keeping one side (each is its own undoable settlement), then go back", "pick:string", (a, p = {}) => {
    const c = find(p.id);
    try {
      for (const x of open().filter((x) => c && recordOf(x) === recordOf(c))) if (find(x.id)) library.settle(x.id!, a.pick as "keep" | "other");
    } catch (e) { return banner(e); }
    leave();
    return [];
  }, "array"],
  combine: ["Settle it with the merged text, then go back", "text:string", (a, p = {}) => {
    const c = find(p.id);
    try {
      if (!c) throw new Error(w("That one is settled already."));
      library.settle(c.id!, "merge", value(c, String(a.text || draft(c))));
    } catch (e) { return banner(e); }
    next(c);
    return [];
  }, "array"],
  edit: ["The merge box's text as typed", "text:string", (a) => String(a.text), "string"],
  start: ["The merge box filled from both versions", "", (_a, p = {}) => { const c = find(p.id); return c ? draft(c) : ""; }, "string"],
  ask: ["Ask the AI to propose a merge", "", async (_a, p = {}) => {
    const c = find(p.id);
    try {
      if (!c) throw new Error(w("That one is settled already."));
      const text = await propose(c), [shown] = marked(text, draft(c), w("(nothing)"));
      return [{ shown, text, can: [{ text }] }];
    } catch (e) { return [{ shown: (e as Error).message, text: "", can: [] }]; }
  }, "array"],
});
export const conflict = system("conflict", one);
