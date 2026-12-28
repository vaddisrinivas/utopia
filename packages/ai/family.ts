// Family templates → apps. A family template (catalog/families/<family>.template.json) lists parts (catalog/parts/*.json);
// a variant (catalog/variants/<family>/<id>.json) names one app: fields, seed, accent. compose() lays every part that fits the
// variant's fields into one spec-1 package (the shape forge writes), and the caller turns it into a spec-2 file. Pure and deterministic.
import { cap } from "@utopia/util/text";
import { neededPerms, type UtopiaPackage } from "@utopia/runtime/package";
import { catalog } from "./family.gen";
import vocab from "@utopia/spec/vocabulary.json";


/** A made-up clip outline for a Waveform until an app has real peaks. */
const PEAKS = Array.from({ length: 48 }, (_, i) => Math.round((0.25 + 0.7 * Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23))) * 100) / 100);
export type Field = { /** a date field: entries dated ahead count in the total (a forecast, a planned follow-up) */ ahead?: boolean; /** false: adding these up means nothing (a rating, an age), so no total is shown and charts count rows */ sum?: boolean; /** false: an average means nothing either (a year, a bib number) */ avg?: boolean; /** a long text that still shows in the rows and the table; any field so marked never makes way for the others */ line?: boolean; key: string; label: string; type: "text" | "longtext" | "number" | "choice" | "bool" | "date"; options?: string[]; min?: number; max?: number; unit?: string; /** how the form shows it: a waveform range (this is the start, `with` the end), a pad (this is x, `with` y), a large slider, or left out (the other half of a wave or pad) */ as?: "wave" | "pad" | "big" | "skip"; with?: string };
export type Variant = {
  /** what many of them are called on screen, when the list's key is not a proper plural (the key holds saved rows) */
  plural?: string;
  /** the field whose first letter marks each row */
  face?: string;
  family: string; id: string; name: string; icon: string; color: string; category?: string; desc: string; item: string; items: string;
  fields: Field[]; seed: Record<string, unknown>[]; tip?: string; kind?: "list" | "counter" | "checklist" | "log"; /** the timer's minutes go into its number whatever the unit, as 2.8.7 did */ timed?: boolean; /** where a shared thing goes, when a field's name doesn't say (a link into a notes field) */ accepts?: Record<string, string>; /** its number several people tap at once, worked out from every tap (parts/counted.json) */ counted?: string;
  /** its ticks start over each day (or never do); without it, the name or description says so and no row has a date */
  daily?: boolean;
  /** parts left out of this app (a part whose fields are missing is left out anyway) */
  omit?: string[];
  /** the parts a family marks `optIn` (photo, place, scan, person ...) this app takes */
  with?: string[];
  /** ids of older apps this one replaces: same list name and field keys, so saved data carries over */
  replaces?: string[];
  /** words the app's own screens use for the parts' headings, by part id, when the default wording does not fit */
  words?: Record<string, string>;
};
export type Template = { family: string; label: string; /** a shell family has no parts: the app is its meta plus the spec's extras (singleton, turns, calendar, listed) */ shell?: boolean; scope?: string; /** values every app of the family gives its parts (a file format, a currency, a lookup host) */ vars?: Record<string, J>; parts: string[]; /** fields every app of the family has (an app has it when any of its fields has the required type); compose adds the ones missing */ required?: { key: string; label: string; type: Field["type"]; options?: string[]; unit?: string; min?: number; max?: number }[]; /** fields worth offering (keys), shown in the spec schema */ suggested?: string[]; /** parts an app takes only when it names them in `with` */ optIn?: string[]; /** parts no app of the family may leave out with `omit`: a button it had must stay */ keep?: string[]; /** features the family adds by hand beyond its parts, by feature number */ notes?: string };
export type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Part = {
  id: string; summary: string; /** the item's number that is worked out from entries (parts/counted.json); `less`: a list of the app whose rows take from it; `below`: it may go under 0; `taps`: a button adds to it */ counts?: { field: string; less?: string; below?: boolean; taps?: boolean }; needs?: string[]; provides?: string[]; perms?: string[]; hosts?: string[];
  computed?: J; ui?: J; draft?: J; data?: J; lists?: J; components?: J[]; top?: { id: string; order?: number }[]; tabs?: { title: string; child: string; order?: number }[];
  form?: { fields?: string[]; edit?: string[]; components?: J[] }; hooks?: Record<string, J[]>; extend?: { shape?: J; draft?: J; carry?: string[] }; schedule?: J[]; rowActions?: J[]; actions?: J; keys?: J; widget?: J[]; blocks?: string[]; contributes?: J; accepts?: J; menu?: J[]; settings?: J[];
};
export const CAT = "https://utopia.dev/catalog/v1";
const P = (path: string) => ({ "@path": path });
const C = (fn: string, args: Record<string, unknown> = {}) => ({ "@call": fn, args });

export type Catalog = { part(id: string): Part; template(family: string): Template };
/** The catalog the generator reads: the generated bundle in the app; scripts swap in the live files (catalog/). */
export let source: Catalog = { part: (id) => (catalog.parts as unknown as Record<string, Part>)[id]!, template: (f) => (catalog.templates as unknown as Record<string, Template>)[f]! };
export const useCatalog = (c: Catalog) => { source = c; };
export const families = (): string[] => Object.keys(catalog.templates).sort();
export const loadPart = (id: string): Part => source.part(id);
export const loadTemplate = (family: string): Template => source.template(family);

