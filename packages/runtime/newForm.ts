import { leftOn } from "@utopia/util/left";
import type { UtopiaPackage } from "./package";

type Op = Record<string, unknown>;
const call = (name: string, args: Op) => ({ "@call": name, args }), at = (path: unknown) => ({ "@path": path });
const empty = (path: unknown) => call("isEmpty", { value: at(path) });
/** Ops that do more than fill a form: an action with one is no "+" button. */
const DOES = /"(native|ask|script)":|"(add|patch|remove|inc|toggle)":"\/(?!ui\/|draft\b)/;
/**
 * Ops that open `screen` as its address does. A form gets the starting values its "+" button gives (today, who paid), only into fields still
 * empty and only while the app is where that button leaves it: what was typed before a reload stays. With a row being edited: an app left in the
 * middle of that edit (`left`: its screens then) goes back to it; else the form was left with Back, and "+" clears it, so Save never writes over
 * the old row. While the app's open row is locked (a note's lock) only a new form opens, never the row: its Unlock is on the app's own screens.
 */
export function openForm(p: UtopiaPackage, screen: string, left = leftOn(p.utopia.id)): Op[] {
  const locks = Object.entries(p.utopia.lists ?? {}).filter(([, s]) => "locked" in s).map(([k]) => call("count", { list: at(`/${k}`), where: { id: at("/ui/open"), locked: true } }));
  const unless = (then: Op[], ops: Op[]) => (locks.length ? [{ if: call("and", { values: [call("not", { value: empty("/ui/open") }), call("or", { values: locks })] }), then, else: ops }] : ops);
  const { new: plus, ...others } = (p.utopia.actions ?? {}) as Record<string, Op[]>, actions = [plus, ...Object.values(others)].filter(Array.isArray);
  /** The screens where the row named at `mark` is edited. */
  const editsAt = (mark: string) => actions.flatMap((a) => (JSON.stringify(a).includes(`{"set":"${mark}","to":{`) ? [...JSON.stringify(a).matchAll(/"go":"([^"]+)"/g)].map((m) => m[1]) : []));
  for (const ops of actions) {
    const text = JSON.stringify(ops), called = [...text.matchAll(/"call":"([^"]+)"/g)].map((m) => p.utopia.actions?.[m[1]]);
    if (ops.at(-1)?.go !== screen || DOES.test(text + JSON.stringify(called)) || (ops !== plus && /\/\$event\/(?!item)/.test(text))) continue; // another button's own row or choice
    const sets = ops.filter((o) => "set" in o), fresh = sets.filter((o) => !String(o.set).startsWith("/draft/")), fill = sets.filter((o) => String(o.set).startsWith("/draft/"));
    const marks = fresh.filter((o) => o.to === "" && editsAt(String(o.set)).length).map((o) => String(o.set));
    if (!fill.length && !marks.length) continue;
    const here = [...(fresh.some((o) => String(o.set).startsWith("/ui/editing")) ? [] : [{ set: "/ui/editing", to: "" }]), ...fresh].map((o) => (o.to === "" || o.to === null ? empty(o.set) : call("eq", { a: at(o.set), b: o.to })));
    const then = fill.map((o) => ({ if: empty(o.set), then: [{ set: o.set, to: o.to }] }));
    const plain = [...(then.length ? [{ if: call("and", { values: here }), then }] : []), { go: screen }];
    return unless(ops, marks.reduceRight<Op[]>((rest, m) => { const edit = left.findLast((s) => editsAt(m).includes(s)); return [{ if: empty(m), then: rest, else: edit ? [{ go: edit }] : ops }]; }, plain));
  }
  return unless([], [{ go: screen }]);
}
