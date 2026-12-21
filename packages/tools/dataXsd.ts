// XML Schema (XSD 1.0) validation: global/local elements, named & anonymous types, sequence/choice/all with
// occurrence bounds, groups, attributes & attribute groups, simple/complex content extension, simple type
// restrictions (facets), lists, unions and the built-in types. Imports/includes (other files) aren't followed.
import { UserError } from "@utopia/util/say";
import { parseXml, rootOf, textOf, type XEl } from "./dataXml";

const local = (n: string) => n.replace(/^[^:]*:/, "");
const kidsOf = (e: XEl) => e.kids.filter((k): k is XEl => k.type === "el");
const xs = (e: XEl, name: string) => kidsOf(e).filter((k) => local(k.name) === name);
const one = (e: XEl, name: string) => xs(e, name)[0];

const INT = /^[+-]?\d+$/, DEC = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
const range = (lo: bigint, hi: bigint) => (v: string) => INT.test(v) && BigInt(v) >= lo && BigInt(v) <= hi;
const BUILTIN: Record<string, (v: string) => boolean> = {
  string: () => true, anySimpleType: () => true, anyType: () => true, normalizedString: (v) => !/[\t\n\r]/.test(v), token: (v) => !/[\t\n\r]|^ | $|  /.test(v),
  boolean: (v) => /^(true|false|1|0)$/.test(v), decimal: (v) => DEC.test(v), integer: (v) => INT.test(v),
  long: range(-(2n ** 63n), 2n ** 63n - 1n), int: range(-(2n ** 31n), 2n ** 31n - 1n), short: range(-32768n, 32767n), byte: range(-128n, 127n),
  nonNegativeInteger: range(0n, 2n ** 4096n), positiveInteger: range(1n, 2n ** 4096n), nonPositiveInteger: range(-(2n ** 4096n), 0n), negativeInteger: range(-(2n ** 4096n), -1n),
  unsignedLong: range(0n, 2n ** 64n - 1n), unsignedInt: range(0n, 2n ** 32n - 1n), unsignedShort: range(0n, 65535n), unsignedByte: range(0n, 255n),
  float: (v) => /^([+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?|[+-]?INF|NaN)$/.test(v), double: (v) => /^([+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?|[+-]?INF|NaN)$/.test(v),
  date: (v) => /^-?\d{4,}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(Z|[+-]\d{2}:\d{2})?$/.test(v) && validDay(v),
  dateTime: (v) => /^-?\d{4,}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/.test(v) && validDay(v),
  time: (v) => /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/.test(v),
  duration: (v) => /^-?P(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/.test(v),
  gYear: (v) => /^-?\d{4,}(Z|[+-]\d{2}:\d{2})?$/.test(v), gYearMonth: (v) => /^-?\d{4,}-(0[1-9]|1[0-2])(Z|[+-]\d{2}:\d{2})?$/.test(v),
  gMonth: (v) => /^--(0[1-9]|1[0-2])$/.test(v), gDay: (v) => /^---(0[1-9]|[12]\d|3[01])$/.test(v), gMonthDay: (v) => /^--(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v),
  anyURI: (v) => !/\s/.test(v.trim()), hexBinary: (v) => /^([0-9a-fA-F]{2})*$/.test(v), base64Binary: (v) => /^[A-Za-z0-9+/\s]*={0,2}$/.test(v) && v.replace(/\s/g, "").length % 4 === 0,
  Name: (v) => /^[A-Za-z_:][-\w.:]*$/.test(v), NCName: (v) => /^[A-Za-z_][-\w.]*$/.test(v), QName: (v) => /^([A-Za-z_][-\w.]*:)?[A-Za-z_][-\w.]*$/.test(v),
  ID: (v) => /^[A-Za-z_][-\w.]*$/.test(v), IDREF: (v) => /^[A-Za-z_][-\w.]*$/.test(v), IDREFS: (v) => /^[A-Za-z_][-\w.]*(\s+[A-Za-z_][-\w.]*)*$/.test(v.trim()),
  NMTOKEN: (v) => /^[-\w.:]+$/.test(v), NMTOKENS: (v) => /^[-\w.:]+(\s+[-\w.:]+)*$/.test(v.trim()), language: (v) => /^[a-zA-Z]{1,8}(-[a-zA-Z0-9]{1,8})*$/.test(v),
  ENTITY: (v) => /^[A-Za-z_][-\w.]*$/.test(v),
};
const NUMERIC = new Set(["decimal", "integer", "long", "int", "short", "byte", "nonNegativeInteger", "positiveInteger", "nonPositiveInteger", "negativeInteger", "unsignedLong", "unsignedInt", "unsignedShort", "unsignedByte", "float", "double"]);
const COLLAPSE = new Set([...NUMERIC, "boolean", "date", "dateTime", "time", "duration", "gYear", "gYearMonth", "gMonth", "gDay", "gMonthDay", "anyURI", "hexBinary", "base64Binary", "Name", "NCName", "QName", "ID", "IDREF", "IDREFS", "NMTOKEN", "NMTOKENS", "language", "token", "ENTITY"]);
function validDay(v: string) { const m = /^-?(\d{4,})-(\d{2})-(\d{2})/.exec(v)!; const y = +m[1], mo = +m[2], d = +m[3]; return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate(); }

/** XSD regex → JS (close enough: \i, \c and character-class subtraction are approximated). */
const xsdRegex = (p: string) => new RegExp(`^(?:${p.replace(/\\i/g, "[A-Za-z_:]").replace(/\\I/g, "[^A-Za-z_:]").replace(/\\c/g, "[-\\w.:]").replace(/\\C/g, "[^-\\w.:]").replace(/\\p\{Is/g, "\\p{")})$`, "u");

type Particle = { kind: "el"; decl: XEl; name: string; min: number; max: number } | { kind: "seq" | "choice" | "all"; items: Particle[]; min: number; max: number } | { kind: "any"; min: number; max: number; lax: boolean };

export function validateXsd(xmlText: string, xsdText: string): string[] {
  const schema = rootOf(parseXml(xsdText));
  if (!schema || local(schema.name) !== "schema") throw new UserError("The schema's root element must be xs:schema");
  const doc = rootOf(parseXml(xmlText))!;
  const globals = (kind: string) => new Map(xs(schema, kind).map((e) => [e.attrs.name, e]));
  const G = { element: globals("element"), complexType: globals("complexType"), simpleType: globals("simpleType"), group: globals("group"), attributeGroup: globals("attributeGroup"), attribute: globals("attribute") };
  const errs: string[] = [];
  const ids = new Set<string>(), idrefs: [string, string][] = [];
  const get = (kind: keyof typeof G, ref: string) => { const d = G[kind].get(local(ref)); if (!d) throw new UserError("{m}", { m: `Schema: no ${kind} named "${local(ref)}"` }); return d; };
  const occurs = (e: XEl) => ({ min: e.attrs.minOccurs === undefined ? 1 : +e.attrs.minOccurs, max: e.attrs.maxOccurs === "unbounded" ? Infinity : e.attrs.maxOccurs === undefined ? 1 : +e.attrs.maxOccurs });
  const isBuiltin = (t: string) => /^(xs|xsd):/.test(t) || (!t.includes(":") && !G.simpleType.has(t) && !G.complexType.has(t) && t in BUILTIN);  // error-ok: a regex test or fixed label, not an error message

  // ---- simple types ----
  const builtinBase = (t: XEl | string): string => {
    if (typeof t === "string") return isBuiltin(t) ? local(t) : builtinBase(get("simpleType", t));
    const r = one(t, "restriction");
    if (r) return r.attrs.base ? builtinBase(r.attrs.base) : one(r, "simpleType") ? builtinBase(one(r, "simpleType")) : "string";
    return "string";
  };
  function checkSimple(raw: string, t: XEl | string, what: string): string | undefined {
    if (typeof t === "string") {
      if (isBuiltin(t)) {
        const n = local(t), f = BUILTIN[n];
        if (!f) return `${what}: unknown built-in type ${t}`;
        const v = COLLAPSE.has(n) ? raw.trim().replace(/\s+/g, " ") : raw;
        if (!f(v)) return `${what}: "${raw}" is not a valid ${n}`;
        if (n === "ID") { if (ids.has(v)) return `${what}: duplicate ID "${v}"`; ids.add(v); }
        if (n === "IDREF") idrefs.push([v, what]);
        return;
      }
      return checkSimple(raw, get("simpleType", t), what);
    }
    const list = one(t, "list"), union = one(t, "union"), r = one(t, "restriction");
    if (list) { const item = list.attrs.itemType ?? one(list, "simpleType"); for (const v of raw.trim().split(/\s+/).filter(Boolean)) { const e = checkSimple(v, item, what); if (e) return e; } return; }
    if (union) {
      const members = [...(union.attrs.memberTypes ?? "").split(/\s+/).filter(Boolean), ...xs(union, "simpleType")];
      return members.some((m) => !checkSimple(raw, m, what)) ? undefined : `${what}: "${raw}" matches none of the union's types`;
    }
    if (!r) return;
    const base = r.attrs.base ?? one(r, "simpleType");
    return checkSimple(raw, base, what) ?? checkFacets(raw, r, builtinBase(t), what);
  }
  function checkFacets(raw: string, r: XEl, prim: string, what: string): string | undefined {
    const v = COLLAPSE.has(prim) || one(r, "whiteSpace")?.attrs.value === "collapse" ? raw.trim().replace(/\s+/g, " ") : raw;
    const enums = xs(r, "enumeration").map((x) => x.attrs.value);
    if (enums.length && !enums.includes(v)) return `${what}: "${v}" is not one of ${enums.map((x) => `"${x}"`).join(", ")}`;
    const pats = xs(r, "pattern");
    if (pats.length && !pats.some((x) => xsdRegex(x.attrs.value).test(v))) return `${what}: "${v}" doesn't match the pattern ${pats.map((x) => x.attrs.value).join(" | ")}`;
    const num = NUMERIC.has(prim), cmp = (a: string, b: string) => (num ? Number(a) - Number(b) : a < b ? -1 : a > b ? 1 : 0);
    const len = prim === "hexBinary" ? v.length / 2 : [...v].length;
    for (const f of kidsOf(r)) {
      const n = local(f.name), fv = f.attrs.value;
      const bad =
        n === "minInclusive" ? cmp(v, fv) < 0 : n === "maxInclusive" ? cmp(v, fv) > 0 : n === "minExclusive" ? cmp(v, fv) <= 0 : n === "maxExclusive" ? cmp(v, fv) >= 0 :
        n === "length" ? len !== +fv : n === "minLength" ? len < +fv : n === "maxLength" ? len > +fv :
        n === "totalDigits" ? v.replace(/^[+-]/, "").replace(/\./, "").replace(/^0+/, "").length > +fv : n === "fractionDigits" ? (v.split(".")[1] ?? "").replace(/0+$/, "").length > +fv : false;
      if (bad) return `${what}: "${v}" violates ${n}=${fv}`;
    }
  }

  // ---- complex types ----
  const typeOf = (decl: XEl): XEl | string => decl.attrs.type ?? one(decl, "complexType") ?? one(decl, "simpleType") ?? "xs:anyType";
  const complex = (t: XEl | string): XEl | undefined => (typeof t === "string" ? (isBuiltin(t) ? undefined : G.complexType.get(local(t))) : local(t.name) === "complexType" ? t : undefined);

  function particle(e: XEl): Particle | undefined {
    const n = local(e.name), o = occurs(e);
    if (n === "element") { const d = e.attrs.ref ? get("element", e.attrs.ref) : e; return { kind: "el", decl: d, name: d.attrs.name, ...o }; }
    if (n === "sequence" || n === "choice" || n === "all") return { kind: n === "sequence" ? "seq" : n, items: kidsOf(e).map(particle).filter((x): x is Particle => !!x), ...o };
    if (n === "group") { const g = e.attrs.ref ? get("group", e.attrs.ref) : e, inner = kidsOf(g).map(particle).find(Boolean); return inner && { ...inner, ...o }; }
    if (n === "any") return { kind: "any", lax: e.attrs.processContents !== "strict", ...o };
  }
  /** Content particle and attribute declarations of a complex type, following extensions. */
  function model(t: XEl): { p?: Particle; attrs: XEl[]; anyAttr: boolean; mixed: boolean; simple?: XEl | string; facets?: XEl } {
    const cc = one(t, "complexContent"), sc = one(t, "simpleContent");
    const attrsOf = (e: XEl): XEl[] => [...xs(e, "attribute").map((a) => (a.attrs.ref ? { ...get("attribute", a.attrs.ref), attrs: { ...get("attribute", a.attrs.ref).attrs, ...a.attrs, name: local(a.attrs.ref) } } : a)), ...xs(e, "attributeGroup").flatMap((g) => attrsOf(get("attributeGroup", g.attrs.ref)))];
    const own = (e: XEl) => kidsOf(e).map((k) => (["sequence", "choice", "all", "group"].includes(local(k.name)) ? particle(k) : undefined)).find(Boolean);
    if (sc) {
      const d = one(sc, "extension") ?? one(sc, "restriction"), baseT = d.attrs.base, baseC = complex(baseT);
      const inherited = baseC ? model(baseC) : { attrs: [] as XEl[], simple: baseT as XEl | string, facets: undefined };
      return { attrs: [...inherited.attrs, ...attrsOf(d)], anyAttr: !!one(d, "anyAttribute"), mixed: false, simple: inherited.simple, facets: local(d.name) === "restriction" ? d : inherited.facets };
    }
    if (cc) {
      const d = one(cc, "extension") ?? one(cc, "restriction"), baseC = complex(d.attrs.base), mine = own(d);
      if (local(d.name) === "restriction" || !baseC) return { p: mine, attrs: attrsOf(d), anyAttr: !!one(d, "anyAttribute"), mixed: t.attrs.mixed === "true" || cc.attrs.mixed === "true" };
      const b = model(baseC);
      return { p: b.p && mine ? { kind: "seq", items: [b.p, mine], min: 1, max: 1 } : b.p ?? mine, attrs: [...b.attrs, ...attrsOf(d)], anyAttr: b.anyAttr || !!one(d, "anyAttribute"), mixed: b.mixed || t.attrs.mixed === "true" };
    }
    return { p: own(t), attrs: attrsOf(t), anyAttr: !!one(t, "anyAttribute"), mixed: t.attrs.mixed === "true" };
  }

  /** End positions reachable by matching particle p against children from position i. */
  function ends(p: Particle, ch: XEl[], i: number, used: Map<XEl, Particle>): number[] {
    const once = (start: number): number[] => {
      if (p.kind === "el") return start < ch.length && local(ch[start].name) === p.name ? (used.set(ch[start], p), [start + 1]) : [];
      if (p.kind === "any") return start < ch.length ? (used.set(ch[start], p), [start + 1]) : [];
      if (p.kind === "choice") return [...new Set(p.items.flatMap((q) => ends(q, ch, start, used)))];
      if (p.kind === "seq") return p.items.reduce((pos, q) => [...new Set(pos.flatMap((s) => ends(q, ch, s, used)))], [start]);
      // all: each item at most once, any order
      let pos = start; const left = new Set(p.items);
      for (let moved = true; moved; ) { moved = false; for (const q of left) { const e = ends(q, ch, pos, used).filter((x) => x > pos); if (e.length) { pos = Math.max(...e); left.delete(q); moved = true; break; } } }
      return [...left].every((q) => q.min === 0) ? [pos] : [];
    };
    let cur = [i], out = p.min === 0 ? [i] : [];
    for (let k = 1; k <= p.max && cur.length; k++) {
      cur = [...new Set(cur.flatMap(once))].filter((x) => k === 1 || !out.includes(x) || x > i);
      if (k >= p.min) out = [...new Set([...out, ...cur])];
      if (cur.every((x) => x === i)) break;
    }
    return out;
  }

  function validate(e: XEl, decl: XEl, path: string) {
    const t = typeOf(decl), ct = complex(t), where = `${path}`;
    if (decl.attrs.abstract === "true") errs.push(`${where}: element is abstract`);
    const nil = Object.entries(e.attrs).some(([k, v]) => local(k) === "nil" && v === "true");
    if (nil) { if (decl.attrs.nillable !== "true") errs.push(`${where}: xsi:nil is not allowed here`); return; }
    if (!ct) {
      if (typeof t === "string" && local(t) === "anyType") return;
      if (kidsOf(e).length) errs.push(`${where}: a simple-typed element can't have child elements`);
      const v = textOf(e);
      if (decl.attrs.fixed !== undefined && v !== decl.attrs.fixed) errs.push(`${where}: value must be "${decl.attrs.fixed}"`);
      const m = checkSimple(v === "" && decl.attrs.default !== undefined ? decl.attrs.default : v, t, where);
      if (m) errs.push(m);
      if (Object.keys(e.attrs).some((k) => !/^xmlns(:|$)|^xsi:/.test(k))) errs.push(`${where}: attributes aren't allowed on a simple-typed element`);  // error-ok: a regex test or fixed label, not an error message
      return;
    }
    const m = model(ct);
    // attributes
    const declared = new Map(m.attrs.map((a) => [a.attrs.name, a]));
    for (const [k, v] of Object.entries(e.attrs)) {
      if (/^xmlns(:|$)|^xsi:/.test(k)) continue;
      const a = declared.get(local(k));
      if (!a) { if (!m.anyAttr) errs.push(`${where}: attribute "${k}" is not allowed`); continue; }
      if (a.attrs.use === "prohibited") errs.push(`${where}: attribute "${k}" is prohibited`);
      if (a.attrs.fixed !== undefined && v !== a.attrs.fixed) errs.push(`${where}/@${k}: value must be "${a.attrs.fixed}"`);
      const err = checkSimple(v, a.attrs.type ?? one(a, "simpleType") ?? "xs:anySimpleType", `${where}/@${k}`);
      if (err) errs.push(err);
    }
    for (const a of m.attrs) if (a.attrs.use === "required" && !Object.keys(e.attrs).some((k) => local(k) === a.attrs.name)) errs.push(`${where}: missing required attribute "${a.attrs.name}"`);
    // content
    const ch = kidsOf(e);
    if (m.simple !== undefined) {
      if (ch.length) errs.push(`${where}: no child elements allowed`);
      const err = checkSimple(textOf(e), m.simple, where) ?? (m.facets && checkFacets(textOf(e), m.facets, builtinBase(m.simple), where));
      if (err) errs.push(err);
      return;
    }
    if (!m.mixed && e.kids.some((k) => (k.type === "text" || k.type === "cdata") && k.value.trim())) errs.push(`${where}: text is not allowed here (element-only content)`);
    const used = new Map<XEl, Particle>();
    const reach = m.p ? ends(m.p, ch, 0, used) : [0];
    if (!reach.includes(ch.length)) {
      const far = Math.max(0, ...reach.filter((x) => x <= ch.length), ...[...used.keys()].map((x) => ch.indexOf(x) + 1));
      errs.push(far < ch.length ? `${where}: unexpected element <${ch[far].name}>` : `${where}: missing required child element(s)`);
    }
    const counts = new Map<string, number>();
    for (const c of ch) {
      const n = (counts.get(c.name) ?? 0) + 1; counts.set(c.name, n);
      const p = used.get(c), cp = `${path}/${c.name}${ch.filter((x) => x.name === c.name).length > 1 ? `[${n}]` : ""}`;
      if (p?.kind === "el") validate(c, p.decl, cp);
      else if (p?.kind === "any" && !p.lax && G.element.has(local(c.name))) validate(c, G.element.get(local(c.name))!, cp);
    }
  }

  const top = G.element.get(local(doc.name));
  if (!top) return [`/${doc.name}: no global element "${local(doc.name)}" is declared in the schema`];
  validate(doc, top, `/${doc.name}`);
  for (const [v, where] of idrefs) if (!ids.has(v)) errs.push(`${where}: IDREF "${v}" has no matching ID`);
  return errs;
}