/** An app's numbers, the one it adds up first: with a total in money the first in money, not the year or the size before it. */
const numbersOf = ({ with: w = [], fields }: Variant) => {
  const nums = fields.filter((x) => x.type === "number"), money = w.includes("money") || w.includes("unsettled") ? nums.find((x) => x.unit === "$") : undefined;
  return money ? [money, ...nums.filter((x) => x !== money)] : nums;
};
const secondText = (x?: Field) => ({ text2: x?.key, text2Label: x?.label });
/** The chart over time or by group: numbers are added up, readings averaged, what has neither is counted. */
const charted = (title: Field, num?: Field, date?: Field, choice?: Field) => ({ vegaX: (date ?? choice ?? title).key, vegaXType: date ? "temporal" : "nominal", chartHow: num?.sum !== false ? "sum" : num.avg === false ? "count" : "mean" });
/** How often a row comes round, the day of the next one and the day its series counts from. */
function comesRound(f: Field[], date?: Field) {
  // how often it comes round: a choice keyed "repeat" or "freq", or a number "every" in a unit of time
  const rep = f.find((x) => x.type === "choice" && (x.key === "repeat" || x.key === "freq")) ?? f.find((x) => x.type === "number" && x.key === "every" && /^(day|week|month|year)s?$/.test(x.unit ?? ""));
  const often = P(`/ui/row/${rep?.key}`);
  const every = (o: string) => (/dai|^day/i.test(o) ? "day" : /week/i.test(o) ? "week" : /month/i.test(o) ? "month" : /year|annual/i.test(o) ? "year" : "");
  const everyExpr = !rep ? "" : rep.type === "number" ? C("if", { condition: C("gt", { a: often, b: 0 }), then: C("formatString", { value: `\${/ui/row/${rep.key}} ${rep.unit}` }), else: "" })
    : rep.options!.slice().reverse().reduce<J>((else_, o) => (every(o) ? C("if", { condition: C("eq", { a: often, b: o }), then: every(o), else: else_ }) : else_), "");
  // a repeating row counts from the day its series started (`anchor`), so the 31st stays the month's end, and ticking it again adds no second copy
  const monthly = rep?.options?.find((o) => every(o) === "month"), months = rep?.type === "number" && every(rep.unit!) === "month", rowDate = P(`/ui/row/${date?.key}`), rowAnchor = P("/ui/row/anchor"), blankDate = C("isEmpty", { value: rowDate });
  const fromDate = (days: J) => C("addDays", { date: C("if", { condition: blankDate, then: C("today"), else: rowDate }), days });
  const nextDay = rep && date ? C("if", { condition: blankDate, then: C("nextDate", { date: rowDate, every: everyExpr }), else: C("nextDate", { date: P("/ui/anchor"), every: everyExpr, from: fromDate(months ? 7 : monthly ? C("if", { condition: C("eq", { a: often, b: monthly }), then: 7, else: 0 }) : 0) }) }) : undefined;
  const anchorExpr = nextDay && C("if", { condition: C("isEmpty", { value: rowAnchor }), then: rowDate, else: C("if", { condition: C("eq", { a: C("nextDate", { date: rowAnchor, every: everyExpr, from: fromDate(-1) }), b: rowDate }), then: rowAnchor, else: rowDate }) });
  return { rep, everyExpr, rowDate, nextDay, anchorExpr };
}

