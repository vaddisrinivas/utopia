// Spec → Utopia package compiler. `tsx scripts/forge.mts specs/*.jsonl` writes apps/<id>.utopia.json.
// A spec is a compact app idea (fields + seed rows); forge lays it out as plain A2UI with the Utopia catalog.
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { check } from "../src/utopia/package";

type Field = { key: string; label: string; type: "text" | "longtext" | "number" | "choice" | "bool" | "date"; options?: string[]; min?: number; max?: number; unit?: string };
type Spec = { id: string; name: string; icon: string; color: string; desc: string; item: string; items: string; fields: Field[]; seed: Record<string, unknown>[]; kind?: "list" | "counter" | "checklist" | "log"; tip?: string };

const CAT = "https://utopia.dev/catalog/v1";
const P = (path: string) => ({ "@path": path });
const C = (fn: string, args: Record<string, unknown> = {}) => ({ "@call": fn, args });
const fmt = (value: string) => C("formatString", { value });
const txt = (id: string, text: unknown, variant?: string) => ({ id, component: "Text", text, ...(variant ? { variant } : {}) });
const btn = (id: string, label: string, event: string, context?: Record<string, unknown>, variant?: string) => [
  { id, component: "Button", child: `${id}_t`, action: { event: { name: event, ...(context ? { context } : {}) } }, ...(variant ? { variant } : {}) },
  txt(`${id}_t`, label),
];

