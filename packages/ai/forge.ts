import { shortId } from "@utopia/util/id";
import { amountText } from "@utopia/util/decimal";
import { utcDay } from "@utopia/util/date";
// Spec → Utopia package compiler. A spec is a compact app idea (fields + seed rows); forge lays it out as plain A2UI with the Utopia catalog.
// scripts/forge.mts runs it over specs/*.jsonl; guided generation (ai.ts) has a model fill a spec and forges it on the device.
import { cap } from "@utopia/util/text";
import { CATEGORIES, neededPerms, type Accepts, type UtopiaPackage } from "@utopia/runtime/package";
import { presetOf, type Preset } from "@utopia/runtime/presets";

export type Field = { key: string; label: string; type: "text" | "longtext" | "number" | "choice" | "bool" | "date"; options?: string[]; min?: number; max?: number; unit?: string };
/** `accepts`: which fields take a shared thing (see UtopiaMeta); without it forge picks them for a list or checklist, or a list with a link field. */
export type Spec = { id: string; name: string; icon: string; color: string; category?: string; desc: string; item: string; items: string; fields: Field[]; seed: Record<string, unknown>[]; kind?: "list" | "counter" | "checklist" | "log"; tip?: string; accepts?: Accepts; /** other ways to use this app: each is the spec with these fields changed (an `id` is required), compiled to a preset (packages/runtime/presets.ts), so a variant is never a second copy */ variants?: (Partial<Omit<Spec, "variants">> & { id: string })[] };

const CAT = "https://utopia.dev/catalog/v1";
const P = (path: string) => ({ "@path": path });
const C = (fn: string, args: Record<string, unknown> = {}) => ({ "@call": fn, args });
const fmt = (value: string) => C("formatString", { value });
const txt = (id: string, text: unknown, variant?: string) => ({ id, component: "Text", text, ...(variant ? { variant } : {}) });
const btn = (id: string, label: string, event: string, context?: Record<string, unknown>, variant?: string) => [
  { id, component: "Button", child: `${id}_t`, action: { event: { name: event, ...(context ? { context } : {}) } }, ...(variant ? { variant } : {}) },
  txt(`${id}_t`, label),
];

type Has = { s: Spec; photo: boolean; place: boolean; remind: boolean; person: boolean; scan: boolean };
/** An empty form, and the item a filled one becomes. */
function draftsOf(f: Has) {
  const { s, photo, place, remind, person, scan } = f;
  const blank = (f: Field) => (f.type === "number" ? f.min ?? 0 : f.type === "bool" ? false : f.type === "choice" ? [f.options?.[0] ?? ""] : "");
  const draft = { ...Object.fromEntries(s.fields.map((f) => [f.key, blank(f)])), ...(photo ? { photo: "" } : {}), ...(place ? { place: "" } : {}), ...(remind ? { remind: false } : {}), ...(person ? { contact: "" } : {}), ...(scan ? { code: "" } : {}) };
  const fromDraft = {
    ...Object.fromEntries(s.fields.map((f) => [f.key, f.type === "choice" ? C("first", { value: P(`/draft/${f.key}`) }) : P(`/draft/${f.key}`)])),
    ...(photo ? { photo: P("/draft/photo") } : {}), ...(place ? { place: P("/draft/place") } : {}),
    ...(person ? { contact: P("/draft/contact") } : {}), ...(scan ? { code: P("/draft/code") } : {}), ...(remind ? { remind: P("/draft/remind") } : {}),
  };
  return { draft, fromDraft };
}