const inMinutes = (v: Variant, unit = "") => v.timed || /^min(ute)?s?$/i.test(unit);
/** What the parts read from a variant: its fields by role, and the pieces of JSON that depend on all of them. */
export function derive(v: Variant): Record<string, J> {
  const f = v.fields, title = f.find((x) => x.type === "text") ?? f[0], nums = numbersOf(v), num = nums.at(0), choice = f.find((x) => x.type === "choice");
  const bool = f.find((x) => x.type === "bool"), dates = f.filter((x) => x.type === "date"), date = dates[0], end = dates[1], notes = f.find((x) => x.type === "longtext");
  const text2 = f.find((x) => x.type === "text" && x !== title);
  const kind = v.kind ?? (bool ? "checklist" : num ? "log" : "list");
  const future = !!date && /due|deadline|expir|birthday|renew|event|next|appoint|start|when|trip|depart|return|schedul|plan|until|publish|release|meets|check-?in|give\b|by\b/i.test(`${date.label} ${date.key}`);
  const rest = f.filter((x) => x !== title && x.type !== "bool" && (x.line || x.type !== "longtext"));
  const atMost = (n: number, xs: Field[]) => { const few = xs.filter((x) => !x.line).slice(0, n); return xs.filter((x) => x.line || few.includes(x)); };
  const meta = atMost(4, rest).map((x) => x.key);
  const label = (x: Field) => (x.unit ? `${x.label} (${x.unit})` : x.label);
  const own = (k: string) => f.some((x) => x.key === k);
  const blank = (x: Field) => (x.type === "number" ? x.min ?? 0 : x.type === "bool" ? false : x.type === "choice" ? [x.options?.[0] ?? ""] : "");
  const input = (x: Field) => {
    const range = x.type === "number" && x.max !== undefined && x.max - (x.min ?? 0) <= vocab.rangeMax;
    const { component, ...props } = vocab.components[range ? "range" : x.type] as Record<string, J>;
    const head = { id: `in_${x.key}`, component, label: x.type === "number" || x.type === "text" || x.type === "longtext" ? label(x) : x.label };
    return x.as === "wave" ? { id: `in_${x.key}`, component: "Waveform", label: `${x.label} – ${f.find((y) => y.key === x.with)?.label}${x.unit ? ` (${x.unit})` : ""}`, peaks: PEAKS, max: x.max, start: P(`/draft/${x.key}`), end: P(`/draft/${x.with}`) }
    : x.as === "pad" ? { id: `in_${x.key}`, component: "Pad", label: `${x.label}, ${f.find((y) => y.key === x.with)?.label}`, min: x.min, max: x.max, yMin: f.find((y) => y.key === x.with)?.min, yMax: f.find((y) => y.key === x.with)?.max, x: P(`/draft/${x.key}`), y: P(`/draft/${x.with}`) }
    : range ? { ...head, ...props, min: x.min ?? 0, max: x.max, steps: x.max! - (x.min ?? 0), ...(x.as === "big" ? { size: "large" } : {}), value: P(`/draft/${x.key}`) }
    : { ...head, ...props, value: P(`/draft/${x.key}`), ...(x.type === "choice" ? { options: x.options!.map((o) => ({ label: o, value: o })) } : {}) };
  };
  const example = (x: Field) => (x.type === "text" && typeof v.seed[0]?.[x.key] === "string" ? { placeholder: `e.g. ${v.seed[0][x.key]}` } : {});
  const inputs = f.filter((x) => x.as !== "skip").map((x) => ({ ...input(x), ...example(x), ...(x === title ? { "@checks": [{ condition: C("required", { value: P(`/draft/${x.key}`) }), message: `${x.label} is required` }] } : {}) }));
  const photo = !own("photo"), place = !own("place");
  const descKeys = [...(date && !future ? [date.key] : []), ...(num ? [num.key] : [])];
  const many = v.plural ?? v.items, sums = !!num && num.sum !== false, lone = !!num && !bool && !choice && !date && title !== num;
  const stat = (id: string, label: string, value: J, caption?: string) => ({ id, component: "Stat", label, value, ...(caption ? { caption } : {}) });
  const statList = [
    stat("st_count", cap(many.replaceAll("_", " ")), P("/view/s/count")),
    ...(bool ? [stat("st_done", bool.label, C("formatString", { value: "${/view/s/done}/${/view/s/count}" }))] : []),
    ...(sums && (kind === "counter" || kind === "log") ? [stat("st_total", num.label.length > 8 || /^total\b/i.test(num.label) ? "Total" : `Total ${num.label}`, P("/view/s/total"), num.label.length > 8 ? num.label : num.unit)] : []),
    ...(date && !future ? [stat("st_week", "This week", P("/view/s/week"))] : []),
    ...(future ? [stat("st_soon", "Next 7 days", P("/view/s/soon"))] : []),
    ...(num && num.avg !== false ? [stat("st_avg", num.label.length > 9 ? "Average" : `Avg ${num.label}`, P("/view/s/avg"), num.label.length > 9 ? num.label : num.unit)] : []),
  ].slice(0, 3);
  const widgetStats = statList.map((x) => (x.id === "st_done" ? { label: bool!.label, value: "/view/s/done", of: "/view/s/count" } : { label: String(x.label), value: (x.value as { "@path": string })["@path"], ...(x.caption ? { unit: String(x.caption) } : {}) }));
  const { rep, everyExpr, rowDate, nextDay, anchorExpr } = comesRound(f, date);
  const FILLS_TITLE = ["title", "name", "text", "task", "summary", "item", "what"];
  return {
    // minutes and hours are the only numbers a timer can fill, and a weight in kg the only one the phone's health data can
    timed: num && /^(h|hours?)$/i.test(num.unit ?? "") ? C("round", { value: C("div", { a: P("/ui/ran"), b: 60 }), digits: 2 }) : num && inMinutes(v, num.unit) ? P("/ui/ran") : undefined,
    healthType: num?.unit === "kg" && /weight|^kg$/i.test(num.label) ? "weight" : undefined,
    altUnit: ALT[num?.unit ?? ""], ...charted(title, num, date, choice), captionKey: text2?.key ?? choice?.key ?? date?.key,
    ...whose(v),
    repeat: rep?.key, everyExpr, anchorExpr, sameRow: nextDay && { [title.key]: P(`/ui/row/${title.key}`), [date!.key]: nextDay },
    sceneNodes: sceneNodes(v, 1), arNodes: sceneNodes(v, 0.25), scoreItem: { ...Object.fromEntries(f.map((x) => [x.key, x === title ? "Run" : x === num ? P("/$event/score") : blank(x)])), ...(date ? { [date.key]: C("today") } : {}) },
    nextItem: { ...nextId(nextDay), ...Object.fromEntries(f.map((x) => [x.key, x === bool ? false : date && x === date ? nextDay ?? C("nextDate", { date: rowDate, every: everyExpr }) : P(`/ui/row/${x.key}`)])) },
    ocrInto: notes?.key ?? title.key, quickOk: FILLS_TITLE.includes(title.key) || undefined, quickHint: `e.g. ${typeof v.seed[0]?.[title.key] === "string" ? v.seed[0][title.key] : v.item} tomorrow`,
    widgetLines: widgetStats, homeLines: statList.flatMap((x) => { const p = (x.value as { "@path"?: string })["@path"]; return p ? [{ label: String(x.label), value: p }] : []; }),
    stats: statList, statIds: statList.map((x) => x.id), widgetStats,
    app: v.name, id: v.id, items: v.items, item: v.item, Items: cap(many), Item: cap(v.item), many, sumNum: sums ? num!.key : undefined, byWhat: sums ? `${num!.label} by ${choice?.label}` : `By ${choice?.label}`, lone: lone || undefined, AddItem: v.item.length > 8 ? "Add" : cap(v.item), kind, desc: v.desc,
    title: title.key, titleLabel: title.label, num: num?.key, numLabel: num?.label, totalLabel: num && (/^total\b/i.test(num.label) ? num.label : `Total ${num.label}`), numUnit: num?.unit ?? "", num2: nums[1]?.key, num2Label: nums[1]?.label,
    choice: choice?.key, choiceLabel: choice?.label, choiceOptions: choice ? [{ label: "All", value: "" }, ...choice.options!.map((o) => ({ label: o, value: o }))] : undefined, choiceValues: choice?.options,
    bool: bool?.key, boolLabel: bool?.label, date: date?.key, dateLabel: date?.label, end: end?.key, endLabel: end?.label, notes: notes?.key, notesLabel: notes?.label?.toLowerCase(),
    ...secondText(text2), future: future || undefined, back: date && !future ? true : undefined, ahead: v.fields.find((x) => x.ahead), counter: kind === "counter" && num ? true : undefined,
    log: kind === "log" && num ? true : undefined, today: C("today"),
    sortKey: date ? date.key : title.key, sortDesc: !!date && !future, meta, inputs, inputIds: f.filter((x) => x.as !== "skip").map((x) => `in_${x.key}`),
    photoOk: photo || undefined, placeOk: place || undefined, hasNum: !!num || undefined,
    columnsData: choice?.options?.map((o) => ({ name: o, label: o, value: o })),
    gridMeta: atMost(5, rest.concat(bool ? [bool] : [])).map((x) => ({ field: x.key, label: x.label, ...(x.type === "number" ? { editable: "number", ...(x.sum === false || v.with?.some((p) => ["signed", "currency", "refunds"].includes(p)) ? {} : { total: "sum" }) } : x.type === "bool" ? { editable: "check" } : x.type === "text" ? { editable: true } : {}) })),
    blankItem: Object.fromEntries(f.map((x) => [x.key, x === title ? `New ${v.item}` : x.type === "choice" ? x.options?.[0] ?? "" : blank(x)])),
    draft: Object.fromEntries(f.map((x) => [x.key, blank(x)])),
    fromDraft: Object.fromEntries(f.map((x) => [x.key, x.type === "choice" ? C("first", { value: P(`/draft/${x.key}`) }) : P(`/draft/${x.key}`)])),
    shape: Object.fromEntries(f.map((x) => [x.key, x.type])),
    seed: v.seed.map((r, i) => ({ id: `s${i + 1}`, ...r })),
    fieldLabels: Object.fromEntries(f.map((x) => [x.key, x.label])),
    placeholder: typeof v.seed[0]?.[title.key] === "string" ? `e.g. ${v.seed[0][title.key]}` : `New ${v.item}`,
    searchPlaceholder: `Find ${many}…`, shareLabel: `Share ${many}`, editLabel: `Edit ${v.item}`, deleteLabel: `Delete ${v.item}`,
    people: C("pluck", { list: P("/view/list"), field: title.key }), tip: v.tip,
    sortOptions: [{ label: title.label, value: title.key }, ...f.filter((x) => x.as !== "skip" && (["date", "number"].includes(x.type) || x === choice)).map((x) => ({ label: x.label, value: x.key }))],
    descExpr: descKeys.length ? C("or", { values: descKeys.map((k) => C("eq", { a: P("/view/sortBy"), b: k })) }) : false,
    rowCtx: { id: P("id"), ...Object.fromEntries(f.map((x) => [x.key, P(x.key)])) },
    rowItem: Object.fromEntries(f.map((x) => [x.key, P(`/$event/${x.key}`)])),
  };
}