/** `kit`: also use the library-backed elements (donut, ring, heatmap, calendar, avatars, badges, confetti). */
export function forge(s: Spec, kit = false) {
  if (["view", "ui", "draft"].includes(s.items)) throw new Error(`items name "${s.items}" is reserved`);
  const title = s.fields.find((f) => f.type === "text") ?? s.fields[0];
  const num = s.fields.find((f) => f.type === "number");
  const choice = s.fields.find((f) => f.type === "choice");
  const bool = s.fields.find((f) => f.type === "bool");
  const date = s.fields.find((f) => f.type === "date");
  const rest = s.fields.filter((f) => f !== title && f.type !== "bool" && f.type !== "longtext");
  const kind = s.kind ?? (bool ? "checklist" : num ? "log" : "list");
  // Device features: photos of things, places on a map, reminders for dates, haptics + sharing everywhere.
  const about = `${s.id} ${s.name} ${s.item} ${s.items}`.toLowerCase();
  const photo = PHOTO.test(about), place = PLACE.test(about), remind = !!date, person = PERSON.test(about), scan = !person && SCAN.test(about);
  const notes = s.fields.find((f) => f.type === "longtext");
  // Scanning a code fills the name from an open database when there is one for this kind of thing.
  const lookup = !scan ? null : /\bbooks?\b|audiobook|reading|novel|library-holds/.test(about) && !/salon|appoint|song|stitch|sop|tool|puzzle/.test(about) ? { host: "openlibrary.org", url: "https://openlibrary.org/isbn/${/draft/code}.json", name: "/ui/found/title" }
    : /pantry|grocer|fridge|snack|food|drink|beer|wine|coffee|tea|supplement|cosmetic|skincare|spice|cheese/.test(about) ? { host: "openfoodfacts.org", url: "https://world.openfoodfacts.org/api/v2/product/${/draft/code}.json?fields=product_name", name: "/ui/found/product/product_name" } : null;
  const perms = [...new Set(["share", ...(photo || scan ? ["camera"] : []), ...(place || scan ? ["location", "web"].slice(place ? 0 : 1) : []), ...(remind ? ["notify", "calendar"] : []), ...(person ? ["contacts"] : []), ...(notes ? ["microphone"] : [])])];
  const tap = { native: "haptic" };

  const blank = (f: Field) => (f.type === "number" ? f.min ?? 0 : f.type === "bool" ? false : f.type === "choice" ? [f.options?.[0] ?? ""] : "");
  const draft = { ...Object.fromEntries(s.fields.map((f) => [f.key, blank(f)])), ...(photo ? { photo: "" } : {}), ...(place ? { place: "" } : {}), ...(remind ? { remind: false } : {}), ...(person ? { contact: "" } : {}), ...(scan ? { code: "" } : {}) };
  const fromDraft = {
    ...Object.fromEntries(s.fields.map((f) => [f.key, f.type === "choice" ? C("first", { value: P(`/draft/${f.key}`) }) : P(`/draft/${f.key}`)])),
    ...(photo ? { photo: P("/draft/photo") } : {}), ...(place ? { place: P("/draft/place") } : {}),
    ...(person ? { contact: P("/draft/contact") } : {}), ...(scan ? { code: P("/draft/code") } : {}),
  };
  const seed = s.seed.map((r, i) => ({ id: `s${i + 1}`, ...r }));

  // Dates either look back (a log: trend + this week) or ahead (due dates: soonest first, what's coming).
  const future = !!date && /due|deadline|expir|birthday|renew|event|next|appoint|start|when|trip|depart|return|schedul|plan|until|by\b/i.test(`${date.label} ${date.key}`);
  const back = !!date && !future;
  const computed: Record<string, unknown> = {
    "/view/list": C("sort", { by: date ? date.key : title.key, desc: back, list: C("filter", { list: P(`/${s.items}`), search: P("/ui/q"), ...(choice ? { where: { [choice.key]: P("/ui/f/0") } } : {}) }) }),
    "/view/s/count": C("length", { value: P(`/${s.items}`) }),
  };
  if (num) computed["/view/s/total"] = C("round", { value: C("sum", { list: P(`/${s.items}`), field: num.key }), digits: 2 });
  if (num) computed["/view/s/avg"] = C("round", { value: C("avg", { list: P(`/${s.items}`), field: num.key }), digits: 1 });
  if (bool) computed["/view/s/done"] = C("count", { list: P(`/${s.items}`), where: { [bool.key]: true } });
  const weekAgo = C("addDays", { date: C("today"), days: -7 });
  if (back) {
    computed["/view/trend"] = C("daily", { list: P(`/${s.items}`), date: date!.key, ...(num && kind === "log" ? { field: num.key } : {}), days: 14 });
    computed["/view/s/week"] = num && kind === "log"
      ? C("round", { value: C("sum", { list: C("filter", { list: P(`/${s.items}`), above: { [date!.key]: weekAgo } }), field: num.key }), digits: 2 })
      : C("count", { list: P(`/${s.items}`), above: { [date!.key]: weekAgo } });
  }
  if (future) computed["/view/s/soon"] = C("count", { list: P(`/${s.items}`), above: { [date!.key]: C("addDays", { date: C("today"), days: -1 }) }, below: { [date!.key]: C("addDays", { date: C("today"), days: 8 }) } });
  if (choice) computed["/view/chart"] = num ? C("groupSum", { list: P(`/${s.items}`), by: choice.key, field: num.key }) : C("groupCount", { list: P(`/${s.items}`), field: choice.key });

  const stats = [
    { id: "st_count", component: "Stat", label: cap(s.items), value: P("/view/s/count") },
    ...(bool ? [{ id: "st_done", component: "Stat", label: bool.label, value: fmt(`\${/view/s/done}/\${/view/s/count}`) }] : []),
    ...(num && (kind === "counter" || kind === "log") ? [{ id: "st_total", component: "Stat", label: `Total ${num.label}`, value: P("/view/s/total"), ...(num.unit ? { caption: num.unit } : {}) }] : []),
    ...(back ? [{ id: "st_week", component: "Stat", label: "This week", value: P("/view/s/week"), ...(num && kind === "log" && num.unit ? { caption: num.unit } : {}) }] : []),
    ...(future ? [{ id: "st_soon", component: "Stat", label: "Next 7 days", value: P("/view/s/soon") }] : []),
    ...(num ? [{ id: "st_avg", component: "Stat", label: `Avg ${num.label}`, value: P("/view/s/avg"), ...(num.unit ? { caption: num.unit } : {}) }] : []),
  ].slice(0, 3);

  const meta = rest.map((f) => (f.type === "date" ? `\${formatDate(value: \${${f.key}}, format: 'MMM d')}` : f.type === "number" && f.unit ? `\${${f.key}} ${f.unit}` : `\${${f.key}}`));
  const rowKids = [...(bool ? ["r_check"] : []), ...(photo ? ["r_photo"] : []), ...(kit && person && !photo ? ["r_av"] : []), "r_info", ...(kit && choice ? ["r_tag"] : []), ...(kind === "counter" && num ? ["r_inc"] : []), "r_edit"];
  const home = [
    { id: "root", component: "Column", children: ["head", ...(s.tip ? ["tip"] : []), "stats", ...(back ? ["trend"] : []), ...(bool ? ["progress"] : []), ...(choice ? ["filters"] : []), "search", "list", "empty", ...(choice ? ["chart"] : []), ...(kit && date ? [future ? "cal" : "heat"] : []), ...(kit && bool ? ["yay"] : [])] },
    { id: "head", component: "Row", align: "center", children: ["title", "share", "add"] },
    { id: "share", component: "Button", variant: "borderless", child: "share_i", action: { event: { name: "share" } }, "@accessibility": { label: `Share ${s.items}` } },
    { id: "share_i", component: "Icon", name: "share" },
    { ...txt("title", `# ${s.icon} ${s.name}`), weight: 1 },
    ...btn("add", `+ ${cap(s.item)}`, "new", undefined, "primary"),
    ...(s.tip ? [txt("tip", s.tip, "caption")] : []),
    { id: "stats", component: "Row", children: stats.map((x) => x.id) },
    ...(back ? [{ id: "trend", component: "Chart", variant: "columns", title: num && kind === "log" ? `${num.label} · last 2 weeks` : "Last 2 weeks", data: P("/view/trend") }] : []),
    ...stats,
    ...(bool && kit ? [{ id: "progress", component: "Ring", value: P("/view/s/done"), max: C("if", { condition: P("/view/s/count"), then: P("/view/s/count"), else: 1 }), size: 92, label: fmt(`\${/view/s/done} of \${/view/s/count} ${bool.label.toLowerCase()}`) },
      { id: "yay", component: "Confetti", when: C("and", { values: [P("/view/s/count"), C("eq", { a: P("/view/s/done"), b: P("/view/s/count") })] }) }] : []),
    ...(kit && date ? [future ? { id: "cal", component: "Calendar", data: P(`/${s.items}`), dateKey: date.key, value: P("/ui/day") } : { id: "heat", component: "Heatmap", title: `${cap(s.items)} by day`, data: P(`/${s.items}`), dateKey: date.key, weeks: 12 }] : []),
    ...(bool && !kit ? [{ id: "progress", component: "Progress", value: P("/view/s/done"), max: P("/view/s/count"), label: fmt(`\${/view/s/done} of \${/view/s/count} ${bool.label.toLowerCase()}`) }] : []),
    ...(choice ? [{ id: "filters", component: "ChoicePicker", displayStyle: "chips", value: P("/ui/f"), options: [{ label: "All", value: "" }, ...choice.options!.map((o) => ({ label: o, value: o }))] }] : []),
    { id: "search", component: "TextField", label: "Search", placeholder: `Find ${s.items}…`, value: P("/ui/q") },
    { id: "list", component: "List", children: { componentId: "row", path: "/view/list" } },
    { id: "row", component: "Card", child: "r_body" },
    { id: "r_body", component: "Row", align: "center", children: rowKids },
    ...(bool ? [{ id: "r_check", component: "Button", child: "r_check_t", action: { event: { name: "toggle", context: { id: P("id"), v: P(bool.key) } } } }, txt("r_check_t", C("if", { condition: P(bool.key), then: "✓", else: "  " }))] : []),
    ...(photo ? [{ id: "r_photo", component: "Image", variant: "avatar", url: P("photo"), description: fmt(`\${${title.key}}`) }] : []),
    ...(kit ? [{ id: "r_av", component: "Avatar", name: P(title.key), size: 36 }, ...(choice ? [{ id: "r_tag", component: "Badge", text: P(choice.key), tone: "accent" }] : [])] : []),
    { id: "r_info", component: "Column", weight: 1, children: ["r_title", ...(meta.length ? ["r_meta"] : [])] },
    txt("r_title", fmt(`**\${${title.key}}**`)),
    ...(meta.length ? [txt("r_meta", fmt(meta.join(" · ")), "caption")] : []),
    ...(kind === "counter" && num ? btn("r_inc", "+1", "bump", { id: P("id"), v: P(num.key) }) : []),
    { id: "r_edit", component: "Button", variant: "borderless", child: "r_edit_t", action: { event: { name: "edit", context: { id: P("id") } } }, "@accessibility": { label: `Edit ${s.item}` } },
    txt("r_edit_t", "Edit"),
    ...(choice ? [{ id: "chart", component: kit ? "Plot" : "Chart", ...(kit ? { variant: "donut" } : {}), title: num ? `${num.label} by ${choice.label}` : `By ${choice.label}`, data: P("/view/chart") }] : []),
    txt("empty", C("if", { condition: C("isEmpty", { value: P(`/${s.items}`) }), then: `Nothing here yet — tap “+ ${cap(s.item)}” to add one.`, else: C("if", { condition: C("isEmpty", { value: P("/view/list") }), then: "No matches.", else: "" }) }), "caption"),
  ];

  const label = (f: Field) => (f.unit ? `${f.label} (${f.unit})` : f.label);
  const input = (f: Field) =>
    f.type === "choice" ? { id: `in_${f.key}`, component: "ChoicePicker", label: f.label, displayStyle: "chips", value: P(`/draft/${f.key}`), options: f.options!.map((o) => ({ label: o, value: o })) }
    : f.type === "bool" ? { id: `in_${f.key}`, component: "CheckBox", label: f.label, value: P(`/draft/${f.key}`) }
    : f.type === "date" ? { id: `in_${f.key}`, component: "DateTimeInput", label: f.label, enableDate: true, value: P(`/draft/${f.key}`) }
    : f.type === "number" && f.max !== undefined && f.max - (f.min ?? 0) <= 100 ? { id: `in_${f.key}`, component: "Slider", label: label(f), min: f.min ?? 0, max: f.max, steps: f.max - (f.min ?? 0), value: P(`/draft/${f.key}`) }
    : { id: `in_${f.key}`, component: "TextField", label: label(f), variant: f.type === "number" ? "number" : f.type === "longtext" ? "longText" : "shortText", value: P(`/draft/${f.key}`) };
  const ex = (f: Field) => (f.type === "text" && typeof s.seed[0]?.[f.key] === "string" ? { placeholder: `e.g. ${s.seed[0][f.key]}` } : {});
  const form = (edit: boolean) => [
    { id: "root", component: "Column", children: ["title", ...(photo ? ["f_photo", "f_shot"] : []), ...(scan ? ["f_code", "f_scan", ...(edit ? ["f_look"] : [])] : []),
      ...s.fields.flatMap((f) => [`in_${f.key}`, ...(f === title && person ? ["f_contact", "f_who", ...(edit ? ["f_reach"] : [])] : []), ...(f === notes ? ["f_dict"] : [])]),
      ...(place ? ["f_place", "f_here", ...(edit ? ["f_map"] : [])] : []), ...(remind ? ["f_remind", ...(edit ? ["f_cal"] : [])] : []), "save", ...(edit ? ["del"] : []), "cancel"] },
    ...(scan ? [txt("f_code", C("if", { condition: C("isEmpty", { value: P("/draft/code") }), then: "", else: fmt("🔳 ${/draft/code}") }), "caption"), ...btn("f_scan", "🔳 Scan barcode / QR", "scan"),
      ...(edit ? btn("f_look", "🔎 Look up code", "look", { code: P("/draft/code") }) : [])] : []),
    ...(person ? [txt("f_contact", C("if", { condition: C("isEmpty", { value: P("/draft/contact") }), then: "", else: fmt("👤 ${/draft/contact/phone} ${/draft/contact/email}") }), "caption"), ...btn("f_who", "👤 Pick from contacts", "who"),
      ...(edit ? [{ id: "f_reach", component: "Row", children: ["f_call", "f_text"] }, ...btn("f_call", "📞 Call", "call", { phone: P("/draft/contact/phone") }), ...btn("f_text", "💬 Text", "text", { phone: P("/draft/contact/phone") })] : [])] : []),
    ...(notes ? btn("f_dict", `🎙 Dictate ${notes.label.toLowerCase()}`, "dictate") : []),
    ...(remind && edit ? btn("f_cal", "📅 Add to calendar", "calendar", { title: P(`/draft/${title.key}`), at: P(`/draft/${date!.key}`) }) : []),
    ...(photo ? [{ id: "f_photo", component: "Image", variant: "mediumFeature", url: P("/draft/photo"), description: "Photo" }, ...btn("f_shot", "📷 Photo", "photo")] : []),
    ...(place ? [txt("f_place", C("if", { condition: C("isEmpty", { value: P("/draft/place") }), then: "No place saved yet", else: fmt("📍 ${/draft/place/lat}, ${/draft/place/lng}") }), "caption"), ...btn("f_here", "📍 Use my location", "here"),
      ...(edit ? btn("f_map", "🗺 Open in maps", "map", { lat: P("/draft/place/lat"), lng: P("/draft/place/lng") }) : [])] : []),
    ...(remind ? [{ id: "f_remind", component: "CheckBox", label: `🔔 Remind me on the ${date!.label.toLowerCase()}`, value: P("/draft/remind") }] : []),
    txt("title", `## ${edit ? "Edit" : "New"} ${s.item}`),
    ...s.fields.map((f) => ({ ...input(f), ...ex(f), ...(f === title ? { "@checks": [{ condition: C("required", { value: P(`/draft/${f.key}`) }), message: `${f.label} is required` }] } : {}) })),
    ...btn("save", "Save", "save", undefined, "primary"),
    ...(edit ? btn("del", `Delete ${s.item}`, "remove") : []),
    ...btn("cancel", "Cancel", "cancel", undefined, "borderless"),
  ];

  const done = [{ reset: "/draft" }, { set: "/ui/editing", to: "" }, { back: true }];
  return {
    name: s.name,
    description: s.desc,
    utopia: {
      v: 1, id: s.id, icon: s.icon, color: s.color, permissions: perms, ...(lookup ? { hosts: [lookup.host] } : {}), computed,
      actions: {
        save: [{ if: C("isEmpty", { value: P(`/draft/${title.key}`) }), then: [{ toast: `${title.label} is required` }], else: [
          { if: C("isEmpty", { value: P("/ui/editing") }), then: [{ add: `/${s.items}`, top: true, item: fromDraft }], else: [{ patch: `/${s.items}`, id: P("/ui/editing"), with: fromDraft }] },
          ...(remind ? [{ if: C("and", { values: [P("/draft/remind"), C("gt", { a: C("daysBetween", { from: C("today"), to: P(`/draft/${date!.key}`) }), b: 0 })] }), then: [
            { native: "notify", args: { title: fmt(`${s.icon} \${/draft/${title.key}}`), body: `${s.name} reminder`, at: P(`/draft/${date!.key}`) } }, { toast: "🔔 Reminder set" }] }] : []),
          tap, ...done, { toast: `${cap(s.item)} saved` }] }],
        edit: [{ set: "/ui/editing", to: P("/$event/id") }, { set: "/draft", to: C("find", { list: P(`/${s.items}`), id: P("/$event/id") }) }, { go: "edit" }],
        remove: [{ remove: `/${s.items}`, id: P("/ui/editing") }, ...done, { toast: `${cap(s.item)} deleted` }],
        cancel: done,
        share: [{ native: "share", args: C("concat", { values: [`${s.icon} ${s.name}\n• `, C("join", { list: C("pluck", { list: P("/view/list"), field: title.key }), sep: "\n• " })] }) }],
        ...(photo ? { photo: [{ native: "pickImage", args: { camera: true }, into: "/draft/photo" }] } : {}),
        ...(place ? {
          here: [{ native: "location", into: "/draft/place" }, tap],
          map: [{ if: C("isEmpty", { value: P("/$event/lat") }), then: [{ toast: "No place saved for this one" }], else: [{ native: "openUrl", args: fmt("https://maps.google.com/?q=${/$event/lat},${/$event/lng}") }] }],
        } : {}),
        ...(scan ? {
          scan: [{ native: "scan", into: "/draft/code" }, tap, ...(lookup ? [{ native: "fetch", args: { url: fmt(lookup.url) }, into: "/ui/found" },
            { if: C("and", { values: [C("isEmpty", { value: P(`/draft/${title.key}`) }), C("not", { value: C("isEmpty", { value: P(lookup.name) }) })] }), then: [{ set: `/draft/${title.key}`, to: P(lookup.name) }, { toast: fmt(`Found \${${lookup.name}}`) }] }] : [])],
          look: [{ if: C("isEmpty", { value: P("/$event/code") }), then: [{ toast: "Scan a code first" }], else: [{ native: "openUrl", args: fmt("https://www.google.com/search?q=${/$event/code}") }] }],
        } : {}),
        ...(person ? {
          who: [{ native: "pickContact", into: "/draft/contact" }, { if: C("and", { values: [C("isEmpty", { value: P(`/draft/${title.key}`) }), C("not", { value: C("isEmpty", { value: P("/draft/contact") }) })] }), then: [{ set: `/draft/${title.key}`, to: P("/draft/contact/name") }] }],
          call: [{ if: C("isEmpty", { value: P("/$event/phone") }), then: [{ toast: "No phone number saved — pick from contacts" }], else: [{ native: "call", args: P("/$event/phone") }] }],
          text: [{ if: C("isEmpty", { value: P("/$event/phone") }), then: [{ toast: "No phone number saved — pick from contacts" }], else: [{ native: "sms", args: { phone: P("/$event/phone"), text: "" } }] }],
        } : {}),
        ...(notes ? { dictate: [{ native: "dictate", into: "/ui/heard" }, { set: `/draft/${notes.key}`, to: C("concat", { values: [P(`/draft/${notes.key}`), C("if", { condition: C("isEmpty", { value: P(`/draft/${notes.key}`) }), then: "", else: " " }), P("/ui/heard")] }) }] } : {}),
        ...(remind ? { calendar: [{ native: "addEvent", args: { title: fmt(`${s.icon} \${/$event/title}`), at: P("/$event/at") }, into: "/ui/added" }, { if: P("/ui/added"), then: [{ toast: "📅 Added to your calendar" }] }] } : {}),
        new: [...(date ? [{ set: `/draft/${date.key}`, to: C("today") }] : []), { go: "add" }],
        ...(bool ? { toggle: [{ patch: `/${s.items}`, id: P("/$event/id"), with: { [bool.key]: C("not", { value: P("/$event/v") }) } }, tap] } : {}),
        ...(kind === "counter" && num ? { bump: [{ patch: `/${s.items}`, id: P("/$event/id"), with: { [num.key]: C("add", { a: P("/$event/v"), b: 1 }) } }, tap] } : {}),
      },
    },
    messages: [
      { version: "1.0", createSurface: { surfaceId: "home", catalogId: CAT, dataModel: { [s.items]: seed, draft, ui: { q: "", f: [""], editing: "", heard: "", added: "", found: {}, ...(kit ? { day: "" } : {}) }, view: {} }, components: home } },
      { version: "1.0", createSurface: { surfaceId: "add", catalogId: CAT, components: form(false) } },
      { version: "1.0", createSurface: { surfaceId: "edit", catalogId: CAT, components: form(true) } },
    ],
  };
}
const PHOTO = /plant|garden|wine|beer|coffee|tea|book|recipe|meal|dish|wardrobe|closet|outfit|cloth|receipt|collect|card|coin|stamp|pet|dog|cat|car|bike|art|sketch|craft|furniture|inventory|gift|toy|lego|shoe|sneaker|watch|vinyl|record|cheese|whisk|cocktail|bake|cake|bread|bird|rock|shell|tattoo|skin|mole|warranty|repair|pantry|fridge|lumber|tool|photo|thing|item/;
const PLACE = /spot|place|restaurant|cafe|bar\b|hike|trail|trip|travel|visit|park|beach|camp|fish|bird|route|city|museum|gallery|venue|picnic|surf|ski|climb|landmark|view|walk|run\b|ride|pub|brewer|shop|store|market/;
const PERSON = /contact|client|friend|people|person|guest|lead|network|alumni|referral|mentor|tenant|student|player|neighbor|vendor|supplier|candidate|recruit|family|sitter|tutor|coach|doctor|dentist|birthday|santa|outreach|crm|customer|member|roster|attendee|rsvp|invite|volunteer|landlord|contractor|plumber|babysit/;
const SCAN = /book(?!ing)|wine|beer|pantry|inventory|product|barcode|grocer|vinyl|record|board.?game|video.?game|warranty|package|parcel|ticket|coupon|loyalty|asset|library|whisk|medic|pill|supplement|cosmetic|skincare|lego|collect|spare|parts|stock/;
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