/** Which device features suit this kind of thing. */
function featuresOf(s: Spec, hasDate: boolean) {
  // Device features: photos of things, places on a map, reminders for dates, haptics + sharing everywhere.
  const about = `${s.id} ${s.name} ${s.item} ${s.items}`.toLowerCase(), own = (k: string) => s.fields.some((f) => f.key === k);
  // A feature whose key the spec already uses would write a picture, {lat, lng} or a contact over that field ("photo": "Harbour dusk"), so it's left out.
  const photo = PHOTO.test(about) && !own("photo"), place = PLACE.test(about) && !own("place"), remind = hasDate, person = PERSON.test(about) && !own("contact"), scan = !person && SCAN.test(about);
  return { about, photo, place, remind, person, scan };
}
/** Scanning a code fills the name from an open database when there is one for this kind of thing. */
function lookupOf(about: string) {
  if (/\bbooks?\b|audiobook|reading|novel|library-holds/.test(about) && !/salon|appoint|song|stitch|sop|tool|puzzle/.test(about)) return { host: "openlibrary.org", url: "https://openlibrary.org/isbn/${/draft/code}.json", name: "/ui/found/title" };
  if (/pantry|grocer|fridge|snack|food|drink|beer|wine|coffee|tea|supplement|cosmetic|skincare|spice|cheese/.test(about)) return { host: "openfoodfacts.org", url: "https://world.openfoodfacts.org/api/v2/product/${/draft/code}.json?fields=product_name", name: "/ui/found/product/product_name" };
  return null;
}
type Features = ReturnType<typeof featuresOf>;
function permsOf({ photo, scan, place, remind, person }: Features, notes: Field | undefined) {
  return [...new Set(["share", ...(photo || scan ? ["camera"] : []), ...(place || scan ? ["location", "web"].slice(place ? 0 : 1) : []), ...(remind ? ["notify", "calendar"] : []), ...(person ? ["contacts"] : []), ...(notes ? ["microphone"] : [])])];
}
type Shared = { title: Field; date?: Field; kind: string; photo: boolean };
function acceptsOf(s: Spec, { title, date, kind, photo }: Shared) {
  // Things shared from other apps (share sheet, workflows) go in a plain list or checklist, or any list that keeps links; a log of numbers or a counter is no place for them.
  const link = s.fields.find((f) => f !== title && f.type === "text" && /^(url|link|href|website|site)$/i.test(f.key));
  return s.accepts ?? (title.type === "text" && (kind === "list" || kind === "checklist" || link)
    ? { text: title.key, ...(link ? { url: link.key } : {}), ...(photo ? { file: "photo" } : {}), ...(date ? { date: date.key } : {}) } : undefined);
}
/** What the spec calls for: its main fields, and which device features suit it. */
function factsOf(s: Spec, kit: boolean) {
  const title = s.fields.find((f) => f.type === "text") ?? s.fields[0];
  const num = s.fields.find((f) => f.type === "number");
  const choice = s.fields.find((f) => f.type === "choice");
  const bool = s.fields.find((f) => f.type === "bool");
  const date = s.fields.find((f) => f.type === "date");
  const rest = s.fields.filter((f) => f !== title && f.type !== "bool" && f.type !== "longtext");
  const kind = s.kind ?? (bool ? "checklist" : num ? "log" : "list");
  const notes = s.fields.find((f) => f.type === "longtext");
  const features = featuresOf(s, !!date), { about, photo, place, remind, person, scan } = features;
  const lookup = scan ? lookupOf(about) : null, perms = permsOf(features, notes);
  const seed = s.seed.map((r, i) => ({ id: `s${i + 1}`, ...r }));
  // place ({lat, lng}) and contact ({name, phone, email}) are objects, which no field type holds.
  const shape = { ...(remind ? { remind: "bool" } : {}), ...Object.fromEntries(s.fields.map((f) => [f.key, f.type])), ...(photo ? { photo: "image" } : {}), ...(scan ? { code: "text" } : {}) };
  const accepts = acceptsOf(s, { title, date, kind, photo });
  // Dates either look back (a log: trend + this week) or ahead (due dates: soonest first, what's coming).
  const future = !!date && /due|deadline|expir|birthday|renew|event|next|appoint|start|when|trip|depart|return|schedul|plan|until|by\b/i.test(`${date.label} ${date.key}`);
  const back = !!date && !future;
  // fresh for each package: actions share these objects
  const tap = { native: "haptic" }, done = [{ reset: "/draft" }, { set: "/ui/editing", to: "" }, { back: true }];
  const { draft, fromDraft } = draftsOf({ s, photo, place, remind, person, scan });
  return { s, kit, title, num, choice, bool, date, rest, kind, about, photo, place, remind, person, scan, notes, lookup, perms, tap, done, draft, fromDraft, seed, shape, accepts, future, back };
}
type Facts = ReturnType<typeof factsOf>;

/** Looking back: the trend and this week. Looking ahead: what is due soon. */
function timeSums(f: Facts, computed: Record<string, unknown>): void {
  const { s, num, date, kind, future, back } = f;
  const inWeek = (n: number) => ({ [date!.key]: C("addDays", { date: C("startOf", { date: C("today"), unit: "week" }), days: n }) });
  if (back) {
    computed["/view/trend"] = C("daily", { list: P(`/${s.items}`), date: date!.key, ...(num && kind === "log" ? { field: num.key } : {}), days: 14 });
    computed["/view/s/week"] = num && kind === "log"
      ? C("round", { value: C("sum", { list: C("filter", { list: P(`/${s.items}`), above: inWeek(-1), below: inWeek(7) }), field: num.key }), digits: 2 })
      : C("count", { list: P(`/${s.items}`), above: inWeek(-1), below: inWeek(7) });
  }
  if (future) computed["/view/s/soon"] = C("count", { list: P(`/${s.items}`), above: { [date!.key]: C("addDays", { date: C("today"), days: -1 }) }, below: { [date!.key]: C("addDays", { date: C("today"), days: 8 }) } });
}