/** One shape per seed row for Scene3D and ARScene: kind from the choice (else in turn), size from the number, laid on a ring, tinted in turn. */
// a variant that names its own id marks "made by this script over an older file" (families.mts); the app file lists only other apps (ADR 0093)
const others = (v: Variant): string[] => (v.replaces ?? []).filter((r) => r !== v.id);

function sceneNodes(v: Variant, scale: number): J[] {
  const num = v.fields.find((x) => x.type === "number"), choice = v.fields.find((x) => x.type === "choice");
  const top = Math.max(1, ...v.seed.map((r) => Number(r[num?.key ?? ""]) || 0)), n = Math.max(1, v.seed.length);
  const KINDS = ["sphere", "box", "cylinder"], COLORS = ["accent", "good", "series2", "danger", "series4"];
  const rows = v.seed.map((r, i) => {
    const s = (0.25 + 0.35 * ((Number(r[num?.key ?? ""]) || top / 2) / top)) * scale, a = (i / n) * Math.PI * 2, rad = 0.9 * scale;
    const kind = KINDS[Math.max(0, (choice?.options ?? []).indexOf(String(r[choice?.key ?? ""]))) % 3 || i % 3];
    return { id: `n${i}`, kind, size: kind === "cylinder" ? [s / 2, s] : s, position: [Math.round(Math.cos(a) * rad * 100) / 100, s / 2, Math.round(Math.sin(a) * rad * 100) / 100], material: { preset: "plastic", color: COLORS[i % COLORS.length] } };
  });
  return [{ id: "floor", kind: "plane", size: [3 * scale, 3 * scale], rotation: [-90, 0, 0], material: { preset: "matte", color: "raised" } }, ...rows];
}

/** Yes/no fields that mean "finished with" (a booked, approved or ready row is still ahead). */
const DONE = /^(done|completed?|finished|paid|repaid|replied|fixed|sent|used|collected|renewed|captured|ordered|got|given|signed|returned|played|claimed|kept|hit|cooked|visited|taught|cleared|chased|submitted|watched|thanked|published|bought|packed|updated|shipped|out)$/i;
const finished = (v: Variant) => { const b = v.fields.find((x) => x.type === "bool"); return b && (DONE.test(b.key) || DONE.test(b.label)) ? b.key : undefined; };
/** Whose a row is, whether it is over, where it is kept, and how to reach the person or the page: what names, turns, waiting, folders, call and open need. */
const whose = (v: Variant) => {
  const own = (k: string) => (v.fields.some((x) => x.key === k) ? k : undefined), who = v.fields.find((x) => x.type === "text" && /^(who|kid|driver|owner|lead|host|by|to)$/.test(x.key));
  return { finished: finished(v), who: who?.key, whoLabel: who?.label, phone: own("phone") && true, url: own("url"), folderOk: own("folder") && true, parentOk: own("parent") && true };
};
/** The same turn ticked on two devices makes one next row: its id comes from the row and the day, not from chance. */
const nextId = (day: J) => (day ? { id: C("concat", { values: [C("textCut", { value: P("/ui/row/id"), max: 24, ellipsis: "" }), "-", day] }) } : {});
/** What is finished is neither coming, late nor counted down to. */
function ahead(computed: Record<string, Call>, v: Variant) {
  const isDone = finished(v), soon = computed["/view/s/soon"], late = computed["/view/s/late"], next = (computed["/view/next"]?.args.list as Call | undefined)?.args.list as Call | undefined;
  for (const c of isDone ? [soon?.["@call"] === "count" && soon, late?.["@call"] === "count" && late, next?.["@call"] === "filter" && next] : []) if (c) c.args.list = C("exclude", { list: c.args.list, where: { [isDone!]: true } });
}
const ALT: Record<string, string> = { kg: "lb", lb: "kg", g: "oz", oz: "g", km: "mi", mi: "km", m: "ft", ft: "m", l: "gal", L: "gal", gal: "l", ml: "l", cm: "in", in: "cm" };
const VAR = /\{\{(\*?)([A-Za-z0-9_]+)\}\}/g, WHOLE = /^\{\{(\*?)([A-Za-z0-9_]+)\}\}$/;
const truthy = (x: J) => (Array.isArray(x) ? x.length > 0 : x !== undefined && x !== null && x !== false && x !== "");
/** Fill a part with a variant's values: "{{x}}" alone is the value itself, inside text it is its text, `{$if: "x", then, else}` picks, and "{{*x}}" in an array splices. */
export function fill(node: J, vars: Record<string, J>): J {
  if (typeof node === "string") {
    const w = WHOLE.exec(node);
    if (w) return vars[w[2]];
    return node.replace(VAR, (_, __, k) => String(vars[k] ?? ""));
  }
  if (Array.isArray(node)) return node.flatMap((x) => {
    if (typeof x === "string") { const w = WHOLE.exec(x); if (w?.[1]) return (vars[w[2]] as J[]) ?? []; }
    if (x && typeof x === "object" && "$if" in x) { const on = truthy(vars[x.$if]) ? x.then : x.else; return on === undefined ? [] : Array.isArray(on) ? fill(on, vars) : [fill(on, vars)]; }
    const r = fill(x, vars);
    return r === undefined ? [] : [r];
  });
  if (node && typeof node === "object") {
    if ("$if" in node) return truthy(vars[node.$if]) ? fill(node.then, vars) : node.else === undefined ? undefined : fill(node.else, vars);
    const out: Record<string, J> = {};
    for (const [k, v] of Object.entries(node)) {
      const key = k.includes("{{") ? k.replace(VAR, (_, __, n) => String(vars[n] ?? "")) : k; // a key named by a field the app lacks is left out
      if (key === "" || key === "undefined") continue;
      const r = fill(v, vars);
      if (r !== undefined) out[key] = r;
    }
    return out;
  }
  return node;
}

/** The parts of a family that fit one variant (every `needs` variable present, not omitted), in the family's order. */
export const applied = (t: Template, v: Variant, vars = derive(v)): string[] =>
  t.parts.filter((p) => (!v.omit?.includes(p) || vocab.mandatoryParts.includes(p) || t.keep?.includes(p)) && (!t.optIn?.includes(p) || v.with?.includes(p)) && !Object.keys(loadPart(p).lists ?? {}).includes(v.items) && (loadPart(p).needs ?? []).every((n) => truthy(vars[n])));

