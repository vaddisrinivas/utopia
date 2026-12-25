import { extraAsks, type UtopiaMeta, type UtopiaPackage } from "./package";

// What an update asks for and the person hasn't answered yet (row 427). `had` is what they last allowed (`utopia:had:<id>`, device.ts). One thing is
// "<kind>:<value>", the value whole, so a yes to one host or one time of day is a yes to nothing else.
type Had = Partial<UtopiaMeta>;
const KINDS = ["permissions", "hosts", "uses", "reads", "writes", "subscribes", "shares", "schedule"] as const;
type Kind = (typeof KINDS)[number];
const text = (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x));
const listed = (u: Had, k: Kind) => (Array.isArray(u[k]) ? u[k] : []) as unknown[];

/** Each thing `u` asks for beyond `had`. */
export const openThings = (had: Had, u: Had): string[] => { const more = extraAsks(had, u); return [...KINDS, "connectors" as const].flatMap((k) => more[k].map((x) => `${k}:${text(x)}`)); };
/** Whether everything new can stay off while the app runs. An account that moved, or reading the clipboard, has no switch to hold it, so there the whole app waits. */
export const canWait = (had: Had, u: Had) => openThings(had, u).every((t) => !t.startsWith("connectors:") && t !== "permissions:paste");
/** The app without what is still open: what the core and every reader of its rights gets. The same object when nothing is open. Never stored, sent or signed. */
export function without(pkg: UtopiaPackage, open: string[]): UtopiaPackage {
  if (!open.length) return pkg;
  const cut = KINDS.filter((k) => listed(pkg.utopia, k).length).map((k) => [k, listed(pkg.utopia, k).filter((x) => !open.includes(`${k}:${text(x)}`))]);
  return { ...pkg, utopia: { ...pkg.utopia, ...Object.fromEntries(cut), ...(open.some((t) => t.startsWith("connectors:")) && { connectors: undefined }) } };
}
/** `had` with the yes to one thing the app `u` asks for. */
export function withYes(had: Had, u: Had, thing: string): Had {
  const kind = KINDS.find((k) => thing.startsWith(`${k}:`)), got = kind && listed(u, kind).find((x) => `${kind}:${text(x)}` === thing);
  return kind && got !== undefined ? { ...had, [kind]: [...listed(had, kind), got] } : had;
}
/** Only these things of a list of new asks: what one question shows. */
export const onlyThese = (more: ReturnType<typeof extraAsks>, things: string[]) =>
  Object.fromEntries(Object.entries(more).map(([k, l]) => [k, (l as unknown[]).filter((x) => things.includes(`${k}:${text(x)}`))])) as ReturnType<typeof extraAsks>;

/** The other apps' lists these steps read (/$apps/<app>/<list>), through the actions they call too, among those still open. An app that isn't `here` has nothing to read: no question about it. */
export function readsOpen(ops: unknown, actions: Record<string, unknown> | undefined, open: string[], here: (app: string) => boolean): string[] {
  const lists = open.flatMap((t) => { const at = t.startsWith("uses:") ? t.slice(5) : t.startsWith("reads:") ? t.slice(6).replace(".", "/") : ""; return at.includes("/") ? [{ t, app: at.split("/")[0]!, at: `/$apps/${at.replace(/\*$/, "")}` }] : []; }).filter((l) => here(l.app));
  if (!lists.length) return [];
  const seen = new Set<string>(), all: unknown[] = [];
  const walk = (x: unknown): void => {
    if (!x || typeof x !== "object") return void all.push(x);
    const { call } = x as { call?: unknown };
    if (typeof call === "string" && !seen.has(call)) { seen.add(call); walk(actions?.[call]); }
    Object.values(x).forEach(walk);
  };
  walk(ops);
  return lists.filter(({ at }) => all.some((s) => typeof s === "string" && s.includes(at) && (at.endsWith("/") || !/[\w-]/.test(s[s.indexOf(at) + at.length] ?? "")))).map((l) => l.t);
}
