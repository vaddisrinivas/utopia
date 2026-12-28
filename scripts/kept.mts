// The kept apps (ADR 0187): packages/device/curated.json names the apps Discover puts first and the tests walk, each with its reason. The other apps stay and still update, but no test walks them.
// Every family and every part of Utopia (component, function, op, native op, `utopia` key, grant, connector, trigger, device…) that any app uses is used by a kept one.
//   tsx scripts/kept.mts   prints what only one app uses and what no kept app covers; test/kept.test.ts fails on the latter
import { familyOf } from "@utopia/device/families";
import { CAPABILITIES } from "@utopia/runtime/package";
import { KEPT, catalogV2 } from "./lib/catalog";

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? (v as J) : {}), list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** What a spec 2 app file uses of Utopia, as `kind:name`, and the families it is of (`family:` by what it is for, `template:` by what makes it). Its own tests and its own functions and actions don't count. */
export function featuresOf(app: object): Set<string> {
  const { tests: _t, ...a } = app as J, u = obj(a.utopia), p = obj(u.permissions), out = new Set<string>();
  const add = (kind: string, ...names: unknown[]) => names.forEach((n) => out.add(`${kind}:${String(n)}`)), known = (kind: string, n: unknown) => CAPABILITIES.has(`${kind}:${String(n)}`) && add(kind, n);
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    const o = obj(x);
    known("component", o.component); known("function", o["@call"] ?? o.call);
    if (typeof o.op === "string") add("op", o.op);
    if (o.op === "native") add("native", o.name);
    Object.values(o).forEach(walk);
  };
  walk(a); add("key", ...Object.keys(u).filter((k) => !k.startsWith("x-") && k !== "replaces")); // `replaces` names the ids an app took over: nothing it does
  add("permission", ...Object.keys(p)); add("grant", ...list(p.grants).map((g) => obj(g).name ?? g)); add("connector", ...list(p.connectors).map((c) => obj(c).id));
  add("trigger", ...Object.keys(obj(u.triggers))); add("contributes", ...Object.keys(obj(u.contributes))); add("targets", ...Object.keys(obj(u.targets))); add("device", ...list(obj(u.targets).devices));
  add("widget", ...[...list(u.widget), ...list(obj(u.contributes).widget)].map((w) => obj(w).kind ?? "value")); add("session", ...["mode", "kind"].map((k) => obj(u.session)[k]).filter(Boolean));
  add("family", familyOf(a as never).id); add("template", obj(u["x-utopia-generated"]).family ?? "by hand");
  return out;
}
/** Every feature with the apps that use it. */
export const users = (apps: { utopia: { id: string } }[]): Map<string, string[]> => {
  const of = apps.map((a) => ({ id: a.utopia.id, uses: featuresOf(a) }));
  return new Map([...new Set(of.flatMap((a) => [...a.uses]))].map((f) => [f, of.filter((a) => a.uses.has(f)).map((a) => a.id)]));
};
/** The features no kept app uses, each with an app that does. */
export const uncovered = (by: Map<string, string[]>, kept: ReadonlySet<string>): string[] => [...by].filter(([, ids]) => !ids.some((id) => kept.has(id))).map(([f, ids]) => `${f} (${ids.slice(0, 3).join(", ")})`).sort();

if (process.argv[1]?.endsWith("kept.mts")) {
  const by = users(catalogV2()), only = [...by].filter(([, ids]) => ids.length === 1).map(([f, [id]]) => `only ${id}: ${f}`).sort();
  console.log([...only, ...uncovered(by, KEPT), `${KEPT.size} apps kept`].join("\n"));
}