/** The variant with the fields it must have added when missing: the family's required ones (default: a text title), and, for a spec (`byKind`; catalog apps keep their files as written), the one its kind runs on (a counter and a log need a number, a checklist a bool). Seed rows get a blank value for each added field. */
export function complete(v: Variant, t: Template = loadTemplate(v.family), byKind = false): Variant {
  const need = (vocab.kindNeeds as Record<string, { type: Field["type"]; key: string; label: string }>)[byKind ? v.kind ?? "" : ""];
  const add = [...(t?.required ?? vocab.required as NonNullable<Template["required"]>), ...(need ? [need] : [])].filter((r, i, all) => !v.fields.some((x) => x.type === r.type) && all.findIndex((y) => y.type === r.type) === i);
  if (!add.length) return v;
  const fields = [...v.fields, ...add.map((r) => ({ ...r }))], blank = (r: Field) => (r.type === "number" ? r.min ?? 0 : r.type === "bool" ? false : r.type === "choice" ? r.options?.[0] ?? "" : "");
  return { ...v, fields: add.some((r) => r.type === "text") ? [...add.filter((r) => r.type === "text"), ...fields.filter((x) => !add.includes(x as never))] : fields, seed: v.seed.map((row) => ({ ...Object.fromEntries(add.map((r) => [r.key, r.type === "text" ? String(Object.values(row).find((x) => typeof x === "string") ?? v.item) : blank(r)])), ...row })) };
}

/** The actions every app of this kind must have (vocabulary `ops`) that the package lacks, with why each matters. Empty = whole. */
export const missingOps = (pkg: UtopiaPackage, kind: keyof typeof vocab.ops = "list"): string[] => vocab.ops[kind].filter((o) => !(o in ((pkg.utopia as J).actions ?? {})));