function computedOf(f: Facts) {
  const { s, title, num, choice, bool, date, back } = f;
  const computed: Record<string, unknown> = {
    "/view/list": C("sort", { by: date ? date.key : title.key, desc: back, list: C("filter", { list: P(`/${s.items}`), search: P("/ui/q"), ...(choice ? { where: { [choice.key]: P("/ui/f/0") } } : {}) }) }),
    "/view/s/count": C("length", { value: P(`/${s.items}`) }),
  };
  if (num) computed["/view/s/total"] = C("round", { value: C("sum", { list: P(`/${s.items}`), field: num.key }), digits: 2 });
  if (num) computed["/view/s/avg"] = C("round", { value: C("avg", { list: P(`/${s.items}`), field: num.key }), digits: 1 });
  if (bool) computed["/view/s/done"] = C("count", { list: P(`/${s.items}`), where: { [bool.key]: true } });
  timeSums(f, computed);
  if (choice) computed["/view/chart"] = num ? C("groupSum", { list: P(`/${s.items}`), by: choice.key, field: num.key }) : C("groupCount", { list: P(`/${s.items}`), field: choice.key });
  return computed;
}

function totalStat(f: Facts) {
  const { num, kind } = f;
  return (num && (kind === "counter" || kind === "log") ? [{ id: "st_total", component: "Stat", label: /^total\b/i.test(num.label) ? num.label : `Total ${num.label}`, value: P("/view/s/total"), ...(num.unit ? { caption: num.unit } : {}) }] : []);
}

/** The numbers on top, three at most. */
function statsOf(f: Facts) {
  const { s, num, bool, kind, future, back } = f;
  return [
    { id: "st_count", component: "Stat", label: cap(s.items), value: P("/view/s/count") },
    ...(bool ? [{ id: "st_done", component: "Stat", label: bool.label, value: fmt(`\${/view/s/done}/\${/view/s/count}`) }] : []),
    ...totalStat(f),
    ...(back ? [{ id: "st_week", component: "Stat", label: "This week", value: P("/view/s/week"), ...(num && kind === "log" && num.unit ? { caption: num.unit } : {}) }] : []),
    ...(future ? [{ id: "st_soon", component: "Stat", label: "Next 7 days", value: P("/view/s/soon") }] : []),
    ...(num ? [{ id: "st_avg", component: "Stat", label: `Avg ${num.label}`, value: P("/view/s/avg"), ...(num.unit ? { caption: num.unit } : {}) }] : []),
  ].slice(0, 3);
}

type Stats = ReturnType<typeof statsOf>;

function rootOf(f: Facts) {
  const { s, kit, choice, bool, date, future, back } = f;
  return { id: "root", component: "Column", children: ["head", ...(s.tip ? ["tip"] : []), "stats", ...(back ? ["trend"] : []), ...(bool ? ["progress"] : []), ...(choice ? ["filters"] : []), "search", "list", "empty", ...(choice ? ["chart"] : []), ...(kit && date ? [future ? "cal" : "heat"] : []), ...(kit && bool ? ["yay"] : [])] };
}

/** Title, buttons, the tip, the numbers and the trend. */
function headOf(f: Facts, stats: Stats) {
  const { s, num, kind, back } = f;
  return [
    { id: "head", component: "Row", align: "center", children: ["title", "share", "add"] },
    { id: "share", component: "Button", variant: "borderless", child: "share_i", action: { event: { name: "share" } }, "@accessibility": { label: `Share ${s.items}` } },
    { id: "share_i", component: "Icon", name: "share" },
    { ...txt("title", `# ${s.name}`), weight: 1 },
    ...btn("add", `+ ${cap(s.item)}`, "new", undefined, "primary"),
    ...(s.tip ? [txt("tip", s.tip, "caption")] : []),
    { id: "stats", component: "Row", children: stats.map((x) => x.id) },
    ...(back ? [{ id: "trend", component: "Chart", variant: "columns", title: num && kind === "log" ? `${num.label} · last 2 weeks` : "Last 2 weeks", data: P("/view/trend") }] : []),
    ...stats,
  ];
}

/** Progress, the calendar or heatmap, and the filters. */
function progressOf(f: Facts) {
  const { s, kit, choice, bool, date, future } = f;
  return [
    ...(bool && kit ? [{ id: "progress", component: "Ring", value: P("/view/s/done"), max: C("if", { condition: P("/view/s/count"), then: P("/view/s/count"), else: 1 }), size: 92, label: fmt(`\${/view/s/done} of \${/view/s/count} ${bool.label.toLowerCase()}`) },
      { id: "yay", component: "Confetti", when: C("and", { values: [P("/view/s/count"), C("eq", { a: P("/view/s/done"), b: P("/view/s/count") })] }) }] : []),
    ...(kit && date ? [future ? { id: "cal", component: "Calendar", data: P(`/${s.items}`), dateKey: date.key, value: P("/ui/day") } : { id: "heat", component: "Heatmap", title: `${cap(s.items)} by day`, data: P(`/${s.items}`), dateKey: date.key, weeks: 12 }] : []),
    ...(bool && !kit ? [{ id: "progress", component: "Progress", value: P("/view/s/done"), max: P("/view/s/count"), label: fmt(`\${/view/s/done} of \${/view/s/count} ${bool.label.toLowerCase()}`) }] : []),
    ...(choice ? [{ id: "filters", component: "ChoicePicker", displayStyle: "chips", value: P("/ui/f"), options: [{ label: "All", value: "" }, ...choice.options!.map((o) => ({ label: o, value: o }))] }] : []),
  ];
}

