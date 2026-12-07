import { toBoolean, type A2uiFunction } from "../a2ui";

/** Utopia functions: data math for apps, on top of the A2UI basic functions. Pure, JSON in → JSON out. */
type Row = Record<string, unknown>;
const list = (v: unknown): Row[] => (Array.isArray(v) ? v : []);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const field = (r: unknown, f: unknown) => (typeof f === "string" && f && r && typeof r === "object" ? (r as Row)[f] : r);
const less = (a: unknown, b: unknown) => (typeof a === "number" ? a < Number(b) : String(a) < String(b));
const bound = (r: Row, o: unknown, below: boolean) =>
  !o || typeof o !== "object" || Object.entries(o as Row).every(([k, v]) => v == null || (r[k] != null && (below ? less(r[k], v) : less(v, r[k]))));
const matches = (r: Row, where: unknown, search: unknown, below?: unknown, above?: unknown) =>
  bound(r, below, true) && bound(r, above, false) &&
  (!where || typeof where !== "object" || Object.entries(where as Row).every(([k, v]) => v === undefined || v === "" || r[k] === v)) &&
  (!search || JSON.stringify(Object.values(r)).toLowerCase().includes(String(search).toLowerCase()));
const day = (v: unknown) => new Date(typeof v === "string" || typeof v === "number" ? v : Date.now());

const localDay = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

const f = (returnType: A2uiFunction["returnType"], run: (a: Row) => unknown): A2uiFunction => ({ returnType, run: (a) => run(a) });

export const utopiaFunctions: Record<string, A2uiFunction> = {
  count: f("number", ({ list: l, where, search, below, above }) => list(l).filter((r) => matches(r, where, search, below, above)).length),
  sum: f("number", ({ list: l, field: k }) => list(l).reduce((s, r) => s + num(field(r, k)), 0)),
  avg: f("number", ({ list: l, field: k }) => (list(l).length ? list(l).reduce((s, r) => s + num(field(r, k)), 0) / list(l).length : 0)),
  min: f("number", ({ list: l, field: k }) => (list(l).length ? Math.min(...list(l).map((r) => num(field(r, k)))) : 0)),
  max: f("number", ({ list: l, field: k }) => (list(l).length ? Math.max(...list(l).map((r) => num(field(r, k)))) : 0)),
  filter: f("any", ({ list: l, where, search, below, above }) => list(l).filter((r) => matches(r, where, search, below, above))),
  sort: f("any", ({ list: l, by, desc }) =>
    [...list(l)].sort((a, b) => {
      const x = field(a, by) as string, y = field(b, by) as string;
      return (x > y ? 1 : x < y ? -1 : 0) * (toBoolean(desc) ? -1 : 1);
    })),
  take: f("any", ({ list: l, n }) => list(l).slice(0, num(n) || 0)),
  first: f("any", ({ value }) => (Array.isArray(value) ? value[0] ?? null : value ?? null)),
  find: f("any", ({ list: l, id }) => list(l).find((r) => r.id === id) ?? null),
  pluck: f("any", ({ list: l, field: k }) => list(l).map((r) => field(r, k))),
  groupCount: f("any", ({ list: l, field: k }) => {
    const m = new Map<string, number>();
    list(l).forEach((r) => m.set(String(field(r, k) ?? "—"), (m.get(String(field(r, k) ?? "—")) ?? 0) + 1));
    return [...m].map(([label, value]) => ({ label, value }));
  }),
  groupSum: f("any", ({ list: l, by, field: k }) => {
    const m = new Map<string, number>();
    list(l).forEach((r) => m.set(String(field(r, by) ?? "—"), (m.get(String(field(r, by) ?? "—")) ?? 0) + num(field(r, k))));
    return [...m].map(([label, value]) => ({ label, value }));
  }),
  /** Last `days` days (default 14) as chart rows: per-day sum of `field`, or a count when no field. */
  daily: f("any", ({ list: l, date: k, field: v, days: n }) => {
    const N = Math.min(60, num(n) || 14);
    return Array.from({ length: N }, (_, i) => {
      const d = localDay(Date.now() - (N - 1 - i) * 864e5);
      const hits = list(l).filter((r) => String(field(r, k) ?? "").slice(0, 10) === d);
      return { label: `${+d.slice(5, 7)}/${+d.slice(8)}`, value: v ? hits.reduce((s, r) => s + num(field(r, v)), 0) : hits.length };
    });
  }),
  length: f("number", ({ value }) => (Array.isArray(value) || typeof value === "string" ? value.length : 0)),
  add: f("number", ({ a, b }) => num(a) + num(b)),
  sub: f("number", ({ a, b }) => num(a) - num(b)),
  mul: f("number", ({ a, b }) => num(a) * num(b)),
  div: f("number", ({ a, b }) => (num(b) ? num(a) / num(b) : 0)),
  round: f("number", ({ value, digits }) => Number(num(value).toFixed(num(digits)))),
  percent: f("number", ({ value, total }) => (num(total) ? Math.round((num(value) / num(total)) * 100) : 0)),
  eq: f("boolean", ({ a, b }) => a === b),
  neq: f("boolean", ({ a, b }) => a !== b),
  gt: f("boolean", ({ a, b }) => num(a) > num(b)),
  lt: f("boolean", ({ a, b }) => num(a) < num(b)),
  isEmpty: f("boolean", ({ value }) => value == null || value === "" || (Array.isArray(value) && !value.length)),
  if: f("any", ({ condition, then, else: otherwise }) => (toBoolean(condition) ? then : otherwise ?? null)),
  join: f("string", ({ list: l, sep }) => (Array.isArray(l) ? l : []).map((v) => (v && typeof v === "object" ? JSON.stringify(v) : String(v ?? ""))).join(sep == null ? ", " : String(sep))),
  concat: f("string", ({ values }) => list(values).map((v) => (v == null ? "" : String(v))).join("")),
  now: f("string", () => new Date().toISOString()),
  today: f("string", () => localDay(Date.now())),
  addDays: f("string", ({ date, days }) => new Date(day(date).getTime() + num(days) * 864e5).toISOString().slice(0, 10)),
  daysBetween: f("number", ({ from, to }) => Math.round((day(to).getTime() - day(from).getTime()) / 864e5)),
  /** Time from now as ISO, for timers: Countdown(to: addSeconds(seconds: 300)); Countdown(to: now) counts up like a stopwatch. */
  addSeconds: f("string", ({ date, seconds }) => new Date((date ? day(date).getTime() : Date.now()) + num(seconds) * 1000).toISOString()),
  // games and draws
  random: f("number", ({ min, max }) => Math.floor(num(min) + Math.random() * (num(max ?? 1) - num(min) + 1))),
  shuffle: f("any", ({ list: l }) => list(l).map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v)),
  pick: f("any", ({ list: l }) => (list(l).length ? list(l)[Math.floor(Math.random() * list(l).length)] : null)),
  range: f("any", ({ n, from }) => Array.from({ length: Math.min(1000, num(n)) }, (_, i) => ({ id: String(i), n: i + num(from) }))),
};