if (process.argv[1]?.endsWith("forge.mts")) {
  let ok = 0;
  const seen = new Set<string>(readFileSync("specs/improved.txt", "utf8").split("\n").filter(Boolean)); // AI-improved: don't overwrite
  const committed = new Set(execSync("git ls-files apps", { encoding: "utf8" }).split("\n").map((f) => f.replace(/^apps\/|\.utopia\.json$/g, "")));
  for (const file of process.argv.slice(2))
    for (const line of readFileSync(file, "utf8").split("\n").filter((l) => l.trim())) {
      let spec: Spec;
      try {
        spec = JSON.parse(line);
      } catch {
        console.error(`✗ bad JSON in ${file}: ${line.slice(0, 60)}`);
        continue;
      }
      const kit = file.includes("clones-");
      if (kit && committed.has(spec.id)) { console.error(`✗ ${spec.id}: id taken by an existing app`); continue; }
      if (seen.has(spec.id) || ["food", "habits"].includes(spec.id)) continue;
      seen.add(spec.id);
      try {
        const pkg = forge(spec, kit);
        const problems = check(pkg);
        if (problems.length) throw new Error(problems.slice(0, 3).join("; "));
        writeFileSync(`apps/${spec.id}.utopia.json`, JSON.stringify(pkg));
        ok++;
      } catch (e) {
        console.error(`✗ ${spec.id}: ${(e as Error).message}`);
      }
    }
  console.log(`forged ${ok} apps`);
}