function rowKidsOf(f: Facts) {
  const { kit, num, choice, bool, kind, photo, person } = f;
  return [...(bool ? ["r_check"] : []), ...(photo ? ["r_photo"] : []), ...(kit && person && !photo ? ["r_av"] : []), "r_info", ...(kit && choice ? ["r_tag"] : []), ...(kind === "counter" && num ? ["r_inc"] : []), "r_edit"];
}
/** What the row holds before its text: the tick, the picture, the avatar and tag. */
function rowExtrasOf(f: Facts) {
  const { kit, title, choice, bool, photo } = f;
  return [
    ...(bool ? [{ id: "r_check", component: "Button", child: "r_check_t", action: { event: { name: "toggle", context: { id: P("id"), v: P(bool.key) } } }, "@accessibility": { label: C("if", { condition: P(bool.key), then: "Done", else: "Not done" }) } }, txt("r_check_t", C("if", { condition: P(bool.key), then: "✓", else: "  " }))] : []),
    ...(photo ? [{ id: "r_photo", component: "Image", variant: "avatar", url: P("photo"), description: fmt(`\${${title.key}}`) }] : []),
    ...(kit ? [{ id: "r_av", component: "Avatar", name: P(title.key), size: 36 }, ...(choice ? [{ id: "r_tag", component: "Badge", text: P(choice.key), tone: "accent" }] : [])] : []),
  ];
}
/** Search, the list, and how one row looks. */
function rowOf(f: Facts) {
  const { s, title, num, rest, kind } = f;
  const meta = rest.map((f) => (f.type === "date" ? `\${formatDate(value: \${${f.key}}, format: 'MMM d')}` : f.type === "number" && f.unit ? `\${${f.key}} ${f.unit}` : `\${${f.key}}`));
  return [
    { id: "search", component: "TextField", label: "Search", placeholder: `Find ${s.items}…`, value: P("/ui/q") },
    { id: "list", component: "List", children: { componentId: "row", path: "/view/list" } },
    { id: "row", component: "Card", child: "r_body" },
    { id: "r_body", component: "Row", align: "center", children: rowKidsOf(f) },
    ...rowExtrasOf(f),
    { id: "r_info", component: "Column", weight: 1, children: ["r_title", ...(meta.length ? ["r_meta"] : [])] },
    txt("r_title", fmt(`**\${${title.key}}**`)),
    ...(meta.length ? [txt("r_meta", fmt(meta.join(" · ")), "caption")] : []),
    ...(kind === "counter" && num ? btn("r_inc", "+1", "bump", { id: P("id"), v: P(num.key) }) : []),
    { id: "r_edit", component: "Button", variant: "borderless", child: "r_edit_t", action: { event: { name: "edit", context: { id: P("id") } } }, "@accessibility": { label: `Edit ${s.item}` } },
    txt("r_edit_t", "Edit"),
  ];
}

/** The chart, and what an empty list says. */
function footOf(f: Facts) {
  const { s, kit, num, choice } = f;
  return [
    ...(choice ? [{ id: "chart", component: kit ? "Plot" : "Chart", ...(kit ? { variant: "donut" } : {}), title: num ? `${num.label} by ${choice.label}` : `By ${choice.label}`, data: P("/view/chart") }] : []),
    txt("empty", C("if", { condition: C("isEmpty", { value: P(`/${s.items}`) }), then: `Nothing here yet — tap “+ ${cap(s.item)}” to add one.`, else: C("if", { condition: C("isEmpty", { value: P("/view/list") }), then: "No matches.", else: "" }) }), "caption"),
  ];
}

function inputOf(f: Facts, field: Field) {
  const { s, date, future } = f;
  const label = (f: Field) => (f.unit ? `${f.label} (${f.unit})` : f.label);
  const input = (f: Field) =>
    f.type === "choice" ? { id: `in_${f.key}`, component: "ChoicePicker", label: f.label, displayStyle: "chips", value: P(`/draft/${f.key}`), options: f.options!.map((o) => ({ label: o, value: o })) }
    : f.type === "bool" ? { id: `in_${f.key}`, component: "CheckBox", label: f.label, value: P(`/draft/${f.key}`) }
    : f.type === "date" ? { id: `in_${f.key}`, component: "DateTimeInput", label: f.label, enableDate: true, quick: f === date && future, value: P(`/draft/${f.key}`) }
    : f.type === "number" && f.max !== undefined && f.max - (f.min ?? 0) <= 100 ? { id: `in_${f.key}`, component: "Slider", label: label(f), min: f.min ?? 0, max: f.max, steps: f.max - (f.min ?? 0), value: P(`/draft/${f.key}`) }
    : { id: `in_${f.key}`, component: "TextField", label: label(f), variant: f.type === "number" ? "number" : f.type === "longtext" ? "longText" : "shortText", value: P(`/draft/${f.key}`) };
  const ex = (f: Field) => (f.type === "text" && typeof s.seed[0]?.[f.key] === "string" ? { placeholder: `e.g. ${s.seed[0][f.key]}` } : {});
  return { ...input(field), ...ex(field) };
}

