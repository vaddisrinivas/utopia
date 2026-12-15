// The pure parts of a workflow rule (flows.ts), shared with rules that run inside one app's screen (a Board's `rules`, board.ts).
type Row = Record<string, unknown>;
/** `{field}` in a template filled from the item. */
export const fill = (t: unknown, item: Row) => String(t ?? "").replace(/\{([\w.]+)\}/g, (_, k: string) => String((k in item ? item[k] : k.split(".").reduce<unknown>((v, p) => (v as Row | undefined)?.[p], item)) ?? "")); // {steps.1.id}: a dotted path
/** A filled-in value takes the type of the field it goes in: numbers stay numbers, yes/no stays yes/no. */
export const cast = (v: string, like: unknown) => (typeof like === "number" && v !== "" && Number.isFinite(Number(v)) ? Number(v) : typeof like === "boolean" && (v === "true" || v === "false") ? v === "true" : v);
/** `changed`: any field, or only `field`, and with `is` only when it became that. */
export const changed = (f: { field?: string; is?: string }, a: Row, b: Row) =>
  f.field ? JSON.stringify(a[f.field]) !== JSON.stringify(b[f.field]) && (f.is === undefined || String(b[f.field] ?? "") === String(f.is)) : JSON.stringify(a) !== JSON.stringify(b);
const pad = (n: number) => String(n).padStart(2, "0");
/** What a template can use besides the item's own fields: {date} and {time} when it fired. */
export const stamp = (now: number): { date: string; time: string } => {
  const d = new Date(now);
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
};
/** A rule's `set` for one item: each field filled from the item (and {date}/{time}), typed like the field it goes in. */
export const setOf = (set: Record<string, string>, item: Row, now?: number) => {
  const from = now === undefined ? item : { ...stamp(now), ...item };
  return Object.fromEntries(Object.entries(set).map(([k, v]) => [k, cast(fill(v, from), item[k])]));
};