/** The app a variant makes. */
export const compose = (v: Variant): UtopiaPackage => (source.template(v.family)?.shell ? bare(v) : (drawn(bare(v) as unknown as Built, complete(v)) as unknown as UtopiaPackage));
/** The parts laid together, before `drawn`: what a spec's extras are laid over. */
export function bare(v0: Variant): UtopiaPackage {
  // a shell family: the bare app (no list, no screens); everything else comes from the spec's extras (ADR 0089)
  if (source.template(v0.family)?.shell) return { name: v0.name, description: v0.desc, utopia: { v: 1, id: v0.id, icon: v0.icon, color: v0.color, ...(v0.category ? { category: v0.category } : {}), ...(others(v0).length ? { replaces: others(v0) } : {}), permissions: [], computed: {}, actions: {}, lists: {} }, messages: [] } as unknown as UtopiaPackage;
  const v = complete(v0), t = loadTemplate(v.family), vars = derive(v), ids = applied(t, v, vars), counts = counting(ids, vars, v.counted);
  // what parts add to the item itself (a photo, a place): the shape, the blank draft, what a save and a copy carry
  const ext = ids.map((id) => loadPart(id).extend ?? {});
  for (const e of ext) {
    Object.assign(vars.shape, e.shape); Object.assign(vars.draft, e.draft);
    for (const k of [...Object.keys(e.shape ?? {}), ...(e.carry ?? [])]) { vars.fromDraft[k] = P(`/draft/${k}`); vars.rowItem[k] = P(`/$event/${k}`); vars.rowCtx[k] = P(k); vars.blankItem[k] = ""; vars.nextItem[k] = P(`/ui/row/${k}`); }
  }
  vars.editDraft = without(vars.fromDraft, vars.countField); // what an edit saves: a counted number changes only by an entry
  if (ids.includes("repeat")) vars.nextItem.anchor = P("/ui/anchor"); // after what parts add, so it is the row's last field
  for (const id of ids) vars[`has_${id}`] = true;
  for (const [k, x] of Object.entries(t.vars ?? {})) vars[k] = fill(x, vars);
  if (vars.lookup) { vars.lookupHost = vars.lookup.host; vars.lookupUrl = vars.lookup.url; vars.lookupName = vars.lookup.name; vars.lookupNote = vars.lookup.note; vars.notesOk = !!vars.notes; vars.notesTarget = vars.notes; }
  const parts = ids.map((id) => { const p = fill(loadPart(id), vars) as Part, all = vars.ahead ? (fill(loadPart(id), { ...vars, back: undefined }) as Part).computed : {}; for (const k of ["/view/s/money", "/view/s/total"]) if (all?.[k]) p.computed![k] = all[k]; return p; });
  const merge = <T,>(pick: (p: Part) => Record<string, T> | undefined) => Object.assign({}, ...parts.map(pick));
  const cat = <T,>(pick: (p: Part) => T[] | undefined) => parts.flatMap((p) => pick(p) ?? []);
  // a part may restate a component by id to add to it (a List gets `drag`): later parts are laid over earlier ones
  const byId = new Map<string, J>();
  for (const c of cat((p) => p.components)) byId.set(c.id, { ...byId.get(c.id), ...c });
  const list = byId.get("list");
  if (list?.actions) list.actions = [...list.actions.slice(0, -1), ...cat((p) => p.rowActions), list.actions.at(-1)];
  const comps = (_: "home") => [...byId.values()];
  const tops = parts.flatMap((p) => p.top ?? []).sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  // what a person reaches for now sits above the views; the utilities (share, import, print, ask) wait in the last view, "More"
  const moreIds = tops.filter((x) => (x.order ?? 50) >= 60).map((x) => x.id), top = tops.filter((x) => (x.order ?? 50) < 60).map((x) => x.id);
  if (moreIds.length) byId.set("t_more", { id: "t_more", component: "Column", children: moreIds });
  const tabs = [...parts.flatMap((p) => p.tabs ?? []), ...(moreIds.length ? [{ title: "More", child: "t_more", order: 99 }] : [])].sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  const menu = parts.flatMap((p) => p.menu ?? []);
  const home = [
    { id: "root", component: "Column", children: ["head", ...top, ...(tabs.length > 1 ? ["tabs"] : tabs.map((x) => x.child))] },
    ...(tabs.length > 1 ? [{ id: "tabs", component: "Tabs", tabs: tabs.map((x) => ({ title: x.title, child: x.child })) }] : []),
    ...comps("home"),
  ];
  const formFields = parts.flatMap((p) => p.form?.fields ?? []), editFields = parts.flatMap((p) => p.form?.edit ?? []), formComps = parts.flatMap((p) => p.form?.components ?? []);
  const form = (edit: boolean) => [
    { id: "root", component: "Column", children: ["title", ...vars.inputIds.flatMap((id: string) => [id, ...(id === `in_${vars.title}` ? formFields.filter((x) => x.startsWith("f_title")) : []), ...(id === `in_${vars.notes}` ? formFields.filter((x) => x.startsWith("f_notes")) : [])]), ...formFields.filter((x) => !x.startsWith("f_title") && !x.startsWith("f_notes")), ...(edit ? editFields : []), "save", ...(edit ? ["del"] : []), "cancel"] },
    { id: "title", component: "Text", text: `## ${edit ? "Edit" : "New"} ${v.item}` },
    ...[...[...vars.inputs, ...formComps].reduce((m, c) => m.set(c.id, { ...m.get(c.id), ...c }), new Map<string, J>()).values()],
    { id: "save", component: "Button", child: "save_t", variant: "primary", action: { event: { name: "save" } } }, { id: "save_t", component: "Text", text: "Save" },
    ...(edit ? [{ id: "del", component: "Button", child: "del_t", action: { event: { name: "remove" } } }, { id: "del_t", component: "Text", text: `Delete ${v.item}` }] : []),
    { id: "cancel", component: "Button", child: "cancel_t", variant: "borderless", action: { event: { name: "cancel" } } }, { id: "cancel_t", text: "Cancel", component: "Text" },
  ];
  const hooks = (name: string) => cat((p) => p.hooks?.[name]);
  const actions: Record<string, J> = merge((p) => p.actions);
  for (const name of ["after_save", "after_toggle"]) {
    const h = hooks(name);
    if (h.length) actions[name] = h;
    else for (const a of Object.values(actions)) if (Array.isArray(a)) pruneCall(a, name);
  }
  const widget = cat((p) => p.widget);
  const accepts = Object.assign({}, ...parts.map((p) => p.accepts), ...[v.accepts].filter(Boolean).map((a) => ({ [v.items]: a })));
  const contributes = parts.reduce((o, p) => (p.contributes ? { ...o, ...p.contributes } : o), {} as J);
  const draft = { ...vars.draft, ...merge((p) => p.draft) }, ui = { q: "", editing: "", ...merge((p) => p.ui) };
  const data = merge((p) => p.data);
  const pkg = {
    name: v.name, description: v.desc,
    utopia: {
      v: 1, id: v.id, icon: v.icon, color: v.color, ...(v.category ? { category: v.category } : {}), ...(others(v).length ? { replaces: others(v) } : {}), permissions: [...new Set(cat((p) => p.perms))],
      ...some("hosts", [...new Set(cat((p) => p.hosts))]), ...some("blocks", cat((p) => p.blocks)),
      computed: merge((p) => p.computed), actions, lists: { [v.items]: vars.shape, ...merge((p) => p.lists) },
      ...(widget.length ? { widget: widget.slice(0, 3) } : {}), ...(Object.keys(contributes).length ? { contributes } : {}),
      ...(/^[A-Za-z0-9_]+$/.test(v.items) ? { shares: [v.items] } : {}), ...(Object.keys(accepts).length ? { accepts } : {}),
      ...(Object.keys(merge((p) => p.keys)).length ? { keys: merge((p) => p.keys) } : {}),
      ...(parts.some((p) => p.settings) ? { settings: cat((p) => p.settings) } : {}),
      ...(parts.some((p) => p.schedule) ? { schedule: cat((p) => p.schedule) } : {}),
    },
    messages: [
      { version: "1.0", createSurface: { surfaceId: "home", catalogId: CAT, dataModel: { [v.items]: vars.seed, ...data, draft, ui, view: {} }, components: home } },
      { version: "1.0", createSurface: { surfaceId: "add", catalogId: CAT, components: form(false) } },
      { version: "1.0", createSurface: { surfaceId: "edit", catalogId: CAT, components: form(true) } },
    ],
  };
  void menu;
  counts(pkg, v.items);
  const need = neededPerms(pkg as unknown as UtopiaPackage);
  (pkg.utopia as J).permissions = (pkg.utopia.permissions as string[]).filter((x) => need.has(x));
  return pkg as unknown as UtopiaPackage;
}
/** The number a part of this app wants worked out from entries (its `counts`): adds the counting part, and gives back what turns every read of the list to the counted one. */
function counting(ids: string[], vars: Record<string, J>, own?: string): (pkg: J, items: string) => void {
  const c = own ? { field: own, taps: true } as NonNullable<Part["counts"]> : ids.map((id) => fill(loadPart(id).counts, vars) as Part["counts"]).filter((x) => x?.field).at(-1); // a later part's way goes before the plain +1
  if (!c) return () => undefined;
  ids.unshift("counted");
  // typing over a counted number in the table would only move its start
  Object.assign(vars, { countField: c.field, countLess: c.less, countBelow: c.below, countAdd: c.below || c.taps, gridMeta: vars.gridMeta.map((m: J) => (m.field === c.field ? without(m, "editable") : m)) });
  vars.shape.counted = "text"; // which count stands, on the thing itself: two that differ are its conflict
  return countTile;
}
const some = (key: string, list: string[]) => (list.length ? { [key]: list } : {});
const without = (o: J, key?: string): J => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
/** Every formula, screen and action of an app with a counted number reads the list with the number as it is now; only the counting itself reads what is stored. */
function countTile(pkg: J, items: string) {
  const swap = (x: J): J => (Array.isArray(x) ? x.map(swap) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, k === "@path" && y === `/${items}` ? "/view/counted" : swap(y)])) : x);
  const u = pkg.utopia, own = u.computed["/view/counted"];
  u.computed = { ...swap(u.computed), "/view/counted": own }; u.actions = swap(u.actions); pkg.messages = swap(pkg.messages);
}
/** An app with the lock part, while locked: every screen shows its title and Unlock only, what is shared is empty, and the widget and home card are blank. */
function locked(app: Built) {
  const open = C("not", { value: P("/view/locked") }), home = app.messages[0].createSurface!.components, own = home.filter((c) => c.id.startsWith("lock_"));
  for (const m of app.messages) {
    const cs = m.createSurface!.components, root = cs.find((c) => c.id === "root")!;
    if (cs !== home) { root.children!.splice(1, 0, "lock_row"); cs.push(...own); }
    for (const c of cs) if ([...root.children!, "share", "add"].includes(c.id) && !["head", "title", "lock_row"].includes(c.id)) c.visible = c.visible ? C("and", { values: [c.visible, open] }) : open;
  }
  const u = app.utopia, computed = u.computed as Record<string, unknown>;
  computed["/view/base"] = C("if", { condition: P("/view/locked"), then: [], else: computed["/view/base"] });
  for (const line of [...(u.widget ?? []), ...(u.contributes?.widget ?? []), ...(u.contributes?.home?.lines ?? [])]) for (const k of ["value", "of"] as const) {
    const at = line[k], shown = at?.replace("/view/s/", "/view/shown/");
    if (at && shown !== at) { computed[shown!] = C("if", { condition: P("/view/locked"), then: "", else: P(at) }); line[k] = shown; }
  }
}