/** The form, top to bottom. */
function formRootOf(f: Facts, edit: boolean) {
  const { s, title, photo, place, remind, person, scan, notes } = f;
  return { id: "root", component: "Column", children: ["title", ...(photo ? ["f_photo", "f_shot"] : []), ...(scan ? ["f_code", "f_scan", ...(edit ? ["f_look"] : [])] : []),
    ...s.fields.flatMap((f) => [`in_${f.key}`, ...(f === title && person ? ["f_contact", "f_who", ...(edit ? ["f_reach"] : [])] : []), ...(f === notes ? ["f_dict"] : [])]),
    ...(place ? ["f_place", "f_here", ...(edit ? ["f_map"] : [])] : []), ...(remind ? ["f_remind", ...(edit ? ["f_cal"] : [])] : []), "save", ...(edit ? ["del"] : []), "cancel"] };
}

/** The buttons and notes the device features bring. */
function formExtrasOf(f: Facts, edit: boolean) {
  const { title, date, photo, place, remind, person, scan, notes } = f;
  return [
    ...(scan ? [txt("f_code", C("if", { condition: C("isEmpty", { value: P("/draft/code") }), then: "", else: fmt("${/draft/code}") }), "caption"), ...btn("f_scan", "Scan barcode / QR", "scan"),
      ...(edit ? btn("f_look", "Look up code", "look", { code: P("/draft/code") }) : [])] : []),
    ...(person ? [txt("f_contact", C("if", { condition: C("isEmpty", { value: P("/draft/contact") }), then: "", else: fmt("${/draft/contact/phone} ${/draft/contact/email}") }), "caption"), ...btn("f_who", "Pick from contacts", "who"),
      ...(edit ? [{ id: "f_reach", component: "Row", children: ["f_call", "f_text"] }, ...btn("f_call", "Call", "call", { phone: P("/draft/contact/phone") }), ...btn("f_text", "Text", "text", { phone: P("/draft/contact/phone") })] : [])] : []),
    ...(notes ? btn("f_dict", `Dictate ${notes.label.toLowerCase()}`, "dictate") : []),
    ...(remind && edit ? btn("f_cal", "Add to calendar", "calendar", { title: P(`/draft/${title.key}`), at: P(`/draft/${date!.key}`) }) : []),
    ...(photo ? [{ id: "f_photo", component: "Image", variant: "mediumFeature", url: P("/draft/photo"), description: "Photo" }, ...btn("f_shot", "Photo", "photo")] : []),
    ...(place ? [txt("f_place", C("if", { condition: C("isEmpty", { value: P("/draft/place") }), then: "No place saved yet", else: fmt("${/draft/place/lat}, ${/draft/place/lng}") }), "caption"), ...btn("f_here", "Use my location", "here"),
      ...(edit ? btn("f_map", "Open in maps", "map", { lat: P("/draft/place/lat"), lng: P("/draft/place/lng") }) : [])] : []),
    ...(remind ? [{ id: "f_remind", component: "CheckBox", label: `Remind me on the ${date!.label.toLowerCase()}`, value: P("/draft/remind") }] : []),
  ];
}

function formFieldsOf(facts: Facts, edit: boolean) {
  const { s, title } = facts;
  return [
    txt("title", `## ${edit ? "Edit" : "New"} ${s.item}`),
    ...s.fields.map((f) => ({ ...inputOf(facts, f), ...(f === title ? { "@checks": [{ condition: C("required", { value: P(`/draft/${f.key}`) }), message: `${f.label} is required` }] } : {}) })),
    ...btn("save", "Save", "save", undefined, "primary"),
    ...(edit ? btn("del", `Delete ${s.item}`, "remove") : []),
    ...btn("cancel", "Cancel", "cancel", undefined, "borderless"),
  ];
}

const formOf = (f: Facts, edit: boolean) => [formRootOf(f, edit), ...formExtrasOf(f, edit), ...formFieldsOf(f, edit)];

/** Add or change, remind if asked, clear the form. */
function saveOf(f: Facts) {
  const { s, title, date, remind, tap, done, fromDraft } = f;
  return [{ if: C("isEmpty", { value: P(`/draft/${title.key}`) }), then: [{ toast: `${title.label} is required` }], else: [
    { if: C("isEmpty", { value: P("/ui/editing") }), then: [{ add: `/${s.items}`, top: true, item: fromDraft }], else: [{ patch: `/${s.items}`, id: P("/ui/editing"), with: fromDraft }] },
    ...(remind ? [{ if: C("and", { values: [P("/draft/remind"), C("gt", { a: C("daysBetween", { from: C("today"), to: P(`/draft/${date!.key}`) }), b: 0 })] }), then: [
      { native: "notify", args: { title: fmt(`${s.name}: \${/draft/${title.key}}`), body: `${s.name} reminder`, at: P(`/draft/${date!.key}`), follows: true } }, { toast: "Reminder set" }] }] : []),
    tap, ...done, { toast: `${cap(s.item)} saved` }] }];
}