type Comp = { id: string; component: string; children?: string[]; url?: { "@path"?: string }; item?: { view?: string; image?: string; avatar?: string }; [prop: string]: unknown };
type Call = { "@call": string; args: { list?: unknown; by?: string; field?: string } };
export type Built = { messages: { createSurface?: { surfaceId: string; components: Comp[] } }[]; utopia: { id?: string; computed?: Record<string, Call>; actions?: unknown; lists?: Record<string, Record<string, string>>; widget?: Line[]; contributes?: { widget?: Line[]; home?: { lines: Line[] } } } };
type Line = { label?: string; value?: string; of?: string };
/** What the extras keep the data for must also be on a screen (PROOF-N1): a /view/chart nothing draws gets its donut, a photo the app takes gets shown. */
export function drawn(app: Built, v: Variant): Built {
  const surface = (id: string): Comp[] | undefined => app.messages.find((m) => m.createSurface?.surfaceId === id)?.createSurface!.components;
  const uses = (path: string, key = "@path") => JSON.stringify(app.messages).includes(`"${key}":"${path}"`);
  const label = (k = "") => v.fields.find((x) => x.key === k)?.label ?? k.charAt(0).toUpperCase() + k.slice(1);
  const flat = new Set<string | undefined>(v.fields.filter((x) => x.sum === false).map((x) => x.key)), computed = app.utopia.computed ?? {};
  const chart = computed["/view/chart"];
  if (chart?.["@call"] === "groupSum" && flat.has(chart.args.field)) computed["/view/chart"] = { "@call": "groupCount", args: { list: chart.args.list, field: chart.args.by } };
  if (flat.has(computed["/view/trend"]?.args?.field)) delete computed["/view/trend"].args.field;
  for (const [k, x] of Object.entries(computed)) { // readings and ratings are counted, not added up
    const s = x["@call"] === "round" ? (x.args as { value?: Call }).value : x;
    if (s?.["@call"] === "sum" && flat.has(s.args.field)) computed[k] = { "@call": "count", args: { list: s.args.list } };
  }
  const bool = v.fields.find((x) => x.type === "bool");
  ahead(computed as Record<string, Call>, v);
  if (bool && (v.daily ?? (!v.fields.some((x) => x.type === "date") && DAILY.test(`${v.name} ${v.desc}`)))) daily(app, v, bool.key);
  const home = surface("home"), by = computed["/view/chart"]?.args;
  if (home && by && !uses("/view/chart")) {
    const at = home.find((c) => c.id === "t_stats") ?? home.find((c) => c.id === "root")!, sum = computed["/view/chart"]!["@call"] === "groupSum";
    const after = at.children!.indexOf("stats_note");
    at.children!.splice(after < 0 ? at.children!.length : after, 0, "chart");
    home.push({ id: "chart", component: "Plot", variant: "donut", title: sum ? `${label(by.field!)} by ${label(by.by!)}` : `By ${label(by.field!)}`, data: { "@path": "/view/chart" } });
  }
  if (JSON.stringify(app.utopia.actions).includes('"into":"/draft/photo"')) {
    for (const cs of ["add", "edit"].map((id) => surface(id) ?? [])) {
      const root = cs.find((c) => c.id === "root");
      if (!root || cs.some((c) => c.component === "Image" && c.url?.["@path"] === "/draft/photo")) continue;
      const shot = root.children!.includes("f_shot") ? ["f_shot"] : [], rest = root.children!.filter((i) => i !== "f_shot");
      const first = rest.findIndex((i) => i.startsWith("in_"));
      rest.splice(first < 0 ? 1 : first, 0, "f_photo", ...shot);
      root.children = rest;
      cs.push({ id: "f_photo", component: "Image", variant: "mediumFeature", url: { "@path": "/draft/photo" }, description: "Photo" });
    }
    const list = home?.find((c) => c.id === "list");
    if (list?.item && !list.item.view) list.item.image = "photo";
  }
  const rows = home?.find((c) => c.id === "list");
  if (v.face && rows?.item && !rows.item.view) rows.item.avatar = v.face;
  dated(app, v);
  if (home?.some((c) => c.id === "lock_row")) locked(app);
  return app;
}
/** Lists ticked off again each day, or each week when the rows are for weekdays. */
const DAILY = /\bdaily\b|\broutine\b|\bmornings?\b|\bweekly (reset|rota)\b/i;
/** A tick in such a list counts only in the day (or week) it was made: the row keeps when, and an older tick shows as not done. */
function daily(app: Built, v: Variant, key: string) {
  const on = `${key}On`, now = v.fields.some((x) => x.options?.includes("Mon")) ? C("startOf", { date: C("today"), unit: "week" }) : C("today");
  const ticked = (at: string) => C("and", { values: [P(`${at}${key}`), C("eq", { a: P(`${at}${on}`), b: now })] });
  const each = (x: J, f: (o: J) => J): J => (Array.isArray(x) ? x.map((y) => each(y, f)) : x && typeof x === "object" ? f(Object.fromEntries(Object.entries(x).map(([k, y]) => [k, each(y, f)]))) : x);
  const { utopia: u } = app;
  for (const m of app.messages) if (m.createSurface) m.createSurface.components = each(m.createSurface.components, (o) => (o["@path"] === key ? ticked("") : o));
  u.computed = each(u.computed, (o) => (o.where?.[key] === true ? { ...o, where: { ...o.where, [on]: now } } : o));
  const acts = each(u.actions, (o) => { for (const k of ["item", "with"]) if (o[k] && key in o[k]) o[k][on] = now; return o; });
  if (acts.edit) acts.edit.splice(-1, 0, { set: `/draft/${key}`, to: ticked("/draft/") });
  u.actions = acts;
  u.lists![v.items][on] = "text";
}
/** A step list calls a hook no part defines: take the call out. */
function pruneCall(steps: J[], name: string) {
  for (let i = steps.length - 1; i >= 0; i--) {
    const x = steps[i];
    if (x?.call === name) steps.splice(i, 1);
    else if (x && typeof x === "object") for (const k of ["then", "else", "do"]) if (Array.isArray(x[k])) pruneCall(x[k], name);
  }
}

/** The tick is saved with the row, and the row says it all: `utopia["x-utopia-reminds"]` names its date and title, and native/follow.ts
 *  sets the reminder from them on every change. The save's own notify stays for an older Utopia, marked `follows` so this one skips it. */