/** Where it is, and showing it on a map. */
function placeActions(f: Facts) {
  const { place, tap } = f;
  return place ? {
    here: [{ native: "location", into: "/draft/place" }, tap],
    map: [{ if: C("isEmpty", { value: P("/$event/lat") }), then: [{ toast: "No place saved for this one" }], else: [{ native: "openUrl", args: fmt("https://maps.google.com/?q=${/$event/lat},${/$event/lng}") }] }],
  } : {};
}

/** Scanning a code, and looking it up. */
function scanActions(f: Facts) {
  const { title, scan, lookup, tap } = f;
  return scan ? {
    scan: [{ native: "scan", into: "/draft/code" }, tap, ...(lookup ? [{ native: "fetch", args: { url: fmt(lookup.url) }, into: "/ui/found" },
      { if: C("and", { values: [C("isEmpty", { value: P(`/draft/${title.key}`) }), C("not", { value: C("isEmpty", { value: P(lookup.name) }) })] }), then: [{ set: `/draft/${title.key}`, to: P(lookup.name) }, { toast: fmt(`Found \${${lookup.name}}`) }] }] : [])],
    look: [{ if: C("isEmpty", { value: P("/$event/code") }), then: [{ toast: "Scan a code first" }], else: [{ native: "openUrl", args: fmt("https://www.google.com/search?q=${/$event/code}") }] }],
  } : {};
}

/** Who it is about, and reaching them. */
function personActions(f: Facts) {
  const { title, person } = f;
  return person ? {
    who: [{ native: "pickContact", into: "/draft/contact" }, { if: C("and", { values: [C("isEmpty", { value: P(`/draft/${title.key}`) }), C("not", { value: C("isEmpty", { value: P("/draft/contact") }) })] }), then: [{ set: `/draft/${title.key}`, to: P("/draft/contact/name") }] }],
    call: [{ if: C("isEmpty", { value: P("/$event/phone") }), then: [{ toast: "No phone number saved — pick from contacts" }], else: [{ native: "call", args: P("/$event/phone") }] }],
    text: [{ if: C("isEmpty", { value: P("/$event/phone") }), then: [{ toast: "No phone number saved — pick from contacts" }], else: [{ native: "sms", args: { phone: P("/$event/phone"), text: "" } }] }],
  } : {};
}

function actionsOf(f: Facts) {
  const { s, title, num, bool, date, kind, photo, remind, notes, tap, done } = f;
  return {
    save: saveOf(f),
    edit: [{ set: "/ui/editing", to: P("/$event/id") }, { set: "/draft", to: C("find", { list: P(`/${s.items}`), id: P("/$event/id") }) }, { go: "edit" }],
    remove: [{ remove: `/${s.items}`, id: P("/ui/editing") }, ...done, { toast: `${cap(s.item)} deleted` }],
    cancel: done,
    share: [{ native: "share", args: C("concat", { values: [`${s.name}\n• `, C("join", { list: C("pluck", { list: P("/view/list"), field: title.key }), sep: "\n• " })] }) }],
    ...(photo ? { photo: [{ native: "pickImage", args: { camera: true }, into: "/draft/photo" }] } : {}),
    ...placeActions(f),
    ...scanActions(f),
    ...personActions(f),
    ...(notes ? { dictate: [{ native: "dictate", into: "/ui/heard" }, { set: `/draft/${notes.key}`, to: C("concat", { values: [P(`/draft/${notes.key}`), C("if", { condition: C("isEmpty", { value: P(`/draft/${notes.key}`) }), then: "", else: " " }), P("/ui/heard")] }) }] } : {}),
    ...(remind ? { calendar: [{ native: "addEvent", args: { title: fmt(`${s.name}: \${/$event/title}`), at: P("/$event/at") }, into: "/ui/added" }, { if: P("/ui/added"), then: [{ toast: "Added to your calendar" }] }] } : {}),
    new: [...done.slice(0, 2), ...(date ? [{ set: `/draft/${date.key}`, to: C("today") }] : []), { go: "add" }],
    ...(bool ? { toggle: [{ patch: `/${s.items}`, id: P("/$event/id"), with: { [bool.key]: C("not", { value: P("/$event/v") }) } }, tap] } : {}),
    ...(kind === "counter" && num ? { bump: [{ patch: `/${s.items}`, id: P("/$event/id"), with: { [num.key]: C("add", { a: P("/$event/v"), b: 1 }) } }, tap] } : {}),
  };
}

/** `kit`: also use the library-backed elements (donut, ring, heatmap, calendar, avatars, badges, confetti). */
export function forge(s: Spec, kit = false) {
  if (["view", "ui", "draft"].includes(s.items)) throw new Error(`items name "${s.items}" is reserved`);
  const f = factsOf(s, kit), stats = statsOf(f);
  const { title, bool, date, remind, lookup, perms, draft, seed, shape, accepts } = f;
  const pkg = {
    name: s.name,
    description: s.desc,
    utopia: {
      v: 1, id: s.id, icon: s.icon, color: s.color, ...(s.category ? { category: s.category } : {}), permissions: perms, ...(lookup ? { hosts: [lookup.host] } : {}), computed: computedOf(f),
      actions: actionsOf(f),
      lists: { [s.items]: shape },
      ...(remind ? { "x-utopia-reminds": { [s.items]: { on: date!.key, title: title.key, ...(bool ? { done: bool.key } : {}) } } } : {}), // native/follow.ts keeps one reminder per row; the save's own call is for an older Utopia
      // Home-screen widget: the stat row's numbers; a checklist shows done out of all.
      widget: stats.map((x) => (x.id === "st_done" ? { label: bool!.label, value: "/view/s/done", of: "/view/s/count" }
        : { label: x.label, value: (x.value as { "@path": string })["@path"], ...("caption" in x && x.caption ? { unit: String(x.caption) } : {}) })),
      ...(/^[A-Za-z0-9_]+$/.test(s.items) ? { shares: [s.items] } : {}), // other apps may read the list, each only after the person allows it (a key with spaces can't be shared)
      sample: [s.items], // its starting rows are sample data (ADR 0089)
      ...(accepts ? { accepts: { [s.items]: accepts } } : {}),
    },
    messages: [
      { version: "1.0", createSurface: { surfaceId: "home", catalogId: CAT, dataModel: { [s.items]: seed, draft, ui: { q: "", f: [""], editing: "", heard: "", added: "", found: {}, ...(kit ? { day: "" } : {}) }, view: {} }, components: [rootOf(f), ...headOf(f, stats), ...progressOf(f), ...rowOf(f), ...footOf(f)] } },
      { version: "1.0", createSurface: { surfaceId: "add", catalogId: CAT, components: formOf(f, false) } },
      { version: "1.0", createSurface: { surfaceId: "edit", catalogId: CAT, components: formOf(f, true) } },
    ],
  };
  const need = neededPerms(pkg as unknown as UtopiaPackage); // declare only what an op uses: the lint refuses an unused one
  pkg.utopia.permissions = pkg.utopia.permissions.filter((x) => need.has(x));
  return pkg;
}
const PHOTO = /plant|garden|wine|beer|coffee|tea|book|recipe|meal|dish|wardrobe|closet|outfit|cloth|receipt|collect|card|coin|stamp|pet|dog|cat|car|bike|art|sketch|craft|furniture|inventory|gift|toy|lego|shoe|sneaker|watch|vinyl|record|cheese|whisk|cocktail|bake|cake|bread|bird|rock|shell|tattoo|skin|mole|warranty|repair|pantry|fridge|lumber|tool|photo|thing|item/;
const PLACE = /spot|place|restaurant|cafe|bar\b|hike|trail|trip|travel|visit|park|beach|camp|fish|bird|route|city|museum|gallery|venue|picnic|surf|ski|climb|landmark|view|walk|run\b|ride|pub|brewer|shop|store|market/;
const PERSON = /contact|client|friend|people|person|guest|lead|network|alumni|referral|mentor|tenant|student|player|neighbor|vendor|supplier|candidate|recruit|family|sitter|tutor|coach|doctor|dentist|birthday|santa|outreach|crm|customer|member|roster|attendee|rsvp|invite|volunteer|landlord|contractor|plumber|babysit/;
const SCAN = /book(?!ing)|wine|beer|pantry|inventory|product|barcode|grocer|vinyl|record|board.?game|video.?game|warranty|package|parcel|ticket|coupon|loyalty|asset|library|whisk|medic|pill|supplement|cosmetic|skincare|lego|collect|spare|parts|stock/;

// --- Guided generation: a model fills this small spec (its output held to the schema), then forge builds the app. Small enough for on-device models. ---

const TYPES = ["text", "longtext", "number", "choice", "bool", "date"] as const;
const str = { type: "string" };
/** The spec as a strict JSON Schema: every key required, no extras, seed rows as strings in field order (strict schemas can't have free keys). */
export const SPEC_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["name", "icon", "color", "category", "desc", "item", "items", "kind", "tip", "fields", "seed"],
  properties: {
    name: str, icon: str, color: str, desc: str, item: str, items: str, tip: str,
    category: { type: "string", enum: [...CATEGORIES] },
    kind: { type: "string", enum: ["list", "checklist", "log", "counter"] },
    fields: { type: "array", items: { type: "object", additionalProperties: false, required: ["key", "label", "type", "options", "unit"],
      properties: { key: str, label: str, type: { type: "string", enum: [...TYPES] }, options: { type: "array", items: str }, unit: str } } },
    seed: { type: "array", items: { type: "array", items: str } },
  },
};