function kept(app: Built) {
  const u = app.utopia, ticks: Record<string, string> = {}, repeats: J[] = [];
  let list = "", on = "", title = "", timed: { time: string; lead: number } | undefined;
  /** A step that ticks a row off names the field of the tick. */
  const ticked = (o: J, l: string) => { for (const [k, v] of Object.entries((o.with ?? {}) as J)) if (k !== "remind" && u.lists![l][k] === "bool" && (v === true || (v as J)?.["@call"] === "not")) ticks[l] ??= k; };
  const saves = (o: J) => {
    const l = String(o.add ?? o.patch ?? "").slice(1), row = o.item ?? o.with, text = JSON.stringify(row ?? "");
    if (!u.lists?.[l]) return;
    if (text.includes('"@path":"/draft/')) { row.remind = P("/draft/remind"); u.lists[l].remind = "bool"; list ||= l; }
    if (o.add && text.includes('"@path":"/ui/row/')) repeats.push(o);
    ticked(o, l);
  };
  const drafted = (v: J) => String(v?.["@path"] ?? "").match(/^\/draft\/(\w+)$/)?.[1];
  const notifies = (a: J) => {
    const named = String(a.title.args.value).match(/\$\{\/draft\/(\w+)\}/)?.[1];
    const next = a.at?.args?.date, start = next?.["@call"] === "nextStart" ? (next.args as J).item : undefined; // the agenda's: a time before each start
    const at = drafted(start ? start.date : a.at), time = drafted(start?.time);
    if (at && named) { on = at; title = named; a.follows = true; if (time) timed = { time, lead: -Number(a.at.args.seconds) }; }
    a.id ??= C("formatString", { value: `${u.id}:${String((a.title.args as J).value)}` });
  };
  const steps = (o: J[]) => {
    for (let i = o.length - 1; i >= 0; i--) {
      const x = o[i], a = x?.native === "notify" ? x.args : undefined;
      if (x?.set === "/draft/remind" && x.to === false) o.splice(i, 1); // a form that opened unticked, since the tick was not kept
      else if (a && a.title?.["@call"] === "formatString") notifies(a);
    }
  };
  const walk = (o: J) => {
    if (!o || typeof o !== "object") return;
    saves(o);
    if (Array.isArray(o)) steps(o);
    Object.values(o).forEach(walk);
  };
  for (const [, act] of Object.entries(u.actions ?? {}).sort(([a]) => (a === "save" ? -1 : 0))) walk(act);
  for (const o of repeats) if (String(o.add).slice(1) === list) o.item.remind = P("/ui/row/remind"); // the next one keeps the choice
  if (list && on) (u as J)["x-utopia-reminds"] = { [list]: { on, title, ...timed, ...(ticks[list] && { done: ticks[list] }) } };
}

/** An app that can send a reminder has the tick for it on its forms, and keeps it. */
function asked(app: Built, surface: (id: string) => Comp[]) {
  const reminds = JSON.stringify(app.utopia.actions ?? {}).includes('"/draft/remind"');
  if (!reminds) return;
  kept(app);
  for (const cs of [surface("add"), surface("edit")]) {
    const kids = cs.find((c) => c.id === "root")?.children, at = kids?.findIndex((i) => i === "f_hist_h" || i === "save") ?? -1;
    if (at < 0 || JSON.stringify(cs).includes('"/draft/remind"')) continue;
    kids!.splice(at, 0, "f_remind");
    cs.push({ id: "f_remind", component: "CheckBox", label: "Remind me on the date", value: P("/draft/remind") });
  }
}
const DAY = /(?<!\([^()]*\w: )\$\{(date|due)\}/g, SHOWN = "EEE, MMM d";
/** A row never prints a date as it is stored (2026-12-22), the Sort by chips sort, a reminder the app can send can be switched on, and an app that promises a streak shows it. */
export function dated(app: Built, v: Pick<Variant, "name" | "desc">): Built {
  const surface = (id: string): Comp[] => app.messages.find((m) => m.createSurface?.surfaceId === id)?.createSurface!.components ?? [];
  asked(app, surface);
  const { computed = {}, lists = {}, widget } = app.utopia, own = computed["/view/list"], by = own?.args.by, chips = surface("home").find((c) => c.id === "sorts");
  if (chips && own["@call"] === "sort" && typeof by === "string" && computed["/view/sortBy"]) { // an own list with one fixed order: the chips choose, and that order is what it starts with
    const rows = own.args.list, key = P("/view/sortBy"), was = computed["/view/desc"] as J, sort = C("sort", { list: rows, by: key, desc: P("/view/desc"), numeric: true, locale: "auto" });
    computed["/view/list"] = (JSON.stringify(chips).includes('"_manual"') ? C("if", { condition: C("eq", { a: key, b: "_manual" }), then: rows, else: sort }) : sort) as Call;
    (computed["/view/sortBy"].args as J).then = by;
    computed["/view/desc"] = C("or", { values: [...((own.args as J).desc ? [C("eq", { a: key, b: by })] : []), ...(was?.args?.values ?? []).filter((e: J) => e.args.b !== by)] }) as Call;
    const ui = (app.messages.find((m) => m.createSurface?.surfaceId === "home")!.createSurface as J).dataModel?.ui; if (ui) ui.sort = [by];
  }
  const [list, shape = {}] = Object.entries(lists)[0] ?? [], field = (t: string) => Object.keys(shape).find((k) => shape[k] === t);
  const tiles = surface("home").find((c) => c.id === "stats")?.children, date = field("date"), done = field("bool");
  if (/streak|consecutive/i.test(`${v.name} ${v.desc}`) && tiles && date && !/streak/i.test(Object.keys(computed).join())) {
    computed["/view/s/streak"] = C("streak", { list: done ? C("filter", { list: P(`/${list}`), where: { [done]: true } }) : P(`/${list}`), date }) as Call;
    tiles.splice(0, tiles.length, "st_streak", ...tiles.slice(0, 2));
    surface("home").push({ id: "st_streak", component: "Stat", label: "Streak", value: P("/view/s/streak") });
    widget?.splice(0, widget.length, { label: "Streak", value: "/view/s/streak" }, ...widget.slice(0, 2));
  }
  for (const m of app.messages) for (const c of m.createSurface?.components ?? []) {
    const t = c.component === "Text" ? (c.text as { "@call"?: string; args?: { value?: string; values?: unknown[] } } | undefined) : undefined;
    if (t?.["@call"] === "formatString") t.args!.value = t.args!.value!.replace(DAY, `\${formatDate(value: \${$1}, format: '${SHOWN}')}`);
    if (t?.["@call"] === "concat") t.args!.values = t.args!.values!.map((x) => (["date", "due"].includes(String((x as { "@path"?: unknown } | undefined)?.["@path"])) ? { "@call": "formatDate", args: { value: x, format: SHOWN } } : x));
  }
  return app;
}