export const SPEC_PROMPT = `Design a small personal tracking app as JSON. Keys:
name: 1-3 words. icon: a Material Design Icons name (lowercase, hyphens). color: hex like #3b9de0. category: one of ${CATEGORIES.join(", ")}. desc: one sentence.
item / items: what one entry is called, singular and plural, one lowercase word each (e.g. "drink" / "drinks").
kind: list (things to keep), checklist (things to do; has a bool field), log (dated entries with a number), counter (tap +1 on a number).
tip: one short hint shown on top.
fields: 2-5 fields. The first is a text field naming the entry. key: lowercase word. type: text, longtext, number, choice, bool or date. options: the choices for a choice field, else []. unit: for a number (e.g. "km"), else "".
seed: 3 example entries, each an array of strings in field order (dates as YYYY-MM-DD, bools as true/false, choices from options).
Example: {"name":"Water","icon":"water-outline","color":"#3b9de0","category":"Health","desc":"Count glasses of water.","item":"drink","items":"drinks","kind":"counter","tip":"Tap +1 after each glass.","fields":[{"key":"name","label":"Drink","type":"text","options":[],"unit":""},{"key":"glasses","label":"Glasses","type":"number","options":[],"unit":"glasses"}],"seed":[["Morning water","3"],["Tea","2"],["After gym","1"]]}
Reply with the JSON only.`;

const word = (s: string, or: string) => (String(s ?? "").toLowerCase().match(/[a-z][a-z0-9]*/g) ?? []).join("_").slice(0, 24) || or;
type Filled = { name: string; icon: string; color: string; category: string; desc: string; item: string; items: string; kind: string; tip: string; fields: { key: string; label: string; type: string; options: string[]; unit: string }[]; seed: string[][] };

/** A model's spec → a forge spec, mended where a small model slips: names made into keys, values typed, a text field first. */
export function fromFilled(f: Filled, today = utcDay()): Spec {
  const keys = new Set<string>();
  let fields: Field[] = (f.fields ?? []).slice(0, 6).map((x, i) => {
    let key = word(x.key || x.label, `f${i}`);
    while (keys.has(key)) key += "2";
    keys.add(key);
    const type = (TYPES as readonly string[]).includes(x.type) ? (x.type as Field["type"]) : "text";
    const options = [...new Set((x.options ?? []).map(String).filter(Boolean))].slice(0, 8);
    return { key, label: String(x.label || key), type: type === "choice" && !options.length ? "text" : type, ...(type === "choice" && options.length ? { options } : {}), ...(type === "number" && x.unit ? { unit: String(x.unit) } : {}) };
  });
  const made = !fields.some((x) => x.type === "text"); // no text field: one is added, and the example rows get names
  if (made) fields = [{ key: keys.has("name") ? "title" : "name", label: "Name", type: "text" }, ...fields];
  else fields = [...fields.filter((x) => x.type === "text").slice(0, 1), ...fields.filter((x, _, a) => x !== a.find((y) => y.type === "text"))];
  const order = (f.fields ?? []).map((x, i) => word(x.key || x.label, `f${i}`));
  const value = (x: Field, v: string | undefined) =>
    x.type === "number" ? Number(amountText(v) ?? 0) : x.type === "bool" ? /^(true|yes|1|✓|done)$/i.test(String(v)) : x.type === "date" ? (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !Number.isNaN(Date.parse(String(v))) ? String(v) : today)
    : x.type === "choice" ? (x.options!.includes(String(v)) ? String(v) : x.options![0]) : String(v ?? "");
  let items = word(f.items, "entries"), item = word(f.item, "entry");
  const when = fields.find((x) => x.type === "date");
  const seed = (f.seed ?? []).slice(0, 6).map((row) => Object.fromEntries(fields.map((x) => [x.key, value(x, row?.[order.indexOf(x.key)])])))
    .map((r, i) => (made ? { ...r, [fields[0].key]: when ? `${cap(item)} on ${r[when.key]}` : `${cap(item)} ${i + 1}` } : r))
    .filter((r) => r[fields[0].key]);
  if (["view", "ui", "draft"].includes(items) || items === item) items = `${item}_list`;
  const name = String(f.name || "My App").slice(0, 30);
  return {
    id: `${word(name, "app").replace(/_/g, "-")}-${shortId(4)}`, name, icon: String(f.icon || "creation").slice(0, 32),
    color: /^#[0-9a-f]{6}$/i.test(f.color) ? f.color : "#5b7cfa", category: (CATEGORIES as readonly string[]).includes(f.category) ? f.category : undefined,
    desc: String(f.desc || name), item, items, fields, seed, kind: ["list", "checklist", "log", "counter"].includes(f.kind) ? (f.kind as Spec["kind"]) : undefined, ...(f.tip ? { tip: String(f.tip) } : {}),
  };
}

/** The presets a spec's `variants` describe: the same patch format hand-written presets use, from the base app to the variant forged from the same spec with the changes laid over it. */
export const variantsOf = (s: Spec, kit = false): Record<string, Preset> => {
  const { variants = [], ...base } = s, made = forge(base, kit) as unknown as UtopiaPackage;
  return Object.fromEntries(variants.map((v) => [v.id, presetOf(made, forge({ ...base, ...v }, kit) as unknown as UtopiaPackage)]));
};
