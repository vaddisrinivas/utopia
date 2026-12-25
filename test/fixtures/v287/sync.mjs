// Made by scripts/v287-fixture.mjs from 5f092afb0. Do not edit.
var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/sync/shortcode.ts
var shortcode_exports = {};
__export(shortcode_exports, {
  CODE_MAX: () => CODE_MAX,
  CODE_TTL: () => CODE_TTL,
  newShortCode: () => newShortCode,
  putShort: () => putShort,
  readShort: () => readShort,
  shortLink: () => shortLink,
  shortMail: () => shortMail,
  shortOf: () => shortOf,
  showShort: () => showShort,
  takeShort: () => takeShort
});
import { sha256 as sha2566 } from "@noble/hashes/sha2.js";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/invite.ts
import { ed25519 as ed255192 } from "@noble/curves/ed25519.js";
import { bytesToHex as bytesToHex5, hexToBytes as hexToBytes2, randomBytes as randomBytes3 } from "@noble/curves/utils.js";
import { sha256 as sha2563 } from "@noble/hashes/sha2.js";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/spec/sign.ts
import { ed25519 } from "@noble/curves/ed25519.js";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/util/hash.ts
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
var shaHex = (input, n) => {
  const h = bytesToHex(sha256(typeof input === "string" ? utf8ToBytes(input) : input));
  return n === void 0 ? h : h.slice(0, n);
};

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/spec/sign.ts
import { bytesToHex as bytesToHex2, hexToBytes } from "@noble/curves/utils.js";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/util/json.ts
var JsonError = class extends Error {
};
var parseJson = (text3, max = 2 ** 26) => {
  if (text3.length > max) throw new JsonError(`JSON over the ${max} character cap`);
  try {
    return JSON.parse(text3);
  } catch (e) {
    throw new JsonError(e.message);
  }
};
var canon = (v) => Array.isArray(v) ? `[${v.map(canon).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().filter((k) => v[k] !== void 0).map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}` : JSON.stringify(v);
var clone = (v) => JSON.parse(JSON.stringify(v));
var tryParse = (text3, fallback) => {
  if (text3 == null) return fallback;
  try {
    return JSON.parse(text3);
  } catch {
    return fallback;
  }
};

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/spec/src/language.gen.ts
var OPS = ["set", "add", "remove", "patch", "toggle", "inc", "move", "reset", "go", "back", "if", "each", "toast", "ask", "native", "call", "script"];
var OP_V2 = { set: { op: "add", target: "path", rename: { to: "value" } }, add: { op: "append", target: "path" }, remove: { op: "remove-item", target: "path" }, patch: { op: "merge", target: "path" }, toggle: { op: "toggle", target: "path" }, inc: { op: "increment", target: "path" }, move: { op: "reorder", target: "path" }, reset: { op: "reset", target: "path" }, go: { op: "go", target: "screen" }, back: { op: "back", target: "value" }, if: { op: "if", target: "when" }, each: { op: "each", target: "in" }, toast: { op: "toast", target: "message" }, ask: { op: "ask", target: "prompt" }, native: { op: "native", target: "name" }, call: { op: "call", target: "action" }, script: { op: "script", target: "body" } };

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/util/date.ts
var pad2 = (n) => String(n).padStart(2, "0");

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/util/obj.ts
var isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/spec/src/v1to2.ts
var has = (o, k) => Object.hasOwn(o, k);
var sorted = (v) => Array.isArray(v) ? v.map(sorted) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
var same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
var mapVals = (f) => (o) => isObj(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)])) : o;
var mapArr = (f) => (a) => Array.isArray(a) ? a.map(f) : a;
var flip = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
var RAW = "x-utopia-v1";
var safe = (x, to, from2) => {
  try {
    const y = to(x);
    return same(from2(y), x) ? y : { [RAW]: x };
  } catch {
    return { [RAW]: x };
  }
};
var unraw = (y, from2) => isObj(y) && has(y, RAW) ? y[RAW] : from2(y);
var OP_OF_V2 = { ...Object.fromEntries(OPS.map((k) => [OP_V2[k].op, k])), set: "set" };
var mayIndex = (path) => typeof path === "string" && /^(\d+|-)$|\$\{/.test(path.split("/").pop() ?? "");
var NESTED = { if: ["then", "else"], each: ["do"] };
var step = (o) => {
  const hit = isObj(o) ? OPS.filter((k2) => has(o, k2)) : [];
  if (!isObj(o) || hit.length !== 1) return o;
  const k = hit[0], { op: std, target, rename = {} } = OP_V2[k], op = k === "set" && mayIndex(o.set) ? "set" : std;
  return { op, [target]: o[k], ...Object.fromEntries(Object.entries(o).filter(([p]) => p !== k).map(([p, v]) => [rename[p] ?? p, NESTED[k]?.includes(p) ? steps(v) : v])) };
};
var steps = mapArr(step);
var unstep = (o) => {
  if (!isObj(o) || typeof o.op !== "string" || !has(OP_OF_V2, o.op)) return o;
  const k = OP_OF_V2[o.op], { target, rename = {} } = OP_V2[k], back = flip(rename);
  if (!has(o, target) || o.op === "add" && mayIndex(o[target])) return o;
  return { [k]: o[target], ...Object.fromEntries(Object.entries(o).filter(([p]) => p !== "op" && p !== target).map(([p, v]) => [back[p] ?? p, NESTED[k]?.includes(p) ? unsteps(v) : v])) };
};
var unsteps = mapArr(unstep);
var FIELD = {
  text: { type: "string" },
  longtext: { type: "string", "x-utopia-multiline": true },
  number: { type: "number" },
  choice: { type: "string", "x-utopia-choice": true },
  bool: { type: "boolean" },
  date: { type: "string", format: "date" },
  image: { type: "string", contentMediaType: "image/*" },
  url: { type: "string", format: "uri" },
  id: { type: "string", "x-utopia-id": true }
};
var field = (t) => typeof t === "string" && has(FIELD, t) ? { ...FIELD[t] } : { "x-utopia-type": t };
var typeOfField = (s) => {
  if (!isObj(s)) return s;
  return has(s, "x-utopia-type") ? s["x-utopia-type"] : s["x-utopia-choice"] ? "choice" : s["x-utopia-multiline"] ? "longtext" : s["x-utopia-id"] ? "id" : s.contentMediaType ? "image" : s.format === "date" ? "date" : s.format === "uri" ? "url" : s.type === "boolean" ? "bool" : s.type === "number" ? "number" : "text";
};
var listsOut = (l) => safe(l, (x) => ({ type: "object", properties: mapVals((shape2) => ({ type: "array", items: { type: "object", properties: mapVals(field)(shape2) } }))(x) }), listsIn);
var lost = (got, want2) => isObj(want2) ? Object.keys(want2).filter((k) => k !== "x-notion-type" && !same(isObj(got) ? got[k] : void 0, want2[k])) : [];
var typeIn = (sch) => {
  const t = typeOfField(sch), bad = lost(field(t), sch);
  return bad.length ? `${String(t)} (unsupported: ${bad.join(", ")})` : t;
};
var listsIn = (s) => unraw(s, (y) => mapVals((p) => {
  const { items, ...list } = p, { properties, ...item } = items ?? {}, shape2 = mapVals(typeIn)(properties), bad = [...lost({ type: "array" }, list), ...lost({ type: "object" }, item)];
  return bad.length ? { ...shape2, [`(list: unsupported ${bad.join(", ")})`]: "unsupported" } : shape2;
})(y.properties));
var HHMM = "^([01]?\\d|2[0-3]):[0-5]\\d$";
var optionOut = (o) => typeof o === "string" ? { const: o } : { const: o.value, title: o.label };
var optionIn = (o) => isObj(o) && has(o, "title") ? { label: o.title, value: o.const } : o.const;
var settingTo = (x) => {
  const { label, type, path, default: d, options, min, max, step: step2, unit: unit2, hint, run } = x;
  const s = { title: label, description: hint, default: d, "x-utopia-unit": unit2 };
  if (type === "switch") s.type = "boolean";
  else if (type === "number") Object.assign(s, { type: "number", minimum: min, maximum: max, multipleOf: step2 });
  else if (type === "time") Object.assign(s, { type: "string", pattern: HHMM });
  else if (type === "choice") Object.assign(s, options.every((o) => typeof o === "string") ? { enum: options } : { oneOf: options.map(optionOut) });
  else if (type === "text") s.type = "string";
  else throw new Error("unknown setting type");
  return JSON.parse(JSON.stringify({ path, schema: s, run }));
};
var settingOut = (f) => safe(f, settingTo, settingIn);
var settingIn = (e) => unraw(e, (y) => {
  const { path, schema: s, run } = y;
  const type = s.enum || s.oneOf ? "choice" : s.pattern === HHMM ? "time" : s.type === "boolean" ? "switch" : s.type === "number" ? "number" : "text";
  const options = s.enum ?? (Array.isArray(s.oneOf) ? s.oneOf.map(optionIn) : void 0);
  const v1 = JSON.parse(JSON.stringify({ label: s.title, type, path, default: s.default, options, min: s.minimum, max: s.maximum, step: s.multipleOf, unit: s["x-utopia-unit"], hint: s.description, run }));
  const bad = lost(settingTo(v1).schema, s);
  return bad.length ? { ...v1, type: `${type} (unsupported: ${bad.join(", ")})` } : v1;
});
var FREQ = { hour: "HOURLY", day: "DAILY", week: "WEEKLY", month: "MONTHLY" };
var WEEKDAY = ["su", "mo", "tu", "we", "th", "fr", "sa"];
var DAY3 = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
var scheduleOut = (s) => safe(s, (x) => {
  const { run, every, at, days } = x;
  const t = at === void 0 ? [] : /^(\d{1,2}):(\d{2})$/.exec(at).slice(1).map(Number);
  const parts = [`FREQ=${FREQ[every]}`, ...days ? [`BYDAY=${days.map((d) => WEEKDAY[DAY3.indexOf(d)].toUpperCase()).join(",")}`] : [], ...t.length ? [`BYHOUR=${t[0]}`, `BYMINUTE=${t[1]}`] : []];
  return { run, rrule: parts.join(";") };
}, scheduleIn);
var exact = (kv) => {
  const { FREQ: f, BYDAY: d, BYHOUR: h, BYMINUTE: m, BYMONTHDAY: md, ...rest } = kv;
  return !Object.keys(rest).length && Object.values(FREQ).includes(f) && (d === void 0 || f !== "MONTHLY" && d.split(",").every((x) => WEEKDAY.includes(x.toLowerCase()))) && (h === void 0 ? m === void 0 : /^\d+$/.test(h) && +h < 24 && (m === void 0 || /^\d+$/.test(m) && +m < 60)) && (md === void 0 || md === "1" && f === "MONTHLY");
};
var scheduleIn = (e) => unraw(e, (y) => {
  const { run, rrule } = y, parts = rrule.split(";").map((p) => p.split("=")), kv = Object.fromEntries(parts);
  if (new Set(parts.map(([k]) => k)).size !== parts.length || !exact(kv)) return y;
  return JSON.parse(JSON.stringify({ run, every: Object.keys(FREQ).find((k) => FREQ[k] === kv.FREQ), at: kv.BYHOUR === void 0 ? void 0 : `${pad2(kv.BYHOUR)}:${pad2(kv.BYMINUTE ?? 0)}`, days: kv.BYDAY?.split(",").map((d) => DAY3[WEEKDAY.indexOf(d.toLowerCase())]) }));
});
var macroOut = (m) => {
  const { params, ...rest } = m;
  return { ...params === void 0 ? {} : { args: { type: "object", properties: Object.fromEntries(params.map((p) => [p, {}])) } }, ...rest };
};
var macroIn = (m) => unraw(m, (z2) => {
  const { args, ...rest } = z2;
  return { ...args === void 0 ? {} : { params: Object.keys(args.properties) }, ...rest };
});
var PERMISSION_V2 = { location: "geolocation", notify: "notifications", motion: "accelerometer", background: "background-sync" };
var grantOut = mapArr((p) => typeof p === "string" && has(PERMISSION_V2, p) ? PERMISSION_V2[p] : p);
var grantIn = mapArr((p) => typeof p === "string" ? Object.entries(PERMISSION_V2).find(([, w3c]) => w3c === p)?.[0] ?? p : p);
var ROWS = [
  ["actions", "", "actions", mapVals(steps), mapVals(unsteps)],
  ["functions", "", "functions", mapVals((m) => safe(m, macroOut, macroIn)), mapVals(macroIn)],
  ["lists", "data", "schema", listsOut, listsIn],
  ["settings", "data", "settings", mapArr(settingOut), mapArr(settingIn)],
  ["computed", "data", "computed"],
  ["model", "data", "model"],
  ["types", "data", "types"],
  ["dataVersion", "data", "version"],
  ["shares", "data", "shares"],
  ["sample", "data", "sample"],
  ["uses", "data", "uses"],
  ["migrations", "data", "migrations", mapVals(steps), mapVals(unsteps)],
  ["permissions", "permissions", "grants", grantOut, grantIn],
  ["hosts", "permissions", "hosts"],
  ["connectors", "permissions", "connectors"],
  ["reads", "permissions", "reads"],
  ["writes", "permissions", "writes"],
  ["schedule", "triggers", "schedule", mapArr(scheduleOut), mapArr(scheduleIn)],
  ["accepts", "triggers", "accepts"],
  ["subscribes", "triggers", "events"]
];
var PARTS = new Set(ROWS.map((r) => r[1]).filter(Boolean));

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/spec/sign.ts
var keygen = () => {
  const { secretKey, publicKey } = ed25519.keygen();
  return { secret: bytesToHex2(secretKey), key: bytesToHex2(publicKey) };
};
var keyOf = (secret) => bytesToHex2(ed25519.getPublicKey(hexToBytes(secret)));
var fingerprint = (key) => key.slice(0, 4).toUpperCase() + "\xB7" + key.slice(4, 8).toUpperCase();

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/sync.ts
var sync_exports = {};
__export(sync_exports, {
  Retryable: () => Retryable,
  codeMaster: () => codeMaster,
  codeSpace: () => codeSpace,
  httpIo: () => httpIo,
  keySpace: () => keySpace,
  newCode: () => newCode,
  open: () => open2,
  openFor: () => openFor,
  seal: () => seal,
  setRoot: () => setRoot,
  space: () => space,
  space2: () => space2,
  syncCrdt: () => syncCrdt,
  wholeIo: () => wholeIo
});
import { gcm as gcm2 } from "@noble/ciphers/aes.js";
import { bytesToHex as bytesToHex4, randomBytes as randomBytes2 } from "@noble/ciphers/utils.js";
import { argon2id } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256 as sha2562 } from "@noble/hashes/sha2.js";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/net/build.ts
var seen = "";
var cached = null;
function manifest() {
  const raw = process.env.EXPO_PUBLIC_UTOPIA_BUILD ?? "";
  if (raw === seen) return cached;
  seen = raw;
  try {
    const m = JSON.parse(raw);
    cached = m?.v === 1 && typeof m.name === "string" && m.features && m.limits && m.controls ? m : null;
  } catch {
    cached = null;
  }
  return cached;
}
var buildPolicy = () => {
  const m = manifest();
  return m ? { hosts: m.limits.egress, deny: m.controls.deny, relays: m.controls.relays, sources: m.controls.sources } : {};
};

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/util/store.ts
var ls = () => globalThis.localStorage;

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/net/egress.ts
var KEY = "utopia:policy";
var LISTS = ["hosts", "deny", "relays", "ai", "sources"];
function policyProblem(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return "A policy is a JSON object";
  const p = v;
  for (const k of Object.keys(p)) if (k !== "signature" && !LISTS.includes(k)) return `Unknown policy key "${k}"`;
  for (const k of LISTS) if (k in p && !(Array.isArray(p[k]) && p[k].every((x) => typeof x === "string" && x))) return `${k}: a list of non-empty strings`;
  return null;
}
var policy = () => {
  try {
    const v = JSON.parse(ls().getItem(KEY) ?? "");
    return policyProblem(v) ? {} : v;
  } catch {
    return {};
  }
};
var hostOf = (u) => {
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return u.toLowerCase();
  }
};
var within = (list, host3) => !list || list.some((h) => {
  const e = hostOf(h.includes("/") ? h : `https://${h}`);
  return host3 === e || host3.endsWith(`.${e}`);
});
var both = (k) => (url2) => within(policy()[k], hostOf(url2)) && within(buildPolicy()[k], hostOf(url2));
var hostAllowed = both("hosts");
var relayAllowed = both("relays");
var sourceAllowed = both("sources");
var allowedFor = (g, url2) => g === "any" ? within(buildPolicy().hosts, hostOf(url2)) : { hosts: hostAllowed, relays: relayAllowed, sources: sourceAllowed }[g](url2) && within(buildPolicy().hosts, hostOf(url2));

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/crdt.ts
var crdt_exports = {};
__export(crdt_exports, {
  Newer: () => Newer,
  compact: () => compact,
  conflicts: () => conflicts,
  differ: () => differ,
  edit: () => edit,
  equal: () => equal,
  flatten: () => flatten,
  foldEdits: () => foldEdits,
  identify: () => identify,
  load: () => load,
  onSkew: () => onSkew,
  open: () => open,
  overlay: () => overlay,
  record: () => record,
  resolve: () => resolve,
  seed: () => seed,
  snapshot: () => snapshot,
  take: () => take,
  unflatten: () => unflatten,
  union: () => union,
  unresolve: () => unresolve,
  wire: () => wire
});
import { createMergeableStore, getHash, getHlcFunctions, getRowHash, getTableHash, getTablesHash } from "tinybase";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/util/say.ts
var hook = {
  w: (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? "")),
  locale: () => void 0,
  t: (key) => key,
  speechTag: () => "en-US",
  replyIn: () => "",
  nm: (p, or = "") => p?.name ?? or
};
var w = (s, v) => hook.w(s, v);
var UserError = class extends Error {
  constructor(template, values = {}) {
    super(template.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? "")));
    this.template = template;
    this.values = values;
  }
  template;
  values;
};

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/crdt.ts
var idList = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && (typeof x.id === "string" || typeof x.id === "number"));
var T = "j";
var K = "k";
var F = "f";
var D = "d";
var H = "h";
var ORD = "\0o";
var VAULT = '["vault"]';
var ATOMIC = /* @__PURE__ */ new Set(["vault", "locks", "apps", "push", "workspaces"]);
var sealed = (v) => isObj(v) && typeof v.$sealed === "string";
function flatten(v, path = [], out = /* @__PURE__ */ new Map()) {
  const cells = {}, whole = path.length === 1 && ATOMIC.has(path[0]);
  if (idList(v)) {
    cells[ORD] = JSON.stringify(v.map((x) => x.id));
    for (const x of v) flatten(x, [...path, [x.id]], out);
  } else if (isObj(v)) {
    for (const [k, x] of Object.entries(v)) {
      if (!path.length && k === "vault") continue;
      if (!whole && k !== ORD && (idList(x) || isObj(x) && !sealed(x) && Object.keys(x).length)) flatten(x, [...path, k], out);
      else if (x !== void 0) cells[k] = JSON.stringify(x);
    }
  } else cells[""] = JSON.stringify(v ?? null);
  if (Object.keys(cells).length) out.set(JSON.stringify(path), cells);
  return out;
}
function unflatten(rows2) {
  const root = { cells: {}, kids: [] };
  for (const id2 of Object.keys(rows2).sort()) {
    let n = root;
    for (const step2 of JSON.parse(id2)) {
      const k = JSON.stringify(step2);
      let kid = n.kids.find(([s]) => JSON.stringify(s) === k)?.[1];
      if (!kid) n.kids.push([step2, kid = { cells: {}, kids: [] }]);
      n = kid;
    }
    n.cells = rows2[id2];
  }
  const build2 = (n) => {
    if ("" in n.cells && !n.kids.length) return JSON.parse(n.cells[""]);
    const items = n.kids.filter(([s]) => Array.isArray(s));
    if (items.length || ORD in n.cells) {
      const ord = ORD in n.cells ? JSON.parse(n.cells[ORD]) : [], at = (id2) => ord.findIndex((o2) => o2 === id2);
      return items.map(([s, k]) => ({ id: s[0], v: { id: s[0], ...build2(k) } })).sort((a, b) => at(a.id) - at(b.id)).map((x) => x.v);
    }
    const o = {};
    for (const [k, c] of Object.entries(n.cells)) if (k !== ORD) o[k] = JSON.parse(c);
    for (const [s, k] of n.kids) o[s] = build2(k);
    return o;
  };
  const out = build2(root), data = root.kids.find(([s]) => s === "data")?.[1];
  for (const [id2] of data?.kids ?? []) {
    const cell = data.cells[id2], v = cell === void 0 ? void 0 : parseJson(cell), o = out;
    if (sealed(v) && o.locks?.[id2]) o.data[id2] = { ...v, $edits: overlay(v.$edits, o.data[id2]) };
  }
  return out;
}
function overlay(base, edits) {
  if (base === void 0) return edits;
  if (idList(base) && Array.isArray(edits)) {
    const by = new Map(edits.map((x) => [x.id, x]));
    return [...[...by.values()].filter((x) => !base.some((b) => b.id === x.id)), ...base.map((b) => by.has(b.id) ? overlay(b, by.get(b.id)) : b)];
  }
  if (isObj(base) && isObj(edits)) return { ...base, ...Object.fromEntries(Object.entries(edits).map(([k, v]) => [k, overlay(base[k], v)])) };
  return edits;
}
function foldEdits(s, merged) {
  const held = tables(s.getMergeableContent())[T]?.[0] ?? {}, by = /* @__PURE__ */ new Map();
  const add = (r, c, v) => {
    const seen2 = held[r]?.[0][c], at = seen2 ? decodeHlc(seen2[1])[0] + 1 : Date.now();
    by.set(at, [...by.get(at) ?? [], [r, c, v]]);
  };
  for (const [id2, v] of Object.entries(merged?.data ?? {})) {
    if (!sealed(v)) continue;
    const own = JSON.stringify(["data", id2]).slice(0, -1), mine = Object.entries(rows(s)).filter(([r]) => r.startsWith(`${own}]`) || r.startsWith(`${own},`));
    if (!mine.length) continue;
    for (const [r, cells] of mine) for (const c of Object.keys(cells)) add(r, c, null);
    add('["data"]', id2, JSON.stringify(v));
  }
  for (const [at, cells] of by) stamp(s, at, cells);
}
var SKEW = 3e5;
var HORIZON = 180 * 864e5;
var CONFLICT_DAYS = 365;
var CONFLICT_MAX = 200;
var [, , , decodeHlc] = getHlcFunctions();
var tables = (c) => c?.[0]?.[0] ?? {};
var when = (c) => decodeHlc(c[1])[0];
function each(c, f) {
  for (const [t, [rows2]] of Object.entries(tables(c))) for (const [r, [cells]] of Object.entries(rows2)) for (const [k, cell] of Object.entries(cells)) f(t, r, k, cell);
}
function without(c, drop) {
  const out = clone(c), all = tables(out);
  for (const [t, tv] of Object.entries(all)) {
    for (const [r, rv] of Object.entries(tv[0])) {
      for (const [k, cell] of Object.entries(rv[0])) if (drop(t, r, k, cell)) delete rv[0][k];
      if (!Object.keys(rv[0]).length) delete tv[0][r];
    }
    if (!Object.keys(tv[0]).length) delete all[t];
  }
  return rehash(out);
}
function rehash(c) {
  const all = tables(c), tableHashes = {};
  for (const [t, tv] of Object.entries(all)) {
    const rowHashes = {};
    for (const [r, rv] of Object.entries(tv[0])) rowHashes[r] = rv[2] = getRowHash(Object.fromEntries(Object.entries(rv[0]).map(([k, cell]) => [k, cell[2]])));
    tableHashes[t] = tv[2] = getTableHash(rowHashes);
  }
  c[0][2] = getTablesHash(tableHashes);
  return c;
}
var floorOf = (c) => Math.max(0, ...Object.keys(tables(c)[F]?.[0].f?.[0] ?? {}).map(Number));
var newest = (c) => {
  let m = 0;
  each(c, (_t, _r, _k, cell) => m = Math.max(m, when(cell)));
  return m;
};
var boxes = /* @__PURE__ */ new WeakMap();
var me;
var clientOf = (id2) => {
  const s = createMergeableStore(id2, () => 1);
  s.setCell("x", "x", "x", 1);
  return decodeHlc(s.getMergeableContent()[0][0].x[0].x[0].x[1])[2];
};
var identify = (id2, name) => void (me = { id: id2, name });
var noVault = (c) => tables(c)[T]?.[0][VAULT] ? without(c, (t, r) => t === T && r === VAULT) : c;
var make = (content3, clock) => {
  const s = createMergeableStore(me?.id, clock, Infinity);
  if (content3) s.setMergeableContent(noVault(content3));
  return s;
};
var swap = (s, content3) => {
  const b = boxes.get(s);
  b.s = make(content3, b.clock);
};
function load(content3, clock = Date.now) {
  const b = { s: make(content3, clock), clock, since: content3 ? newest(content3) : 0, base: content3 };
  const p = new Proxy({}, { get: (_, k) => {
    const v = Reflect.get(b.s, k);
    return typeof v === "function" ? v.bind(b.s) : v;
  } });
  boxes.set(p, b);
  return p;
}
var rows = (s) => Object.fromEntries(Object.entries(s.getTable(T)).map(([r, c]) => [r, Object.fromEntries(Object.entries(c).filter(([, v]) => typeof v === "string"))]).filter(([, c]) => Object.keys(c).length));
var snapshot = (s) => unflatten(rows(s));
function stamp(s, at, cells) {
  const o = load(void 0, () => at);
  o.transaction(() => cells.forEach(([r, c, v]) => (o.setCell(T, r, c, v ?? ""), v === null && o.delCell(T, r, c))));
  s.applyMergeableChanges(o.getMergeableContent());
}
var OLD = 1;
var real = (t) => t !== void 0 && Number.isFinite(t) && t > OLD ? t : void 0;
var vaultAt = (r, v) => r === VAULT && v ? JSON.parse(v).at || OLD : void 0;
function edit(s, base, mine, when2 = () => void 0) {
  const B = flatten(base), M = flatten(mine), by = /* @__PURE__ */ new Map(), now = Date.now(), held = tables(s.getMergeableContent())[T]?.[0];
  if (!B.size) return fill(s, mine);
  const add = (r, c, v) => {
    const seen2 = held?.[r]?.[0][c], at = Math.max(vaultAt(r, v) ?? real(when2(JSON.parse(r))) ?? now, vaultAt(r, v) === void 0 && seen2 ? decodeHlc(seen2[1])[0] + 1 : 0);
    by.set(at, [...by.get(at) ?? [], [r, c, v]]);
  };
  for (const [r, cells] of M) {
    for (const [c, v] of Object.entries(cells)) if (B.get(r)?.[c] !== v) add(r, c, v);
    for (const c of Object.keys(B.get(r) ?? {})) if (!(c in cells)) add(r, c, null);
  }
  for (const [r, cells] of B) if (!M.has(r)) for (const c of Object.keys(cells)) add(r, c, null);
  for (const [at, cells] of by) stamp(s, at, cells);
}
function fill(s, was) {
  const by = /* @__PURE__ */ new Map();
  for (const [r, cells] of flatten(was)) for (const [c, v] of Object.entries(cells)) {
    const at = vaultAt(r, v) ?? OLD, list = by.get(at);
    if (list) list.push([r, c, v]);
    else by.set(at, [[r, c, v]]);
  }
  for (const [at, cells] of by) stamp(s, at, cells);
}
function differ(mine, theirs, at = Date.now()) {
  const M = flatten(mine), out = [];
  for (const [r, cells] of flatten(theirs)) {
    for (const [c, v] of Object.entries(cells)) {
      const m = M.get(r)?.[c];
      if (m !== void 0 && m !== v && where(r, c) && !vaultAt(r, v)) out.push({ ...clash(r, c, { v, at: at - 1, by: "~backup" }, { v: m, at, by: "~here" }), ids: `import:${getHash(v)}:${getHash(m)}` });
    }
  }
  return out;
}
function union(mine, theirs) {
  const s = load();
  s.transaction(() => flatten(mine).forEach((cells, r) => Object.entries(cells).forEach(([c, v]) => s.setCell(T, r, c, v))));
  fill(s, theirs);
  return snapshot(s);
}
var Newer = class extends Error {
  constructor() {
    super("Another of your devices uses a newer Utopia. Update this device to sync with it.");
  }
};
var skewed = /* @__PURE__ */ new Set();
var onSkew = (f) => (skewed.add(f), () => void skewed.delete(f));
var VERSION = 3;
function take(s, theirs, now = Date.now()) {
  if (!isObj(theirs)) throw new Error("Not a sync payload");
  if (isObj(theirs) && "v" in theirs && theirs.v > VERSION) throw new Newer();
  if (!(isObj(theirs) && "crdt" in theirs)) return fill(s, theirs);
  let c = noVault(theirs.crdt), ahead = 0;
  const all = c;
  const b = boxes.get(s), local2 = s.getMergeableContent(), has2 = (x, t, r, k) => !!tables(x)[t]?.[0][r]?.[0][k];
  each(c, (_t, _r, _k, cell) => ahead = Math.max(ahead, when(cell) - now));
  if (ahead > SKEW) {
    skewed.forEach((g) => g(ahead));
    c = without(c, (_t, _r, _k, cell) => when(cell) > now + SKEW);
    each(all, (t, r, k, cell) => when(cell) > now + SKEW && (t === T ? s.setCell(H, devId(), r + "\0" + k, JSON.stringify([hold(s, r, k)?.[0] ?? tables(local2)[T]?.[0][r]?.[0][k]?.[1] ?? "-", cell])) : t === F && s.setCell(H, devId(), "\0" + k, JSON.stringify(["-", cell]))));
  }
  const floor = floorOf(c);
  if (b && floor) {
    const stale = (t, r, k, cell) => t === T && when(cell) <= floor && !has2(c, t, r, k) && (when(cell) <= b.since || !!b.base && has2(b.base, t, r, k));
    const at = [];
    each(local2, (t, r, k, cell) => stale(t, r, k, cell) && at.push([r, k, cell]));
    if (at.length) {
      swap(s, without(s.getMergeableContent(), stale));
      const edited = at.filter(([, , cell]) => cell[0] != null && when(cell) > OLD);
      record(s, edited.map(([r, k, cell]) => clash(r, k, side(cell), { v: null, at: floor, by: "" })), now);
    }
  }
  const reach = floorOf(all), gone3 = [], known = (t, r, k, cell) => when(cell) <= b.since || !!b.base && has2(b.base, t, r, k);
  if (b && reach) each(local2, (t, r, k, cell) => t === T && cell[0] != null && when(cell) <= reach && !has2(all, t, r, k) && (reach > floor || !known(t, r, k, cell)) && gone3.push([r, k, cell]));
  record(s, gone3.filter(([, , cell]) => when(cell) > OLD).map(([r, k, cell]) => clash(r, k, side(cell), { v: null, at: reach, by: "" })), now);
  if (b && reach > floor) swap(s, without(s.getMergeableContent(), (t, r, k, cell) => t === T && when(cell) <= OLD && gone3.some(([r2, k2]) => r2 === r && k2 === k) && known(t, r, k, cell)));
  const hits = b?.base ? clashes(s.getMergeableContent(), all, b.base, (r, k) => hold(s, r, k)) : [];
  each(c, (t, r, k) => {
    const x = t === T ? r : t === F ? "" : void 0;
    x !== void 0 && hold(s, x, k) && s.delCell(H, devId(), x + "\0" + k);
  });
  s.applyMergeableChanges(c);
  record(s, hits, now);
  tidy(s, now);
}
var DEVICE_STATE = /* @__PURE__ */ new Set(["view", "ui", "draft", "stats"]);
function where(row, cell) {
  const p = JSON.parse(row);
  if (p[0] === "apps") return { app: cell, path: `${cell}/app` };
  if (p[0] === "folders" && p.length > 1) return { app: "utopia", path: `utopia/folders/${p[1][0]}/${cell}` };
  if (p[0] !== "data" || cell === ORD) return void 0;
  const top = p.length > 2 ? p[2] : p.length > 1 ? cell : void 0;
  if (typeof top === "string" ? DEVICE_STATE.has(top) : Array.isArray(top) && DEVICE_STATE.has(String(top[0]))) return void 0;
  const app = String(p.length > 1 ? p[1] : cell);
  return { app, path: [app, ...p.slice(2).map((x) => Array.isArray(x) ? x[0] : x), ...p.length > 1 ? [cell] : []].join("/") };
}
var side = (c) => ({ v: c[0], at: when(c), by: decodeHlc(c[1])[2] ?? "" });
function clash(row, cell, lose, win) {
  const w2 = where(row, cell) ?? { app: "", path: "" }, val = (c) => c.v == null ? void 0 : JSON.parse(c.v);
  return { ...w2, row, cell, other: val(lose), gone: lose.v == null, at: lose.at, by: lose.by, keep: val(win), keepGone: win.v == null, keepAt: win.at, keepBy: win.by, ids: `${lose.at}${lose.by}|${win.at}${win.by}` };
}
var devId = () => me ? clientOf(me.id) : "";
var hold = (s, r, k) => {
  const v = s.getCell(H, devId(), r + "\0" + k);
  return typeof v === "string" ? JSON.parse(v) : void 0;
};
function clashes(local2, theirs, base, held) {
  const out = [], cell = (x, r, k) => tables(x)[T]?.[0][r]?.[0][k];
  each(theirs, (t, r, k, inc) => {
    if (t !== T || !where(r, k)) return;
    const mine = cell(local2, r, k), was = cell(base, r, k), h = !!held(r, k) && held(r, k)[0] !== (mine?.[1] ?? "-");
    if (mine && when(mine) > OLD && when(inc) > OLD && mine[1] !== inc[1] && (h || was?.[1] !== mine[1]) && was?.[1] !== inc[1] && mine[0] !== inc[0]) out.push(mine[1] > inc[1] ? clash(r, k, side(inc), side(mine)) : clash(r, k, side(mine), side(inc)));
  });
  return out;
}
var wire = (s, now = Date.now()) => (me && s.setRow(D, clientOf(me.id), { n: me.name }), compact(s, now), { v: VERSION, crdt: withHeld(s) });
function withHeld(s) {
  const c = clone(s.getMergeableContent()), row = Object.entries(tables(c)[H]?.[0][devId()]?.[0] ?? {});
  for (const [key, [json]] of row) {
    const [r, k] = key.split("\0"), cell = json == null ? void 0 : JSON.parse(json)[1], t = r ? T : F, rw = r || "f", at = (tables(c)[t] ??= [{}, "", 0])[0][rw]?.[0][k];
    if (cell && (!at || at[1] < cell[1])) (tables(c)[t][0][rw] ??= [{}, "", 0])[0][k] = cell;
  }
  return rehash(c);
}
function compact(s, now = Date.now(), horizon = HORIZON) {
  const c = s.getMergeableContent(), cut = now - horizon, dead = (t, cell) => t === T && cell[0] == null && when(cell) < cut;
  let top = 0;
  each(c, (t, _r, _k, cell) => dead(t, cell) && (top = Math.max(top, when(cell))));
  if (top) {
    const f = Math.max(top, floorOf(c));
    swap(s, without(c, (t, _r, k, cell) => dead(t, cell) || t === F && Number(k) < f));
    s.setCell(F, "f", String(f), "1");
  }
  tidy(s, now);
}
function tidy(s, now) {
  const rows2 = Object.entries(s.getTable(K)).filter(([, r]) => r.rs).map(([id2, r]) => [id2, Number(parse(r.rs)?.at ?? r.t)]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const gone3 = new Set(rows2.filter(([, t], i) => i >= CONFLICT_MAX || t < now - CONFLICT_DAYS * 864e5).map(([id2]) => id2));
  if (gone3.size) swap(s, without(s.getMergeableContent(), (t, r) => t === K && gone3.has(r)));
}
var cid = (c) => {
  const k = c.ids ? `${c.row}
${c.cell}
${c.ids}` : `${c.app}
${c.path}
${c.at}`;
  return `${getHash(k)}-${getHash(`\0${k}`)}`;
};
var text = (v, gone3) => gone3 ? "" : JSON.stringify(v ?? null);
var parse = (t) => t === "" || t === void 0 ? void 0 : JSON.parse(String(t));
function record(s, found, now = Date.now()) {
  const fresh2 = found.filter((c) => !s.hasRow(K, cid(c)));
  s.transaction(() => fresh2.forEach((c) => s.setRow(K, cid(c), { a: c.app, p: c.path, o: text(c.other, c.gone), t: real(c.at) ?? now, ...c.ids ? { row: c.row, cell: c.cell, w: text(c.keep, c.keepGone), wt: real(c.keepAt) ?? now, lb: c.by ?? "", wb: c.keepBy ?? "", ...c.gone && { og: 1 }, ...c.keepGone && { wg: 1 } } : {} })));
  tidy(s, now);
  return fresh2;
}
var conflicts = (s) => {
  const name = (c) => String(c).startsWith("~") ? String(c).slice(1) : String(s.getCell(D, String(c), "n") ?? "");
  return Object.entries(s.getTable(K)).map(([id2, r]) => {
    const done = parse(r.rs);
    return {
      id: id2,
      app: String(r.a),
      path: String(r.p),
      other: r.og ? void 0 : parse(r.o),
      at: Number(r.t),
      ...r.og && { gone: true },
      ...r.row !== void 0 && { row: String(r.row), cell: String(r.cell), keep: r.wg ? void 0 : parse(r.w), keepAt: Number(r.wt), by: name(r.lb), keepBy: name(r.wb), ...r.wg && { keepGone: true } },
      ...done && { done: { ...done, by: name(done.by) } }
    };
  }).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
};
var open = (s) => conflicts(s).filter((c) => !c.done);
var chosen = (c, pick3, merged) => pick3 === "merge" ? { v: merged, gone: false } : pick3 === "keep" ? { v: c.keep, gone: !!c.keepGone } : { v: c.other, gone: !!c.gone };
function resolve(s, id2, pick3, merged, now = Date.now()) {
  const c = conflicts(s).find((x) => x.id === id2);
  if (!c) throw new Error(w("That conflict is gone"));
  if (c.done) throw new Error(w("That conflict is already settled"));
  let prev = "";
  if (c.row !== void 0) {
    const cur = tables(s.getMergeableContent())[T]?.[0][c.row]?.[0][c.cell], to = chosen(c, pick3, merged);
    prev = cur?.[0] ?? "";
    stamp(s, Math.max(now, cur ? when(cur) + 1 : 0), [[c.row, c.cell, to.gone ? null : JSON.stringify(to.v ?? null)]]);
  }
  s.setCell(K, id2, "rs", JSON.stringify({ pick: pick3, at: now, by: me ? clientOf(me.id) : "", prev }));
}
function unresolve(s, id2, now = Date.now()) {
  const c = conflicts(s).find((x) => x.id === id2);
  if (!c?.done) throw new Error(w("That conflict is not settled"));
  if (c.row !== void 0) {
    const cur = tables(s.getMergeableContent())[T]?.[0][c.row]?.[0][c.cell], was = c.done.prev ?? "";
    stamp(s, Math.max(now, cur ? when(cur) + 1 : 0), [[c.row, c.cell, was === "" ? null : was]]);
  }
  s.setCell(K, id2, "rs", "");
}
var equal = (a, b) => JSON.stringify(a.getMergeableContentHashes()) === JSON.stringify(b.getMergeableContentHashes());
function seed(base) {
  const s = load();
  fill(s, base);
  if (flatten(base).size) Object.assign(boxes.get(s), { since: OLD, base: s.getMergeableContent() });
  return s;
}

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/deltas.ts
import { gcm } from "@noble/ciphers/aes.js";
import { bytesToHex as bytesToHex3, randomBytes } from "@noble/ciphers/utils.js";
var TAGD = "75743500";
var enc = new TextEncoder();
var dec = new TextDecoder();
var aad = (id2, rev) => enc.encode(`${id2}:${rev}:delta`);
var unhex = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));
function sealDelta(key, changes, id2, rev) {
  const nonce2 = randomBytes(12);
  return TAGD + bytesToHex3(nonce2) + bytesToHex3(gcm(key, nonce2, aad(id2, rev)).encrypt(enc.encode(JSON.stringify(changes))));
}
function openDelta(key, blob, id2, rev) {
  if (!blob.startsWith(TAGD)) throw new Error("not a sync delta");
  const b = unhex(blob.slice(TAGD.length));
  return JSON.parse(dec.decode(gcm(key, b.slice(0, 12), aad(id2, rev)).decrypt(b.slice(12))));
}
var FLOORS = "f";
function diff(mine, theirs) {
  const [mt] = mine, [tt] = theirs, out = {};
  let n = 0;
  for (const [t, [rows2]] of Object.entries(mt[0])) if (t !== FLOORS) for (const [r, [cells]] of Object.entries(rows2)) for (const [c, [v, at]] of Object.entries(cells)) {
    const was = tt[0][t]?.[0]?.[r]?.[0][c];
    if (was && was[1] >= at) continue;
    ((out[t] ??= [{}])[0][r] ??= [{}])[0][c] = [v, at];
    n++;
  }
  return n ? [[out], [{}], 1] : null;
}
var DELTA_N = 50;
var snapshotDue = (log, next) => (log.n ?? 0) + 1 > DELTA_N || (log.bytes ?? 0) + next > (log.size ?? 0);

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/util/time.ts
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/net/fetch.ts
var KEY2 = "utopia:egress";
var MAX = 2e3;
var mem;
var egressLog = () => {
  if (mem) return mem;
  try {
    mem = JSON.parse(ls()?.getItem(KEY2) ?? "[]");
  } catch {
    mem = [];
  }
  return mem;
};
var timer;
var save = () => {
  timer ??= setTimeout(() => {
    timer = void 0;
    try {
      ls()?.setItem(KEY2, JSON.stringify(egressLog()));
    } catch {
    }
  }, 1e3);
};
var logEgress = (e) => {
  const l = egressLog();
  l.push(e);
  if (l.length > MAX) l.splice(0, l.length - MAX);
  save();
};
var sizeOf = (b) => typeof b === "string" ? b.length : b instanceof ArrayBuffer || ArrayBuffer.isView(b) ? b.byteLength : b?.size ?? 0;
var origin = () => typeof location !== "undefined" ? location.origin : "";
var net = { getMs: 3e4, sendMs: 12e4, retries: 2, wait: 300 };
var idem = (m) => m === "GET" || m === "HEAD";
var gone = (e) => e?.name === "AbortError" && !/took too long/.test(String(e?.message));
var shared = /* @__PURE__ */ new Map();
var copyable = (r) => typeof r.clone === "function" && !!r.body && !r.bodyUsed && !(Number(r.headers?.get("content-length") ?? NaN) >= 2e6) && !/event-stream|octet-stream|video|audio|zip/.test(r.headers?.get("content-type") ?? "");
var offline = () => globalThis.navigator?.onLine === false;
async function once(real2, input, init, ms) {
  if (!ms || init?.signal?.aborted) return real2(input, init);
  const ctl = new AbortController(), timer2 = setTimeout(() => ctl.abort(new Error("The network took too long to answer")), ms), outer = init?.signal;
  const stop = () => ctl.abort(outer?.reason);
  outer?.addEventListener("abort", stop, { once: true });
  try {
    return await real2(input, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer2);
    outer?.removeEventListener("abort", stop);
  }
}
async function sturdy(real2, input, init, method) {
  const ms = idem(method) ? net.getMs : init?.body ? net.sendMs : net.getMs, tries = idem(method) ? net.retries : 0;
  for (let i = 0; ; i++) {
    try {
      const r = await once(real2, input, init, ms);
      if (i < tries && [502, 503, 504].includes(r.status)) {
        await r.body?.cancel?.().catch(() => void 0);
        throw new Error(`${r.status}`);
      }
      return r;
    } catch (e) {
      if (i >= tries || gone(e) || offline() || init?.signal?.aborted) throw e;
      await sleep(net.wait * 2 ** i * (0.5 + Math.random()));
    }
  }
}
async function dedupe(real2, url2, input, init, method) {
  if (method !== "GET" || init?.body || init?.signal || typeof input !== "string") return sturdy(real2, input, init, method);
  const key = `${url2}
${JSON.stringify(init?.headers ?? "")}`;
  const have = shared.get(key);
  if (have) {
    have.n++;
    const r2 = await have.p;
    return copyable(r2) ? r2.clone() : sturdy(real2, input, init, method);
  }
  const mine = { p: sturdy(real2, input, init, method), n: 0 };
  shared.set(key, mine);
  void mine.p.then(() => shared.delete(key), () => shared.delete(key));
  const r = await mine.p;
  return mine.n > 0 && copyable(r) ? r.clone() : r;
}
function netFetch(app, o = {}) {
  return (async (...args) => {
    const [input, init] = args;
    const real2 = o.real ?? globalThis.fetch, url2 = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!/^(https?|wss?):/i.test(url2) && /^[a-z][a-z0-9+.-]*:/i.test(url2)) return real2(...args);
    if (origin() && (url2.startsWith("/") || url2.startsWith(origin()))) return dedupe(real2, url2, input, init, (init?.method ?? "GET").toUpperCase());
    let host3 = "";
    try {
      host3 = new URL(url2).hostname.toLowerCase();
    } catch {
    }
    const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
    const e = { at: Date.now(), app, caller: { kind: o.kind ?? "app", id: app }, host: host3, method, out: sizeOf(init?.body), in: 0, allowed: true, ...o.via && { via: o.via } };
    if (host3 && !allowedFor(o.gate ?? "hosts", url2)) {
      logEgress({ ...e, allowed: false, why: "policy" });
      throw new Error(`This build or your administrator doesn't allow reaching ${host3}`);
    }
    try {
      const r = await dedupe(real2, url2, input, init, method);
      logEgress({ ...e, status: r.status, in: Number(r.headers?.get("content-length")) || 0 });
      return r;
    } catch (err) {
      logEgress({ ...e, why: "failed" });
      throw err;
    }
  });
}

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/sync.ts
var fetch = netFetch("sync", { gate: "relays" });
var enc2 = new TextEncoder();
var dec2 = new TextDecoder();
function space(code) {
  const key = pbkdf2(sha2562, code.trim().toLowerCase().replace(/\s+/g, "-"), "utopia-sync-v1", { c: 6e4, dkLen: 32 });
  return { id: shaHex(new Uint8Array([...key, 1]), 32), key };
}
var spaces2 = /* @__PURE__ */ new Map();
var masters = /* @__PURE__ */ new Map();
var roots = /* @__PURE__ */ new Map();
function codeMaster(code) {
  let m = masters.get(code);
  if (!m) masters.set(code, m = argon2id(code.trim().toLowerCase().replace(/\s+/g, "-"), "utopia-sync-v2", { m: 12288, t: 3, p: 1, dkLen: 32 }));
  return m;
}
function setRoot(code, root) {
  if (root) roots.set(code, root);
  else roots.delete(code);
  spaces2.delete(code);
}
var keySpace = (master) => hkdf(sha2562, master, void 0, enc2.encode("utopia/sync/v2/key"), 32);
var codeSpace = (code) => keySpace(codeMaster(code));
function space2(code) {
  let s = spaces2.get(code);
  if (!s) {
    const root = roots.get(code), master = root ?? codeMaster(code);
    s = { id: bytesToHex4(hkdf(sha2562, master, void 0, enc2.encode("utopia/sync/v2/space-id"), 16)), key: keySpace(master), ...!root && { old: space(code) } };
    spaces2.set(code, s);
  }
  return s;
}
var TAG = "75743200";
var TAG3 = "75743300";
var TAG4 = "75743400";
var tagged = (b) => !!b && (b.startsWith(TAG) || b.startsWith(TAG3) || b.startsWith(TAG4));
var aad2 = (id2, rev) => enc2.encode(`${id2}:${rev}`);
var unhex2 = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));
function seal(key, value, id2, rev, crdtContent = false) {
  const nonce2 = randomBytes2(12), data = enc2.encode(JSON.stringify(value));
  if (id2 === void 0 || rev === void 0) return bytesToHex4(nonce2) + bytesToHex4(gcm2(key, nonce2).encrypt(data));
  return (crdtContent === "v2" ? TAG4 : crdtContent ? TAG3 : TAG) + bytesToHex4(nonce2) + bytesToHex4(gcm2(key, nonce2, aad2(id2, rev)).encrypt(data));
}
function open2(key, blob, id2, rev) {
  const old = () => {
    const b2 = unhex2(blob);
    return JSON.parse(dec2.decode(gcm2(key, b2.slice(0, 12)).decrypt(b2.slice(12))));
  };
  if (/^75743[5-9]00/.test(blob)) throw new Newer();
  if (!tagged(blob)) return old();
  const b = unhex2(blob.slice(TAG.length));
  try {
    if (id2 === void 0 || rev === void 0) throw new Error("revision unknown");
    return JSON.parse(dec2.decode(gcm2(key, b.slice(0, 12), aad2(id2, rev)).decrypt(b.slice(12))));
  } catch (e) {
    try {
      return old();
    } catch {
      throw e;
    }
  }
}
var openFor = (s, blob, rev) => s.old && !blob.startsWith(TAG4) ? open2(s.old.key, blob, s.old.id, rev) : open2(s.key, blob, s.id, rev);
var newCode = () => bytesToHex4(randomBytes2(12)).match(/.{4}/g).join("-");
var fits = (sealed3, limit) => {
  if (limit && sealed3.length > limit) throw new Error(`Your synced data (${(sealed3.length / 1e6).toFixed(1)} MB) is over this relay's ${(limit / 1e6).toFixed(0)} MB limit: remove large items, or use a relay with a higher limit`);
};
var Retryable = class extends Error {
};
var read = async (url2) => {
  const r = await fetch(url2).catch((e) => {
    throw new Retryable(`Sync relay unreachable: ${e instanceof Error ? e.message : "no connection"}. Try again`);
  });
  if (r.status === 404) return { rev: 0 };
  if (!r.ok) throw new Retryable(`Sync relay said ${r.status}. Try again in a moment`);
  return r.json();
};
var httpIo = (relay, id2, log = true) => {
  if (!relayAllowed(relay)) throw new Error("This build doesn't allow that sync relay");
  const url2 = `${relay.replace(/\/$/, "")}/s/${id2}`;
  return {
    get: () => read(url2),
    ...log && {
      at: url2,
      pull: (since) => read(`${url2}?since=${since}`),
      append: async (rev, blob) => {
        const put = await fetch(url2, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev, blob, delta: true }) });
        if (put.ok || put.status === 409) return put.ok;
        if (put.status === 413 && (await put.json().catch(() => ({}))).error === "compact") return "full";
        throw new Error(`Sync relay said ${put.status}`);
      }
    },
    put: async (rev, blob) => {
      const put = await fetch(url2, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev, blob }) });
      if (put.ok || put.status === 409) return put.ok;
      throw new Error(put.status === 413 ? "Your synced data is over this relay's size limit: sync can't continue until it is smaller (remove large items, or use a relay with a higher limit)" : `Sync relay said ${put.status}`);
    }
  };
};
async function syncCrdt(relay, s, store, seen2, wrap2, legacy) {
  const io = typeof relay === "string" ? httpIo(relay, s.id) : relay, v2 = !!s.old;
  const lio = v2 ? legacy ?? (typeof relay === "string" ? httpIo(relay, s.old.id) : void 0) : void 0;
  if (io.pull && io.append && !wrap2) {
    const v1 = lio && !seen2?.moved?.() ? await lio.get() : void 0;
    if (v1?.blob?.startsWith(TAG4)) seen2?.move?.();
    if (!v1?.blob || v1.blob.startsWith(TAG4)) return syncLog(io, s, store, seen2, () => syncCrdt({ get: io.get, put: io.put }, s, store, seen2, wrap2, lio));
  }
  for (let tries = 0; ; tries++) {
    const got = await io.get();
    if (got.rev < (seen2?.get() ?? 0) || got.blob && (v2 ? !got.blob.startsWith(TAG4) : !tagged(got.blob)) && seen2?.tagged?.()) throw new Error("The relay sent an older copy. If it was reset on purpose, use a new sync code.");
    const old = lio && !seen2?.moved?.() ? await lio.get() : void 0, v1 = old?.blob && !old.blob.startsWith(TAG4) ? old : void 0;
    if (old?.blob?.startsWith(TAG4)) seen2?.move?.();
    const pulled = got.blob ? openFor(s, got.blob, got.rev) : {}, theirs = got.blob && wrap2 ? wrap2.open(pulled, got.rev) : pulled;
    seen2?.set(got.rev);
    if (got.size && got.limit) seen2?.size?.(got.size, got.limit);
    if (v2 ? got.blob?.startsWith(TAG4) : tagged(got.blob)) seen2?.tag?.();
    const their = load();
    take(store, theirs);
    take(their, theirs);
    if (v1) take(store, openFor(s, v1.blob, v1.rev));
    if (got.blob && "crdt" in theirs && equal(store, their) && !wrap2?.stale?.() && !(v2 && !got.blob.startsWith(TAG4)) && !v1) return;
    const next = got.rev + 1;
    const w2 = wire(store);
    const sealed3 = seal(s.key, wrap2 ? wrap2.seal(w2, next) : w2, s.id, next, v2 ? "v2" : true);
    fits(sealed3, got.limit);
    if (await io.put(got.rev, sealed3)) {
      const back = await io.get();
      if (back.rev < next && !back.fork) throw new Error("The relay said it saved this but doesn't have it. Nothing was lost here: sync again, or use another relay.");
      void (seen2?.set(next), seen2?.tag?.());
      if (v1) {
        if (!await lio.put(v1.rev, TAG4 + bytesToHex4(randomBytes2(16)))) {
          if (tries >= 3) throw new Error("Sync kept colliding: try again");
          continue;
        }
        seen2?.move?.();
      }
      return;
    }
    if (tries >= 3) throw new Error("Sync kept colliding: try again");
  }
}
var wholeIo = (relay, id2) => httpIo(relay, id2, false);
var mirror = /* @__PURE__ */ new Map();
async function syncLog(io, s, store, seen2, whole) {
  const v2 = !!s.old, at = `${io.at}:${s.id}`, lost2 = "The relay lost part of your sync history. If it was reset on purpose, use a new sync code.";
  for (let tries = 0; ; tries++) {
    const kept = mirror.get(at), floor = seen2?.get() ?? 0, had = kept && !diff(kept.their.getMergeableContent(), store.getMergeableContent()) ? kept : void 0, since = had && had.rev >= floor ? had.rev : 0, got = await io.pull(since);
    if (!got.rev || !got.deltas) return whole();
    if (got.rev < Math.max(since, floor) || got.snap && (v2 ? !got.snap.blob.startsWith(TAG4) : !tagged(got.snap.blob)) && seen2?.tagged?.()) throw new Error("The relay sent an older copy. If it was reset on purpose, use a new sync code.");
    if (!got.snap && !since) throw new Error(lost2);
    let rev = got.snap?.rev ?? since;
    for (const d of got.deltas) if (d.rev !== ++rev) throw new Error(lost2);
    if (rev !== got.rev) throw new Error(lost2);
    const their = got.snap || !had ? load() : had.their, take2 = (c) => (take(store, c), take(their, c));
    if (got.snap) take2(openFor(s, got.snap.blob, got.snap.rev));
    for (const d of got.deltas) take2({ crdt: openDelta(s.key, d.blob, s.id, d.rev) });
    seen2?.set(got.rev);
    seen2?.tag?.();
    if (got.size && got.limit) seen2?.size?.(got.size, got.limit);
    mirror.set(at, { rev: got.rev, their });
    const out = diff(store.getMergeableContent(), their.getMergeableContent()), old = !!got.snap && v2 && !got.snap.blob.startsWith(TAG4);
    if (!out && !old) return;
    const next = got.rev + 1, delta = out ? sealDelta(s.key, out, s.id, next) : "";
    if (out && !old && !snapshotDue(got, delta.length)) {
      const done = await io.append(got.rev, delta);
      if (done === true) return void (their.applyMergeableChanges(out), mirror.set(at, { rev: next, their }), seen2?.set(next));
      if (done === false) {
        if (tries >= 3) throw new Error("Sync kept colliding: try again");
        continue;
      }
    }
    const sealed3 = seal(s.key, wire(store), s.id, next, v2 ? "v2" : true);
    fits(sealed3, got.limit);
    if (await io.put(got.rev, sealed3)) return void (mirror.set(at, { rev: next, their: load(store.getMergeableContent()) }), seen2?.set(next));
    if (tries >= 3) throw new Error("Sync kept colliding: try again");
  }
}

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/invite.ts
var PREFIX = "utopia-invite:";
var te = new TextEncoder();
var FOREVER = Number.MAX_SAFE_INTEGER;
var BAD = "That isn't a Utopia share link or invite code";
var ALPHA = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
var newLiveCode = () => Array.from(randomBytes3(12), (b) => ALPHA[b % 32]).join("");
var tidy2 = (s) => s.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
var showCode = (code) => code.match(/.{4}/g).join("-");
function parseLive(text3) {
  const m = /^(utopia-live:)?(?:(https?:\/\/[^\s#]+)#)?([0-9A-Za-z]{4}-?[0-9A-Za-z]{4}-?[0-9A-Za-z]{4})$/.exec(text3.trim());
  if (!m || !m[1] && (m[2] || !m[3].includes("-"))) return null;
  const code = tidy2(m[3]);
  return /^[0-9A-HJKMNP-TV-Z]{12}$/.test(code) ? { relay: m[2] ?? "", code } : null;
}
var SHORT = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
var newShortCode = () => Array.from(randomBytes3(8), (b) => SHORT[b % 32]).join("");
var showShort = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
var readShort = (s) => {
  const c = s.toUpperCase().replace(/[\s-]/g, "");
  return c.length === 8 && [...c].every((ch) => SHORT.includes(ch)) ? c : null;
};
var shortLink = (domain, code) => `https://${domain}/open#${showShort(code)}`;
var shortOf = (s) => readShort(s.trim().replace(/^https?:\/\/[^\s#]+#/i, ""));
var sign = (secret, what) => bytesToHex5(ed255192.sign(te.encode(what), hexToBytes2(secret)));
var holds = (key, s, what) => {
  try {
    return ed255192.verify(hexToBytes2(s), te.encode(what), hexToBytes2(key));
  } catch {
    return false;
  }
};
var sealKey = (code) => sha2563(te.encode(`utopia-invite/key/${tidy2(code)}`));
var pack = (code, invite) => `${PREFIX}${showCode(code)}~${seal(sealKey(code), invite)}`;
function make2(o) {
  const code = o.code ?? newLiveCode(), many = o.role === "viewer" || o.role === "spectator";
  const body3 = { v: 1, id: bytesToHex5(randomBytes3(8)), session: o.session, app: o.app, role: o.role, transport: o.transport, ...o.relay && { relay: o.relay }, from: keyOf(o.secret), ...o.name && { name: o.name }, exp: (o.now ?? Date.now()) + (o.ttl ?? 15 * 6e4), ...!many && { uses: 1 } };
  const invite = { ...body3, sig: sign(o.secret, canon(body3)) };
  if (body3.uses) keep({ ...made(), [body3.id]: { uses: body3.uses, exp: body3.exp, n: 0 } });
  return { code, text: pack(code, invite), invite };
}
var LEDGER = "utopia:invites";
var ls2 = () => globalThis.localStorage;
var made = (now = Date.now()) => {
  try {
    return Object.fromEntries(Object.entries(JSON.parse(ls2().getItem(LEDGER) ?? "{}")).filter(([, e]) => e.exp > now));
  } catch {
    return {};
  }
};
var keep = (m) => {
  try {
    ls2().setItem(LEDGER, JSON.stringify(m));
  } catch {
  }
};
function read2(text3, now = Date.now()) {
  const t = text3.trim().replace(/^https?:\/\/[^\s#]+#(?=utopia-invite:)/i, ""), m = /^utopia-invite:([0-9A-Za-z-]{12,14})~([0-9a-f]+)$/.exec(t);
  if (m) {
    let i;
    try {
      i = open2(sealKey(m[1]), m[2]);
    } catch {
      throw new Error(BAD);
    }
    const { sig, legacy: _, ...body3 } = i ?? {};
    if (!i || typeof i.session !== "string" || !i.session || !holds(i.from, sig, canon(body3))) throw new Error(BAD);
    if (!(i.exp > now)) throw new Error("That invite has expired: ask for a new one");
    return i;
  }
  const j = t.startsWith("utopia-share:") ? safe2(t.slice(13)) : {}, live = parseLive(t), base = { v: 1, id: "legacy", exp: FOREVER, sig: "", legacy: true };
  if (["relay", "code", "app", "owner"].every((k) => typeof j[k] === "string" && j[k])) return { ...base, session: `${j.owner}.${j.code}`, app: String(j.app), role: "viewer", transport: "eventual", relay: String(j.relay), from: String(j.owner) };
  if (live) return { ...base, session: live.code, app: "live", role: "player", transport: "realtime", ...live.relay && { relay: live.relay }, from: "" };
  throw new Error(BAD);
}
var safe2 = (s) => {
  try {
    return JSON.parse(s) ?? {};
  } catch {
    return {};
  }
};

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/sync/live.ts
var live_exports = {};
__export(live_exports, {
  MSG_MAX: () => MSG_MAX,
  MailError: () => MailError,
  NAME_MAX: () => NAME_MAX,
  NO_ROUTE: () => NO_ROUTE,
  PAD: () => PAD,
  PLAYERS: () => PLAYERS,
  PLAYERS_MAX: () => PLAYERS_MAX,
  bucket: () => bucket,
  cleanName: () => cleanName,
  fits: () => fits2,
  host: () => host,
  httpMail: () => httpMail,
  join: () => join,
  layoutSchema: () => layoutSchema,
  liveMessage: () => liveMessage,
  newLiveCode: () => newLiveCode,
  parseLive: () => parseLive,
  roomOf: () => roomOf,
  showCode: () => showCode,
  toHost: () => toHost,
  toPlayer: () => toPlayer
});
import { sha256 as sha2565 } from "@noble/hashes/sha2.js";
import { bytesToHex as bytesToHex6, randomBytes as randomBytes4 } from "@noble/hashes/utils.js";
import { z } from "zod";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/session.ts
import { sha256 as sha2564 } from "@noble/hashes/sha2.js";
import { utf8ToBytes as utf8ToBytes2 } from "@noble/hashes/utils.js";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/carrier.ts
var BY_KIND = { list: "eventual", room: "turn", quest: "turn", play: "turn", handoff: "eventual", cast: "eventual" };
var needOf = (kind, declared) => declared ?? BY_KIND[kind];

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/session.ts
var ACTS = { read: ["owner", "editor", "viewer", "player", "spectator", "screen", "controller"], write: ["owner", "editor", "player"], manage: ["owner"] };
var can = (role, act) => ACTS[act].includes(role);
var admitted = (m, id2, e) => ({ ...m, [id2]: e });
var left = (m, id2) => Object.fromEntries(Object.entries(m ?? {}).filter(([k]) => k !== id2));
var append = (log, by, kind, data = "", at = Date.now()) => [...log, { id: `${at}-${by}-${log.length}`, seq: log.length, at, by, kind, data }];

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/util/bytes.ts
var b64 = (b, url2 = false) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  s = btoa(s);
  return url2 ? s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : s;
};
var utf8 = (s) => new TextEncoder().encode(s);
var basicAuth = (user, pass) => `Basic ${b64(utf8(`${user}:${pass}`))}`;

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/sync/live.ts
var fetch2 = netFetch("live", { gate: "relays" });
var MSG_MAX = 8192;
var PLAYERS = 16;
var PLAYERS_MAX = 32;
var NAME_MAX = 24;
var CONNECT_MS = 15e3;
var NO_ROUTE = "Couldn't connect directly. Both devices need to be on the same Wi-Fi or the same Tailscale network.";
var roomOf = (code) => shaHex(utf8(`utopia-live/room/${code}`), 32);
var keyOf2 = (code) => sha2565(utf8(`utopia-live/key/${code}`));
var cleanName = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, "").trim().slice(0, NAME_MAX) || "Player";
var bucket = (rate, now = () => Date.now()) => {
  let tokens = rate * 2, last = now();
  return () => {
    const t = now();
    tokens = Math.min(rate * 2, tokens + (t - last) / 1e3 * rate);
    last = t;
    return tokens >= 1 && (tokens -= 1, true);
  };
};
var num = z.number().finite();
var unit = num.min(0).max(1);
var tok = z.string().regex(/^[\w-]{1,16}$/);
var layoutSchema = z.object({
  title: z.string().max(60).optional(),
  dpad: z.boolean().optional(),
  buttons: z.array(z.object({ id: tok, label: z.string().max(12) })).max(6).optional(),
  tap: z.boolean().optional(),
  pick: z.array(z.object({ id: tok, label: z.string().max(24).optional(), x: unit.optional(), y: unit.optional(), c: z.int().min(0).max(7).optional(), off: z.boolean().optional() })).max(100).optional(),
  tilt: z.boolean().optional(),
  motion: z.boolean().optional(),
  hr: z.boolean().optional()
});
var head = { v: z.literal(1), ms: num };
var from = (k, shape2) => z.object({ ...head, src: z.enum(["phone", "watch"]).optional(), k: z.literal(k), ...shape2 });
var toHost = z.discriminatedUnion("k", [
  from("btn", { id: tok, d: z.union([z.literal(0), z.literal(1)]) }),
  // d-pad (up, down, left, right) and buttons; 1 down, 0 up
  from("tap", { x: unit, y: unit }),
  from("pick", { id: tok }),
  from("tilt", { a: num, b: num, g: num }),
  // DeviceOrientation: alpha, beta, gamma, degrees
  from("motion", { ax: num, ay: num, az: num, rx: num, ry: num, rz: num }),
  // DeviceMotion: m/s², deg/s
  from("hr", { bpm: z.int().min(20).max(260) }),
  from("say", { d: z.json() }),
  from("ping", {})
]);
var host2 = (k, shape2) => z.object({ v: z.literal(1), k: z.literal(k), ...shape2 });
var toPlayer = z.discriminatedUnion("k", [
  host2("layout", { layout: layoutSchema }),
  host2("players", { you: z.string().max(40), list: z.array(z.object({ id: z.string().max(40), name: z.string().max(NAME_MAX), seat: z.int().min(0).max(PLAYERS_MAX - 1) })).max(PLAYERS_MAX) }),
  host2("tell", { d: z.json() }),
  host2("bye", { why: z.string().max(120) }),
  host2("pong", { ms: num })
]);
var liveMessage = z.union([toHost, toPlayer]);
var DIRS = ["up", "down", "left", "right"];
function fits2(l, m) {
  switch (m.k) {
    case "btn":
      return !!l.buttons?.some((b) => b.id === m.id) || !!l.dpad && DIRS.includes(m.id);
    case "tap":
      return !!l.tap;
    case "pick":
      return !!l.pick?.some((p) => p.id === m.id && !p.off);
    case "tilt":
      return !!l.tilt;
    case "motion":
      return !!l.motion;
    case "hr":
      return !!l.hr;
    default:
      return true;
  }
}
var PAD = { dpad: true, buttons: [{ id: "a", label: "A" }, { id: "b", label: "B" }] };
var MailError = class extends Error {
  constructor(msg, gone3 = false) {
    super(msg);
    this.gone = gone3;
  }
  gone;
};
function httpMail(relay, code, f = (...a) => fetch2(...a), wait = 2e4) {
  const base = `${relay.replace(/\/$/, "")}/signal/${roomOf(code)}`;
  const go = async (path, init) => {
    let r;
    try {
      r = await f(base + path, init);
    } catch {
      throw new MailError("Couldn't reach the relay");
    }
    if (r.status === 404) throw new MailError("No game is waiting under that code", true);
    if (!r.ok) throw new MailError(r.headers.get("x-relay-error") || `The relay said ${r.status}`);
    return r;
  };
  return {
    make: async () => void await go("", { method: "PUT" }),
    post: async (box, from2, blob) => void await go(`/${box}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: from2, blob }) }),
    poll: async (box, after) => (await (await go(`/${box}?after=${after}&wait=${wait}`)).json()).msgs
  };
}
async function pump(mail, box, on, alive, gone3) {
  let after = 0, bad = 0;
  while (alive()) {
    try {
      for (const l of await mail.poll(box, after)) {
        after = Math.max(after, l.n);
        on(l);
      }
      bad = 0;
    } catch (e) {
      if (e instanceof MailError && e.gone) return gone3(e);
      if (++bad > 30) return gone3(e);
      await sleep(Math.min(1e3 * bad, 5e3));
    }
  }
}
var sealed2 = (key, blob) => {
  try {
    const v = open2(key, blob);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
};
var gathered = (pc, ms = 3e3) => new Promise((ok2) => {
  if (pc.iceGatheringState === "complete") return ok2();
  const t = setTimeout(ok2, ms);
  pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && (clearTimeout(t), ok2()));
});
var text2 = (m) => JSON.stringify(m);
async function host(o) {
  const key = keyOf2(o.code), max = Math.max(1, Math.min(o.max ?? PLAYERS, PLAYERS_MAX));
  const asks = /* @__PURE__ */ new Map(), peers = /* @__PURE__ */ new Map();
  let layout = o.layout ?? PAD, closed = false, members = {}, log = [];
  const note2 = (by, kind, data = "") => void (log = append(log, by, kind, data, o.now?.()));
  await o.mail.make();
  const tell = (to, m) => o.mail.post(to, "h", seal(key, m)).catch(() => void 0);
  const who2 = (p) => ({ id: p.id, name: p.name, seat: p.seat });
  const players = () => [...peers.values()].filter((p) => p.open).map(who2).sort((a, b) => a.seat - b.seat);
  const put = (p, m) => {
    if (p.dc?.readyState === "open") p.dc.send(text2(m));
  };
  const all = (m) => peers.forEach((p) => put(p, m));
  const roster = () => peers.forEach((p) => p.open && put(p, { v: 1, k: "players", you: p.id, list: players() }));
  const drop = (p, why) => {
    if (peers.get(p.id) !== p) return;
    const was = p.open;
    peers.delete(p.id);
    clearTimeout(p.timer);
    p.open = false;
    const shut = () => {
      try {
        p.pc.close();
      } catch {
      }
    };
    if (was) {
      put(p, { v: 1, k: "bye", why });
      setTimeout(shut, 200);
    } else shut();
    if (was) note2(p.id, "leave", why);
    o.on(was ? { e: "leave", player: who2(p), why } : { e: "fail", id: p.id, name: p.name, why });
    roster();
  };
  const onMessage = (p, data) => {
    if (!p.take()) return;
    const strike = () => void (++p.bad >= 20 && drop(p, "Too many bad messages"));
    if (typeof data !== "string" || data.length > MSG_MAX) return strike();
    let raw;
    try {
      raw = JSON.parse(data);
    } catch {
      return strike();
    }
    const m = toHost.safeParse(raw);
    if (!m.success) return strike();
    p.bad = 0;
    if (m.data.k === "ping") return put(p, { v: 1, k: "pong", ms: m.data.ms });
    if (!fits2(p.layout ?? layout, m.data)) return;
    if (["btn", "tap", "pick", "say"].includes(m.data.k) && !(m.data.k === "btn" && !m.data.d)) note2(p.id, m.data.k, JSON.stringify(m.data));
    o.on({ e: "input", from: who2(p), m: m.data });
  };
  const approve2 = async (id2) => {
    const name = asks.get(id2);
    if (name === void 0 || closed) return;
    asks.delete(id2);
    members = admitted(members, id2, { role: "player", key: id2, name });
    const pc = new o.rtc({ iceServers: o.ice ?? [] }), dc = pc.createDataChannel("live", { ordered: false });
    const seat = [...Array(PLAYERS_MAX).keys()].find((i) => ![...peers.values()].some((q) => q.seat === i));
    const p = { id: id2, name, seat, pc, dc, open: false, take: bucket(o.rate ?? 120, o.now), bad: 0 };
    peers.set(id2, p);
    p.timer = setTimeout(() => {
      p.timer = void 0;
      if (!p.open) drop(p, NO_ROUTE);
    }, CONNECT_MS);
    dc.onopen = () => {
      clearTimeout(p.timer);
      p.timer = void 0;
      p.open = true;
      note2(id2, "join", name);
      o.on({ e: "join", player: who2(p) });
      put(p, { v: 1, k: "layout", layout: p.layout ?? layout });
      roster();
    };
    dc.onmessage = (ev) => onMessage(p, ev.data);
    dc.onclose = () => drop(p, "Disconnected");
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") drop(p, p.open ? "Disconnected" : NO_ROUTE);
    };
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    await tell(id2, { k: "offer", sdp: pc.localDescription.sdp });
  };
  const hear = async (l) => {
    const m = sealed2(key, l.blob);
    if (!m || !/^[0-9a-f]{16}$/.test(l.from)) return;
    if (m.k === "hello" && !peers.has(l.from) && !asks.has(l.from)) {
      if (peers.size + asks.size >= max) return void await tell(l.from, { k: "no", why: "This room is full." });
      const name = cleanName(m.name);
      asks.set(l.from, name);
      o.on({ e: "ask", id: l.from, name });
    } else if (m.k === "answer" && typeof m.sdp === "string") {
      const p = peers.get(l.from);
      if (p && !p.pc.remoteDescription) await p.pc.setRemoteDescription({ type: "answer", sdp: m.sdp }).catch(() => drop(p, NO_ROUTE));
    }
  };
  void pump(o.mail, "h", (l) => void hear(l), () => !closed, () => !closed && peers.forEach((p) => drop(p, "The relay went away")));
  return {
    approve: approve2,
    deny(id2) {
      if (asks.delete(id2)) void tell(id2, { k: "no", why: "The host said no." });
    },
    asking: () => [...asks].map(([id2, name]) => ({ id: id2, name })),
    players,
    /** Private JSON to one player, or to everyone. */
    send(d, to) {
      const m = { v: 1, k: "tell", d };
      if (text2(m).length > MSG_MAX) throw new UserError("That message is over 8 KB");
      if (to) {
        const p = peers.get(to);
        if (!p) throw new UserError("That player isn't here");
        put(p, m);
      } else all(m);
    },
    /** What controllers show, for one player or (and for whoever joins next) everyone. */
    layout(l, to) {
      const v = layoutSchema.parse(l), m = { v: 1, k: "layout", layout: v };
      if (text2(m).length > MSG_MAX) throw new UserError("That layout is over 8 KB");
      if (to) {
        const p = peers.get(to);
        if (!p) throw new UserError("That player isn't here");
        p.layout = v;
        put(p, m);
      } else {
        layout = v;
        peers.forEach((p) => p.layout = void 0);
        all(m);
      }
    },
    kick: (id2) => {
      const p = peers.get(id2);
      if (p) drop(p, "The host removed you");
      asks.delete(id2);
      members = left(members, id2);
    },
    /** The room's roster and its event log, as any session's. */
    members: () => members,
    log: () => log,
    close() {
      closed = true;
      peers.forEach((p) => drop(p, "The host closed the room"));
      asks.forEach((_, id2) => void tell(id2, { k: "no", why: "The host closed the room." }));
      asks.clear();
    }
  };
}
async function join(o) {
  const key = keyOf2(o.code), id2 = bytesToHex6(randomBytes4(8)), clock = o.clock ?? (() => typeof performance !== "undefined" ? performance.timeOrigin + performance.now() : Date.now());
  let pc, dc, done = false, timer2;
  const end = (why) => {
    if (done) return;
    done = true;
    clearTimeout(timer2);
    try {
      pc?.close();
    } catch {
    }
    o.on({ e: "end", why });
  };
  await o.mail.post("h", id2, seal(key, { k: "hello", name: cleanName(o.name) }));
  o.on({ e: "wait" });
  const answer = async (sdp) => {
    o.on({ e: "connecting" });
    pc = new o.rtc({ iceServers: o.ice ?? [] });
    timer2 = setTimeout(() => !dc && end(NO_ROUTE), CONNECT_MS);
    pc.ondatachannel = (ev) => {
      dc = ev.channel;
      dc.onopen = () => {
        clearTimeout(timer2);
        o.on({ e: "open", id: id2 });
      };
      dc.onclose = () => end("Disconnected");
      dc.onmessage = (m) => {
        let raw;
        try {
          raw = typeof m.data === "string" && m.data.length <= MSG_MAX ? JSON.parse(m.data) : null;
        } catch {
          return;
        }
        const r = toPlayer.safeParse(raw);
        if (!r.success) return;
        const v = r.data;
        if (v.k === "layout") o.on({ e: "layout", layout: v.layout });
        else if (v.k === "players") o.on({ e: "players", you: v.you, list: v.list });
        else if (v.k === "tell") o.on({ e: "tell", d: v.d });
        else if (v.k === "pong") o.on({ e: "rtt", ms: Math.max(0, clock() - v.ms) });
        else end(v.why);
      };
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") end(dc ? "Disconnected" : NO_ROUTE);
    };
    await pc.setRemoteDescription({ type: "offer", sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    await o.mail.post("h", id2, seal(key, { k: "answer", sdp: pc.localDescription.sdp }));
  };
  void pump(o.mail, id2, (l) => {
    const m = sealed2(key, l.blob);
    if (l.from !== "h" || !m) return;
    if (m.k === "offer" && typeof m.sdp === "string" && !pc) void answer(m.sdp).catch(() => end(NO_ROUTE));
    else if (m.k === "no") end(String(m.why ?? "The host said no.").slice(0, 120));
  }, () => !done, (e) => end(e.message));
  return {
    id: id2,
    /** Sends an input, stamped with this device's clock; false when it isn't open or isn't valid. */
    send(m) {
      if (dc?.readyState !== "open") return false;
      const v = toHost.safeParse({ v: 1, ms: clock(), ...m });
      if (!v.success) return false;
      dc.send(text2(v.data));
      return true;
    },
    close: () => end("You left")
  };
}

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/sync/shortcode.ts
var BOX = "h";
var utf82 = (s) => new TextEncoder().encode(s);
var CODE_TTL = 2 * 36e5;
var CODE_MAX = 6e3;
var shortMail = (relay) => (code) => httpMail(relay, `short/${code}`, void 0, 0);
var keyFor = (code) => sha2566(utf82(`utopia-short/key/${code}`));
async function putShort(mailFor, invites, now = Date.now()) {
  if (invites.join("").length > CODE_MAX) throw new UserError("That is too much to carry in one code: share fewer apps at once, or send each app's link");
  const code = newShortCode(), mail = mailFor(code);
  try {
    await mail.make();
    await mail.post(BOX, BOX, seal(keyFor(code), { v: 1, invites, exp: now + CODE_TTL }));
  } catch (e) {
    throw down(e);
  }
  return code;
}
var down = (e) => new UserError(e instanceof MailError && !e.gone ? "{why}. Check the connection and try again" : "Couldn't reach the relay. Check the connection and try again", { why: e.message });
async function takeShort(mailFor, text3, now = Date.now()) {
  const code = shortOf(text3);
  if (!code) throw new UserError("That isn't a share code: it is 8 letters and numbers, like ABCD-EFGH");
  const mail = mailFor(code);
  let got;
  try {
    got = await mail.poll(BOX, 0);
  } catch (e) {
    throw e instanceof MailError && e.gone ? gone2() : down(e);
  }
  if (!got.length) throw gone2();
  await mail.poll(BOX, got[got.length - 1].n).catch(() => []);
  const v = (() => {
    try {
      return open2(keyFor(code), got[0].blob);
    } catch {
      return null;
    }
  })();
  if (!v || !Array.isArray(v.invites) || typeof v.exp !== "number") throw gone2();
  if (v.exp < now) throw new UserError("That code has expired. Ask for a new one");
  return v.invites.map(String);
}
var gone2 = () => new UserError("No share is waiting under that code. Check it, or ask for a new one: a code works once and for two hours");

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/sync/devicekeys.ts
var devicekeys_exports = {};
__export(devicekeys_exports, {
  addRecovery: () => addRecovery,
  approve: () => approve,
  check: () => check,
  codeBits: () => codeBits,
  codeLevel: () => codeLevel,
  contentKeys: () => contentKeys,
  descriptors: () => descriptors,
  devices: () => devices,
  enable: () => enable,
  hasRecovery: () => hasRecovery,
  inRing: () => inRing,
  newKey: () => newKey,
  openOwn: () => openOwn,
  openWithKey: () => openWithKey,
  ownCheck: () => ownCheck,
  publish: () => publish,
  recover: () => recover,
  requests: () => requests,
  retire: () => retire,
  revoke: () => revoke,
  ringMac: () => ringMac,
  roots: () => roots2,
  round: () => round,
  sealFor: () => sealFor,
  sealToKey: () => sealToKey,
  signer: () => signer,
  status: () => status
});
import { gcm as gcm3 } from "@noble/ciphers/aes.js";
import { bytesToHex as bytesToHex7, hexToBytes as hexToBytes3, randomBytes as randomBytes5 } from "@noble/curves/utils.js";
import { ed25519 as ed255193, x25519 } from "@noble/curves/ed25519.js";
import { hkdf as hkdf2 } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 as sha2567 } from "@noble/hashes/sha2.js";
var enc3 = new TextEncoder();
var dec3 = new TextDecoder();
var cat = (...a) => Uint8Array.from(a.flatMap((x) => [...x]));
var hex2 = bytesToHex7;
var unhex3 = hexToBytes3;
var SEEN = 6 * 36e5;
var ASK = 7 * 864e5;
var idOf = (pub) => shaHex(unhex3(pub), 16);
var check = (pub) => {
  const n = new DataView(sha2567(unhex3(pub)).buffer).getUint32(0) % 1e6;
  return `${String(n).padStart(6, "0").replace(/(...)(...)/, "$1-$2")}`;
};
var room = (code, label) => ({ id: hex2(hkdf2(sha2567, codeMaster(code), void 0, enc3.encode(`utopia/devices/v1/${label}/id`), 16)), key: hkdf2(sha2567, codeMaster(code), void 0, enc3.encode(`utopia/devices/v1/${label}/key`), 32) });
var recSpace = (pub) => ({ id: shaHex(enc3.encode(`utopia/devices/v1/recovery${pub}`), 32), key: sha2567(unhex3(pub)) });
function wrap(pub, data, ctx) {
  const esk = randomBytes5(32), epk = x25519.getPublicKey(esk), nonce2 = randomBytes5(12);
  const k = hkdf2(sha2567, x25519.getSharedSecret(esk, unhex3(pub)), cat(epk, unhex3(pub)), enc3.encode("utopia/devices/v1/wrap"), 32);
  return hex2(epk) + hex2(nonce2) + hex2(gcm3(k, nonce2, enc3.encode(ctx)).encrypt(data));
}
function unwrap(secret, w2, ctx) {
  const b = unhex3(w2), epk = b.slice(0, 32), k = hkdf2(sha2567, x25519.getSharedSecret(unhex3(secret), epk), cat(epk, x25519.getPublicKey(unhex3(secret))), enc3.encode("utopia/devices/v1/wrap"), 32);
  return gcm3(k, b.slice(32, 44), enc3.encode(ctx)).decrypt(b.slice(44));
}
var macOf = (key, v) => hex2(hmac(sha2567, hkdf2(sha2567, key, void 0, enc3.encode("utopia/devices/v1/ring-mac"), 32), enc3.encode(canon(v))));
var body = (r) => ({ epoch: r.epoch, devices: r.devices, trail: r.trail, hist: r.hist });
function build(key, epoch, devices2, prev, gone3, before = []) {
  const nonce2 = randomBytes5(12), r = { epoch, devices: devices2, mac: "", ...prev?.length && { trail: [{ epoch, gone: gone3, from: prev.map((k) => macOf(k, { epoch, gone: gone3 })) }, ...before].slice(0, 8), hist: hex2(nonce2) + hex2(gcm3(key, nonce2).encrypt(enc3.encode(JSON.stringify(prev.slice(0, 8).map(hex2))))) } };
  return { ...r, mac: macOf(key, body(r)) };
}
var remac = (key, r, devices2) => {
  const n = { ...r, devices: devices2 };
  return { ...n, mac: macOf(key, body(n)) };
};
var genuine = (key, r) => {
  try {
    return r.mac === macOf(key, body(r));
  } catch {
    return false;
  }
};
var grew = (K2, r, mine) => {
  try {
    const b = unhex3(r.hist);
    return JSON.parse(dec3.decode(gcm3(K2, b.slice(0, 12)).decrypt(b.slice(12)))).includes(mine);
  } catch {
    return false;
  }
};
var shaped = (r) => !!r && typeof r === "object" && typeof r.epoch === "number" && typeof r.devices === "object" && !!r.devices;
var entry = (pub, name, key, epoch, now, rec) => ({ name, pub, wrap: wrap(pub, key, `${epoch}:${idOf(pub)}`), added: now, seen: rec ? 0 : now, ...rec && { rec } });
var keyOf3 = (st) => unhex3(st.key);
async function read3(io, s) {
  const g = await io.get();
  try {
    return { rev: g.rev, v: g.blob ? open2(s.key, g.blob, s.id, g.rev) : void 0 };
  } catch {
    return { rev: g.rev };
  }
}
async function edit2(io, s, f) {
  for (let i = 0; i < 5; i++) {
    const { rev, v } = await read3(io, s), next = f(v);
    if (next === void 0 || await io.put(rev, seal(s.key, next, s.id, rev + 1))) return next;
  }
  throw new Error("The device list kept changing: try again");
}
async function editRing(st, io, f) {
  const s = room(st.code, "ring"), K2 = keyOf3(st);
  const ring = await edit2(io(s), s, (cur) => {
    if (shaped(cur) && cur.epoch > st.epoch) throw new Error("The device list moved on: try again");
    return f(shaped(cur) && cur.epoch === st.epoch && genuine(K2, cur) ? cur : st.ring);
  });
  return { ...st, ring };
}
var fresh = (code, name) => {
  const secret = randomBytes5(32);
  return { code, id: idOf(hex2(x25519.getPublicKey(secret))), secret: hex2(secret), name };
};
var pubOf = (st) => hex2(x25519.getPublicKey(unhex3(st.secret)));
var ownCheck = (st) => check(pubOf(st));
var status = (st) => !st ? "off" : st.revoked ? "revoked" : st.key ? "on" : "waiting";
var apply = (st) => (setRoot(st.code, st.key && !st.revoked ? keyOf3(st) : void 0), st);
async function enable(keep2, code, io, name, now = Date.now()) {
  const s = room(code, "ring"), cur = await read3(io(s), s);
  if (shaped(cur.v)) throw new Error("Device keys are already on for this code: approve this device from one that has them");
  const st = fresh(code, name), K2 = randomBytes5(32), me2 = entry(pubOf(st), name, K2, 1, now), ring = build(K2, 1, { [st.id]: me2 });
  if (!await io(s).put(cur.rev, seal(s.key, ring, s.id, cur.rev + 1))) throw new Error("Another device changed the device list: try again");
  keep2.set(apply({ ...st, key: hex2(K2), epoch: 1, ring }));
  return keep2.get();
}
async function round(keep2, code, io, name, now = Date.now()) {
  let st = keep2.get();
  if (st && st.code !== code) {
    apply({ ...st, key: void 0 });
    keep2.set(st = null);
  }
  const s = room(code, "ring"), cur = await read3(io(s), s), ring = shaped(cur.v) ? cur.v : void 0;
  if (!st) {
    if (!ring) return "off";
    keep2.set(st = fresh(code, name));
  }
  if (st.revoked) return "revoked";
  const mine = ring?.devices[st.id];
  if (!st.key) {
    try {
      if (ring && mine) {
        const K3 = unwrap(st.secret, mine.wrap, `${ring.epoch}:${st.id}`);
        if (genuine(K3, ring)) {
          keep2.set(apply({ ...st, key: hex2(K3), epoch: ring.epoch, ring }));
          return "on";
        }
      }
    } catch {
    }
    const inbox2 = room(code, "inbox");
    await edit2(io(inbox2), inbox2, (all) => {
      const live = Object.fromEntries(Object.entries(all ?? {}).filter(([, r]) => now - r.at < ASK));
      return live[st.id] ? Object.keys(live).length === Object.keys(all ?? {}).length ? void 0 : live : { ...live, [st.id]: { name: st.name, pub: pubOf(st), at: now } };
    });
    return "waiting";
  }
  let K2 = keyOf3(st);
  const { id: id2, epoch } = st;
  if (ring && ring.epoch > st.epoch) {
    try {
      if (!mine) {
        if (ring.trail?.some((t) => t.epoch > epoch && t.gone.includes(id2) && t.from.includes(macOf(K2, { epoch: t.epoch, gone: t.gone })))) return keep2.set(apply({ ...st, key: void 0, revoked: true })), "revoked";
      } else {
        const K22 = unwrap(st.secret, mine.wrap, `${ring.epoch}:${st.id}`);
        if (genuine(K22, ring) && grew(K22, ring, st.key)) {
          keep2.set(apply(st = { ...st, key: hex2(K22), epoch: ring.epoch, ring, old: [st.key, ...st.old ?? []].slice(0, 8) }));
          K2 = K22;
        }
      }
    } catch {
    }
  } else if (ring && ring.epoch === st.epoch && genuine(K2, ring)) st = { ...st, ring };
  else if (!ring || ring.epoch <= st.epoch) st = await editRing(st, io, (r) => r);
  if ((!ring || ring.epoch <= st.epoch) && st.ring.devices[st.id] && now - st.ring.devices[st.id].seen > SEEN) st = await editRing(st, io, (r) => remac(K2, r, { ...r.devices, [st.id]: { ...r.devices[st.id] ?? st.ring.devices[st.id], seen: now } }));
  keep2.set(apply(st));
  return "on";
}
async function requests(st, io, now = Date.now()) {
  const s = room(st.code, "inbox"), all = (await read3(io(s), s)).v ?? {};
  return Object.entries(all).filter(([id2, r]) => now - r.at < ASK && !st.ring?.devices[id2]).map(([id2, r]) => ({ id: id2, name: String(r.name).slice(0, 40), check: check(r.pub), pub: r.pub }));
}
async function approve(keep2, io, id2, now = Date.now()) {
  const st = keep2.get(), K2 = keyOf3(st), s = room(st.code, "inbox"), r = (await read3(io(s), s)).v?.[id2];
  if (!r || idOf(r.pub) !== id2) throw new Error("That device is no longer asking");
  const next = await editRing(st, io, (ring) => remac(K2, ring, { ...ring.devices, [id2]: entry(r.pub, String(r.name).slice(0, 40), K2, ring.epoch, now) }));
  await edit2(io(s), s, (all) => all?.[id2] ? Object.fromEntries(Object.entries(all).filter(([k]) => k !== id2)) : void 0);
  keep2.set(next);
  return next;
}
function contentKeys(st, code) {
  if (!st || st.code !== code || !st.key) return [];
  let hist = [];
  try {
    const b = unhex3(st.ring.hist);
    hist = parseJson(dec3.decode(gcm3(keyOf3(st), b.slice(0, 12)).decrypt(b.slice(12))));
  } catch {
  }
  return [.../* @__PURE__ */ new Set([st.key, ...st.old ?? [], ...hist])].map(unhex3);
}
async function revoke(keep2, io, id2, now = Date.now()) {
  const st = keep2.get();
  if (id2 === st.id) throw new Error("This device can't remove itself: remove it from another one");
  const K2 = randomBytes5(32), epoch = st.epoch + 1;
  const K3 = keyOf3(st), next = await editRing(st, io, (ring) => {
    const rest = Object.fromEntries(Object.entries(ring.devices).filter(([k]) => k !== id2).map(([k, d]) => [k, { ...d, wrap: wrap(d.pub, K2, `${epoch}:${k}`) }]));
    return build(K2, epoch, rest, [K3, ...(st.old ?? []).map(unhex3)], [id2], ring.trail);
  });
  const out = { ...next, key: hex2(K2), epoch, old: [st.key, ...st.old ?? []].slice(0, 8) };
  keep2.set(apply(out));
  await note(out, io, now);
  return out;
}
async function note(st, io, _now = Date.now()) {
  const rec = st.ring && Object.values(st.ring.devices).find((d) => d.rec);
  if (!rec) return;
  const s = recSpace(rec.pub), blob = wrap(rec.pub, enc3.encode(JSON.stringify({ code: st.code, key: st.key, epoch: st.epoch })), "recovery");
  for (let i = 0; i < 5; i++) if (await io(s).put((await io(s).get()).rev, blob)) return;
  throw new Error("Couldn't save the recovery note: try again");
}
var groups = (h) => h.match(/.{4}/g).join("-");
async function addRecovery(keep2, io, now = Date.now()) {
  const st = keep2.get(), K2 = keyOf3(st), seed2 = randomBytes5(16), pub = hex2(x25519.getPublicKey(recSecret(seed2)));
  const next = await editRing(st, io, (ring) => remac(K2, ring, { ...Object.fromEntries(Object.entries(ring.devices).filter(([, d]) => !d.rec)), rec: entry(pub, "Recovery key", K2, ring.epoch, now, true) }));
  keep2.set(next);
  await note(next, io, now);
  return groups(hex2(seed2));
}
var recSecret = (seed2) => hkdf2(sha2567, seed2, void 0, enc3.encode("utopia/devices/v1/recovery-key"), 32);
var recoveryKeyOk = (text3) => /^[0-9a-f]{32}$/.test(text3.toLowerCase().replace(/[\s-]/g, ""));
async function recover(keep2, text3, io, name, now = Date.now()) {
  if (!recoveryKeyOk(text3)) throw new Error("That isn't a recovery key: 32 letters and digits (a\u2013f, 0\u20139) in groups of four");
  const secret = recSecret(unhex3(text3.toLowerCase().replace(/[\s-]/g, ""))), pub = hex2(x25519.getPublicKey(secret)), s = recSpace(pub), got = await io(s).get();
  if (!got.blob) throw new Error("No recovery data found on this relay for that key");
  let n;
  try {
    n = JSON.parse(dec3.decode(unwrap(hex2(secret), got.blob, "recovery")));
  } catch {
    throw new Error("That recovery key doesn't open what's on this relay");
  }
  const me2 = { ...fresh(n.code, name), key: n.key, epoch: n.epoch }, K2 = unhex3(n.key), mine = pubOf(me2), rs = room(n.code, "ring");
  const cur = (await read3(io(rs), rs)).v, base = shaped(cur) && cur.epoch === n.epoch && genuine(K2, cur) ? cur : void 0;
  if (shaped(cur) && cur.epoch > n.epoch) throw new Error("The recovery note is out of date: ask a device that still works to remove the lost ones and make a new recovery key");
  const start = { ...me2, ring: base ?? build(K2, n.epoch, { rec: entry(pub, "Recovery key", K2, n.epoch, now, true) }) };
  const st = await editRing(start, io, (ring) => remac(K2, ring, { ...ring.devices, [me2.id]: entry(mine, name, K2, ring.epoch, now) }));
  keep2.set(apply(st));
  return n.code;
}
var devices = (st) => Object.entries(st?.ring?.devices ?? {}).filter(([, d]) => !d.rec).sort(([a, x], [b, y]) => a === st.id ? -1 : b === st.id ? 1 : x.added - y.added).map(([id2, d]) => ({ id: id2, name: d.name, seen: d.seen, me: id2 === st.id }));
var facts = (d) => canon({ ...d, at: void 0 });
var descriptors = (st) => st?.ring && st.key && genuine(keyOf3(st), st.ring) ? Object.fromEntries(Object.entries(st.ring.devices).flatMap(([id2, e]) => !e.rec && e.desc ? [[id2, e.desc]] : [])) : {};
async function publish(keep2, io, d, now = Date.now()) {
  const st = keep2.get();
  if (!st?.key || st.revoked || !st.ring) return false;
  const desc = { ...d, id: pubOf(st), at: now }, mine = st.ring.devices[st.id]?.desc, K2 = keyOf3(st);
  if (mine && facts(mine) === facts(desc) && st.ring.devices[st.id]?.tok === tokPub(st)) return false;
  keep2.set(await editRing(st, io, (ring) => remac(K2, ring, { ...ring.devices, [st.id]: { ...ring.devices[st.id], desc, tok: tokPub(st) } })));
  return true;
}
var tokSecret = (st) => shaHex(cat(enc3.encode("utopia/token/v1"), unhex3(st.secret)));
var tokPub = (st) => hex2(ed255193.getPublicKey(unhex3(tokSecret(st))));
var signer = (st) => st?.key && !st.revoked ? tokSecret(st) : null;
var roots2 = (st) => st?.ring && st.key && !st.revoked && genuine(keyOf3(st), st.ring) ? Object.values(st.ring.devices).flatMap((d) => !d.rec && d.tok ? [d.tok] : []) : [];
var hasRecovery = (st) => !!st?.ring && Object.values(st.ring.devices).some((d) => d.rec);
async function retire(old, from2, now, to) {
  try {
    const [theirs, mine] = [await content(old, from2), await content(now, to)];
    if (!theirs) return true;
    if (!mine) return false;
    const alone = load(), both2 = load();
    const [w2, v] = [wire(mine), wire(theirs)];
    take(alone, w2);
    take(both2, w2);
    take(both2, v);
    if (!equal(alone, both2)) return false;
    const g = await old.get();
    return old.put(g.rev, "75743400" + hex2(randomBytes5(16)));
  } catch {
    return false;
  }
}
async function content(io, s) {
  const st = load();
  if (io.pull) {
    const got = await io.pull(0);
    if (!got.rev) return null;
    if (got.snap) take(st, openFor(s, got.snap.blob, got.snap.rev));
    for (const d of got.deltas ?? []) take(st, { crdt: openDelta(s.key, d.blob, s.id, d.rev) });
    return st;
  }
  const g = await io.get();
  if (!g.blob) return null;
  take(st, openFor(s, g.blob, g.rev));
  return st;
}
var COMMON = /password|letmein|qwerty|utopia|sync|12345|abcde|iloveyou|welcome|admin|test|0000|1111/i;
function codeBits(code) {
  const c = code.trim();
  if (/^[0-9a-f]{4}(-[0-9a-f]{4}){5,}$/i.test(c)) return 4 * c.replace(/-/g, "").length;
  const plain = /^[a-z\s-]+$/i.test(c), digits = /^[\d\s-]+$/.test(c);
  const pool = (/[a-z]/.test(c) ? 26 : 0) + (/[A-Z]/.test(c) ? 26 : 0) + (/\d/.test(c) ? 10 : 0) + (/[^A-Za-z0-9]/.test(c) ? 33 : 0), per = plain ? 2.2 : digits ? 3.3 : Math.min(Math.log2(Math.max(pool, 2)), 5), seen2 = /* @__PURE__ */ new Set();
  let bits = 0;
  [...c].forEach((ch, i, a) => {
    const run = i > 1 && Math.abs(ch.codePointAt(0) - a[i - 1].codePointAt(0)) === 1 && Math.abs(a[i - 1].codePointAt(0) - a[i - 2].codePointAt(0)) === 1;
    bits += seen2.has(ch.toLowerCase()) || run ? 0.5 : per;
    seen2.add(ch.toLowerCase());
  });
  return Math.round(COMMON.test(c) ? Math.min(bits, 24) : bits);
}
var codeLevel = (code) => {
  const b = codeBits(code);
  return b < 50 ? "weak" : b < 70 ? "fair" : "strong";
};
var inRing = (st, id2) => !!st.ring?.devices[id2] && !st.ring.devices[id2].rec;
var sealFor = (st, to, v) => {
  if (!inRing(st, to)) throw new Error("That isn't one of your devices");
  return wrap(st.ring.devices[to].pub, enc3.encode(JSON.stringify(v)), `job:${to}`);
};
var openOwn = (st, sealed3) => JSON.parse(dec3.decode(unwrap(st.secret, sealed3, `job:${st.id}`)));
var ringMac = (st, v) => macOf(keyOf3(st), v);
var newKey = () => {
  const secret = hex2(randomBytes5(32));
  return { secret, pub: hex2(x25519.getPublicKey(unhex3(secret))) };
};
var sealToKey = (pub, v, ctx) => wrap(pub, enc3.encode(JSON.stringify(v)), ctx);
var openWithKey = (secret, sealed3, ctx) => JSON.parse(dec3.decode(unwrap(secret, sealed3, ctx)));

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/sync/blobs.ts
var blobs_exports = {};
__export(blobs_exports, {
  BLOB: () => BLOB,
  BLOB_MAX: () => BLOB_MAX,
  NO_HOME: () => NO_HOME,
  blobKey: () => blobKey,
  blobName: () => blobName,
  fetchBlob: () => fetchBlob,
  openBytes: () => openBytes,
  putBlobs: () => putBlobs,
  sealBytes: () => sealBytes
});
import { gcm as gcm5 } from "@noble/ciphers/aes.js";
import { randomBytes as randomBytes7 } from "@noble/ciphers/utils.js";
import { hmac as hmac3 } from "@noble/hashes/hmac.js";
import { sha256 as sha2569 } from "@noble/hashes/sha2.js";
import { bytesToHex as bytesToHex9, utf8ToBytes as utf8ToBytes6 } from "@noble/hashes/utils.js";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/sync/folder.ts
var folder_exports = {};
__export(folder_exports, {
  connectorStore: () => connectorStore,
  davStore: () => davStore,
  fileName: () => fileName,
  fileOf: () => fileOf,
  filesIn: () => filesIn,
  folderFiles: () => folderFiles,
  homeFolders: () => homeFolders,
  openDav: () => openDav,
  putFiles: () => putFiles,
  readFile: () => readFile,
  sum: () => sum,
  syncFolder: () => syncFolder
});
import { utf8ToBytes as utf8ToBytes4 } from "@noble/hashes/utils.js";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/util/url.ts
var trimSlash = (s) => s.replace(/\/+$/, "");

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/connector.ts
import ipaddr from "ipaddr.js";
import { hmac as hmac2 } from "@noble/hashes/hmac.js";
import { sha1 } from "@noble/hashes/legacy.js";
import { sha256 as sha2568, sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex as bytesToHex8, utf8ToBytes as utf8ToBytes3 } from "@noble/hashes/utils.js";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/a2ui/pointer.ts
var MAX_POINTER_LENGTH = 512;
var MAX_SEGMENTS = 32;
var FORBIDDEN = /* @__PURE__ */ new Set(["__proto__", "prototype", "constructor"]);
var isUnsafeKey = (key) => FORBIDDEN.has(key);
function parsePointer(pointer) {
  if (typeof pointer !== "string" || pointer.length > MAX_POINTER_LENGTH) return null;
  if (pointer === "" || pointer === "/") return [];
  if (!pointer.startsWith("/")) return null;
  const segments = pointer.slice(1).split("/").map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (segments.length > MAX_SEGMENTS || segments.some(isUnsafeKey)) return null;
  return segments;
}
function resolvePath(path, base = []) {
  if (typeof path !== "string") return null;
  if (path.startsWith("/") || path === "") return parsePointer(path);
  const rel = parsePointer(`/${path}`);
  if (!rel) return null;
  const out = [...base, ...rel];
  return out.length > MAX_SEGMENTS ? null : out;
}
var isIndex = (s) => /^(0|[1-9]\d*)$/.test(s);
function getAt(data, segments) {
  let current = data;
  for (const segment of segments) {
    if (current === null || typeof current !== "object") return void 0;
    if (Array.isArray(current)) {
      if (!isIndex(segment)) return void 0;
      current = current[Number(segment)];
    } else {
      if (!Object.prototype.hasOwnProperty.call(current, segment)) return void 0;
      current = current[segment];
    }
  }
  return current;
}

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/a2ui/expressions.ts
var ROOT_SCOPE = { base: [] };
var ExpressionError = class extends Error {
  code = "EXPRESSION_ERROR";
};
var MAX_DEPTH = 24;
var MAX_CALLS = 256;
var isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function evaluate(value, ctx) {
  return evalNode(value, ctx, 0, { calls: 0 });
}
function readPath(path, ctx) {
  const segments = resolvePath(path, ctx.scope.base);
  if (!segments) throw new ExpressionError(`Invalid path "${path}"`);
  return getAt(ctx.data, segments);
}
function evalNode(value, ctx, depth, budget) {
  if (depth > MAX_DEPTH) throw new ExpressionError("Expression too deep");
  if (Array.isArray(value)) return value.map((v) => evalNode(v, ctx, depth + 1, budget));
  if (!isPlainObject(value)) return value;
  if ("@path" in value) {
    if (typeof value["@path"] !== "string") throw new ExpressionError("@path must be a string");
    return readPath(value["@path"], ctx);
  }
  if ("@call" in value) {
    const name = value["@call"];
    if (typeof name !== "string") throw new ExpressionError("@call must be a string");
    const rawArgs = isPlainObject(value.args) ? value.args : {};
    const args = {};
    for (const [k, v] of Object.entries(rawArgs)) args[k] = evalNode(v, ctx, depth + 1, budget);
    return callFunction(name, args, ctx, budget);
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k.startsWith("@@") ? k.slice(1) : k] = evalNode(v, ctx, depth + 1, budget);
  return out;
}
function callFunction(name, args, ctx, budget = { calls: 0 }) {
  if (++budget.calls > MAX_CALLS) throw new ExpressionError("Function call budget exceeded");
  if (name === "@index") return currentIndex(ctx.scope) + (typeof args.offset === "number" ? args.offset : 0);
  const fn = Object.prototype.hasOwnProperty.call(ctx.functions, name) ? ctx.functions[name] : void 0;
  if (!fn) throw new ExpressionError(`Unknown function ${name}`);
  if (fn.requiresUserActivation && !ctx.userActivation) throw new ExpressionError(`${name} requires user activation`);
  return fn.run(args, ctx);
}
function currentIndex(scope) {
  for (let s = scope; s; s = s.parent) if (typeof s.index === "number") return s.index;
  throw new ExpressionError("@index used outside a list template");
}
function toBoolean(value) {
  if (typeof value === "boolean") return value;
  if (isPlainObject(value) && typeof value.valid === "boolean") return value.valid;
  if (typeof value === "string") return value.toLowerCase() === "true";
  if (typeof value === "number") return value !== 0;
  return false;
}
function toDisplayString(value) {
  if (value === null || value === void 0) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}
function formatString(template, ctx) {
  if (template.length > 8192) throw new ExpressionError("formatString template too long");
  let out = "";
  let i = 0;
  const budget = { calls: 0 };
  while (i < template.length) {
    if (template.startsWith("\\${", i)) {
      out += "${";
      i += 3;
    } else if (template.startsWith("${", i)) {
      const end = matchBrace(template, i + 2);
      out += toDisplayString(evalExpr(parseExpr(template.slice(i + 2, end).trim()), ctx, budget));
      i = end + 1;
    } else out += template[i++];
  }
  return out;
}
function matchBrace(s, start) {
  let depth = 0;
  let quote = null;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"') quote = c;
    else if (c === "{") depth++;
    else if (c === "}") {
      if (depth === 0) return i;
      depth--;
    }
  }
  throw new ExpressionError("Unterminated ${ in formatString");
}
function parseExpr(text3) {
  const call = /^(@?[\p{L}_][\p{L}\p{N}_]*)\s*\(([\s\S]*)\)$/u.exec(text3);
  if (!call) return { kind: "path", path: text3 };
  const args = {};
  for (const part of splitArgs(call[2])) {
    const m = /^([\p{L}_][\p{L}\p{N}_]*)\s*:\s*([\s\S]+)$/u.exec(part);
    if (!m) throw new ExpressionError(`Invalid argument "${part}"`);
    args[m[1]] = parseArgValue(m[2].trim());
  }
  return { kind: "call", name: call[1], args };
}
function parseArgValue(raw) {
  if (raw.startsWith("${") && raw.endsWith("}")) return parseExpr(raw.slice(2, -1).trim());
  if (/^'.*'$|^".*"$/s.test(raw)) return raw.slice(1, -1).replace(/\\(.)/g, "$1");
  if (raw === "true" || raw === "false") return raw === "true";
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  throw new ExpressionError(`Invalid argument value "${raw}"`);
}
function splitArgs(s) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"') quote = c;
    else if (c === "{" || c === "(") depth++;
    else if (c === "}" || c === ")") depth--;
    else if (c === "," && depth === 0) {
      parts.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  const last = s.slice(start).trim();
  if (last) parts.push(last);
  return parts;
}
function evalExpr(expr, ctx, budget) {
  if (typeof expr !== "object") return expr;
  if (expr.kind === "path") return readPath(expr.path, ctx);
  const args = {};
  for (const [k, v] of Object.entries(expr.args)) args[k] = evalExpr(v, ctx, budget);
  return callFunction(expr.name, args, ctx, budget);
}

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/a2ui/functions.ts
import { format } from "date-fns/format";
import { ar } from "date-fns/locale/ar";
import { de } from "date-fns/locale/de";
import { es } from "date-fns/locale/es";
import { fr } from "date-fns/locale/fr";
import { hi } from "date-fns/locale/hi";
import { id } from "date-fns/locale/id";
import { kn } from "date-fns/locale/kn";
import { ja } from "date-fns/locale/ja";
import { ptBR } from "date-fns/locale/pt-BR";
import { ru } from "date-fns/locale/ru";
import { ta } from "date-fns/locale/ta";
import { te as te2 } from "date-fns/locale/te";
import { zhCN } from "date-fns/locale/zh-CN";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/a2ui/pluralrules.ts
import "@formatjs/intl-pluralrules/polyfill.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import "@formatjs/intl-pluralrules/locale-data/ar.js";
import "@formatjs/intl-pluralrules/locale-data/de.js";
import "@formatjs/intl-pluralrules/locale-data/es.js";
import "@formatjs/intl-pluralrules/locale-data/fr.js";
import "@formatjs/intl-pluralrules/locale-data/hi.js";
import "@formatjs/intl-pluralrules/locale-data/id.js";
import "@formatjs/intl-pluralrules/locale-data/ja.js";
import "@formatjs/intl-pluralrules/locale-data/pt.js";
import "@formatjs/intl-pluralrules/locale-data/ru.js";
import "@formatjs/intl-pluralrules/locale-data/zh.js";
import "@formatjs/intl-pluralrules/locale-data/kn.js";
import "@formatjs/intl-pluralrules/locale-data/mr.js";
import "@formatjs/intl-pluralrules/locale-data/ta.js";
import "@formatjs/intl-pluralrules/locale-data/te.js";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/a2ui/currency-regions.json
var currency_regions_default = {
  _note: 'currency: "auto" in formatCurrency: a region\'s own currency (the euro countries are in `euro`); any other region gets USD. Add a country here, not in code.',
  region: { US: "USD", GB: "GBP", IN: "INR", CA: "CAD", AU: "AUD", NZ: "NZD", JP: "JPY", CN: "CNY", KR: "KRW", BR: "BRL", MX: "MXN", CH: "CHF", SE: "SEK", NO: "NOK", DK: "DKK", PL: "PLN", ZA: "ZAR", SG: "SGD", HK: "HKD", AE: "AED", TR: "TRY", RU: "RUB", ID: "IDR", TH: "THB", PH: "PHP", NG: "NGN", EG: "EGP", PK: "PKR", BD: "BDT", SA: "SAR", IL: "ILS" },
  euro: ["DE", "FR", "ES", "IT", "NL", "BE", "AT", "PT", "IE", "FI", "GR", "SK", "SI", "LV", "LT", "EE", "LU", "MT", "CY", "HR"]
};

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/a2ui/functions.ts
var pluralCategory = (n, locale) => new Intl.PluralRules(locale).select(n);
var ok = { valid: true };
var fail = (code, message) => ({ valid: false, code, message });
var num2 = (v) => typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
var str = (v) => v === null || v === void 0 ? "" : String(v);
function checkRegexSafety(pattern) {
  if ([...pattern].length > 256) throw new ExpressionError("regex pattern longer than 256 code points");
  if (/\\[1-9]|\\k<|\(\?<[=!]|\(\?<[A-Za-z]|\\[pP]\{|\\c[A-Za-z]|\(\?[a-z]/.test(pattern))
    throw new ExpressionError("regex uses syntax outside the A2UI dialect");
  if (/\([^()]*[*+}][^()]*\)\s*([*+]|\{\d+,\d*\})/.test(pattern)) throw new ExpressionError("regex has nested unbounded quantifiers");
}
var names = (tag, kind) => (n, o) => new Intl.DateTimeFormat(tag, { [kind]: { wide: "long", narrow: "narrow" }[o?.width ?? ""] ?? "short" }).format(new Date(2e3, kind === "month" ? n : 0, kind === "month" ? 1 : 2 + n));
var mr = { ...hi, localize: { ...hi.localize, month: names("mr", "month"), day: names("mr", "weekday") } };
var DATE_LOCALES = { ar, de, es, fr, hi, id, ja, kn, mr, pt: ptBR, ru, ta, te: te2, zh: zhCN };
var ZERO = { deva: 2406, telu: 3174, knda: 3302, tamldec: 3046 };
var native = (s, locale) => {
  const zero = ZERO[/-nu-(\w+)/.exec(locale ?? "")?.[1] ?? ""];
  return zero ? s.replace(/\d/g, (d) => String.fromCodePoint(zero + Number(d))) : s;
};
var inCalendar = (pattern, date, locale) => {
  const part = (type, opt) => new Intl.DateTimeFormat(locale, { ...opt, ...type === "year" ? { era: void 0 } : {} }).formatToParts(date).find((p) => p.type === type)?.value ?? "";
  const style = { y: { year: "numeric" }, yy: { year: "2-digit" }, M: { month: "numeric" }, MM: { month: "2-digit" }, MMM: { month: "short" }, MMMM: { month: "long" }, MMMMM: { month: "narrow" }, d: { day: "numeric" }, dd: { day: "2-digit" } };
  return pattern.replace(/'[^']*'|y+|M+|d+/g, (t) => {
    if (t[0] === "'") return t;
    const o = style[t[0] === "y" && t.length > 2 ? "y" : t];
    return o ? `'${part(t[0] === "y" ? "year" : t[0] === "M" ? "month" : "day", o).replace(/'/g, "''")}'` : t;
  });
};
function formatDate(value, pattern, locale) {
  if (value == null || value === "") return "";
  const date = new Date(typeof value === "number" ? value : /^\d{4}-\d{2}-\d{2}$/.test(str(value)) ? `${str(value)}T00:00` : str(value));
  try {
    const cal = /-ca-(?!gregory)/.test(locale ?? "");
    return native(format(date, cal ? inCalendar(pattern, date, locale) : pattern, { locale: DATE_LOCALES[locale?.split("-")[0] ?? ""] }), locale);
  } catch (e) {
    throw new ExpressionError(`formatDate: ${e.message}`);
  }
}
var currencyOf = (locale) => {
  let region = "";
  try {
    region = new Intl.Locale(locale ?? "").maximize().region ?? "";
  } catch {
  }
  return currency_regions_default.euro.includes(region) ? "EUR" : currency_regions_default.region[region] ?? "USD";
};
var numberFormat = (args, locale, extra = {}) => {
  const decimals = args.decimals === void 0 ? void 0 : num2(args.decimals);
  const nf = new Intl.NumberFormat(locale?.replace(/-nu-\w+/, "-nu-latn"), {
    ...extra,
    useGrouping: args.grouping === void 0 ? true : toBoolean(args.grouping),
    ...args.compact !== void 0 && toBoolean(args.compact) ? { notation: "compact" } : {},
    // 12 lakh, 1.2 crore in an Indian locale
    ...decimals === void 0 || Number.isNaN(decimals) ? {} : { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
  });
  return { format: (n) => native(nf.format(n), locale) };
};
var basicFunctions = {
  required: {
    returnType: "validationResult",
    // 0 and false are answers; unset, "", [] and a "don't know" / "n/a" marker ({"missing":"unknown"}) are not
    run: ({ value }) => value === null || value === void 0 || value === "" || Array.isArray(value) && value.length === 0 || typeof value === "object" && !Array.isArray(value) && "missing" in value ? fail("REQUIRED", "This field is required") : ok
  },
  regex: {
    returnType: "validationResult",
    run: ({ value, pattern }) => {
      const p = str(pattern);
      checkRegexSafety(p);
      const v = str(value);
      if ([...v].length > 4096) return { valid: false };
      return new RegExp(p, "u").test(v) ? ok : fail("PATTERN_MISMATCH", "Value has the wrong format");
    }
  },
  length: {
    returnType: "validationResult",
    run: ({ value, min, max }) => {
      const n = [...str(value)].length;
      if (typeof min === "number" && n < min) return fail("TOO_SHORT", `Must be at least ${min} characters`);
      if (typeof max === "number" && n > max) return fail("TOO_LONG", `Must be at most ${max} characters`);
      return ok;
    }
  },
  numeric: {
    returnType: "validationResult",
    run: ({ value, min, max }) => {
      const n = num2(value);
      if (Number.isNaN(n)) return fail("NOT_A_NUMBER", "Must be a number");
      if (typeof min === "number" && n < min) return fail("OUT_OF_RANGE", `Must be at least ${min}`);
      if (typeof max === "number" && n > max) return fail("OUT_OF_RANGE", `Must be at most ${max}`);
      return ok;
    }
  },
  email: {
    returnType: "validationResult",
    run: ({ value }) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(value)) ? ok : fail("INVALID_EMAIL", "Enter a valid email address")
  },
  formatString: { returnType: "string", run: ({ value }, ctx) => formatString(str(value), ctx) },
  formatNumber: { returnType: "string", run: (args, ctx) => numberFormat(args, ctx.locale).format(num2(args.value)) },
  formatCurrency: {
    returnType: "string",
    run: (args, ctx) => numberFormat(args, ctx.locale, { style: "currency", currency: str(args.currency) === "auto" ? currencyOf(ctx.locale) : str(args.currency) }).format(num2(args.value))
  },
  formatDate: { returnType: "string", run: ({ value, format: format2 }, ctx) => formatDate(value, str(format2), ctx.locale) },
  pluralize: {
    returnType: "string",
    run: (args, ctx) => {
      const n = num2(args.value);
      if (n === 0 && args.zero !== void 0) return str(args.zero);
      const category = pluralCategory(n, ctx.locale);
      return str(args[category] ?? args.other);
    }
  },
  openUrl: {
    returnType: "void",
    requiresUserActivation: true,
    run: ({ url: url2 }, ctx) => {
      const target = str(url2);
      if (!/^(https?|mailto|tel):/i.test(target)) throw new ExpressionError("openUrl: unsupported URL scheme");
      void ctx.host?.openUrl?.(target);
    }
  },
  and: { returnType: "boolean", run: ({ values }) => Array.isArray(values) && values.every(toBoolean) },
  or: { returnType: "boolean", run: ({ values }) => Array.isArray(values) && values.some(toBoolean) },
  not: { returnType: "boolean", run: ({ value }) => !toBoolean(value) }
};

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/connector.ts
var ANSWER_BYTES = 25 * 2 ** 20;
var tooBig = (name, n) => `${name}'s answer is too big (${(n / 2 ** 20).toFixed(1)} MB; the limit is ${ANSWER_BYTES / 2 ** 20} MB): ask for fewer items per call (a page, a date range)`;
var fetch3 = netFetch("connector", { kind: "mcp" });
var local = (u) => ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
var baseOk = (b) => {
  try {
    const u = new URL(b);
    return (u.protocol === "https:" || u.protocol === "http:" && local(u)) && !u.username && !u.search && !u.hash;
  } catch {
    return false;
  }
};
var PH = /\{(\w+)\}/g;
var WHOLE = /^\{(\w+)\}$/;
var fill2 = (v, args) => {
  if (typeof v === "string") {
    const m = WHOLE.exec(v);
    return m ? args[m[1]] : v.replace(PH, (_, k) => args[k] == null ? "" : typeof args[k] === "object" ? JSON.stringify(args[k]) : String(args[k]));
  }
  if (Array.isArray(v)) return v.map((x) => fill2(x, args)).filter((x) => x !== void 0);
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill2(x, args)]).filter(([, x]) => x !== void 0));
  return v;
};
var pick = (v, path) => path ? path.split(".").reduce((o, k) => o == null ? void 0 : o[k], v) : v;
var reason = (j) => {
  if (!isObj(j)) return "";
  const e = j.error_description ?? j.error ?? j.message ?? j.errors;
  return typeof e === "string" ? e : isObj(e) && typeof e.message === "string" ? e.message : Array.isArray(e) && isObj(e[0]) && typeof e[0].message === "string" ? e[0].message : "";
};
function authorize(c, cred, headers, url2) {
  const t = cred.token ?? "", a = c.auth;
  if (c.sign) return;
  if (cred.oauth || a.type === "bearer" || a.type === "google" || a.type === "oauth") headers.authorization = `Bearer ${t}`;
  else if (a.type === "header") headers[a.name] = t;
  else if (a.type === "basic") headers.authorization = basicAuth(cred.user ?? "", t);
  else if (a.type === "query" && url2) url2.searchParams.set(a.name, t);
}
var HMAC = { sha1, sha256: sha2568, sha512 };
var enc4 = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
function sign2(c, cred, method, url2, headers, body3, now = /* @__PURE__ */ new Date()) {
  const s = c.sign;
  if (!s) return;
  if (body3 !== void 0 && typeof body3 !== "string" && !(body3 instanceof Uint8Array)) throw new Error(`${c.name} signs its requests: a form can't be sent to it, send the file itself`);
  const bytes = typeof body3 === "string" ? utf8ToBytes3(body3) : body3 ?? new Uint8Array();
  if (s.type === "hmac") {
    const mac2 = hmac2(HMAC[s.alg ?? "sha256"], utf8ToBytes3(cred.token ?? ""), s.over === "url" ? utf8ToBytes3(url2.pathname + url2.search) : bytes);
    headers[s.header] = (s.prefix ?? "") + (s.encoding === "base64" ? b64(mac2) : bytesToHex8(mac2));
    return;
  }
  const amz = now.toISOString().replace(/[-:]|\.\d+/g, ""), day = amz.slice(0, 8), scope = `${day}/${s.region}/${s.service}/aws4_request`, s3 = s.service === "s3", payload = shaHex(bytes);
  headers["x-amz-date"] = amz;
  if (s3) headers["x-amz-content-sha256"] = payload;
  const sent = { host: url2.host };
  for (const [k, v] of Object.entries(headers)) if (/^(x-amz-|content-type$)/i.test(k)) sent[k.toLowerCase()] = v.trim();
  const names2 = Object.keys(sent).sort(), path = s3 ? url2.pathname : url2.pathname.split("/").map((x) => enc4(x)).join("/");
  const query = [...url2.searchParams].map(([k, v]) => [enc4(k), enc4(v)]).sort(([a, b], [x, y]) => a === x ? b < y ? -1 : 1 : a < x ? -1 : 1).map(([k, v]) => `${k}=${v}`).join("&");
  const canon2 = [method, path, query, names2.map((n) => `${n}:${sent[n]}
`).join(""), names2.join(";"), payload].join("\n");
  const hm = (k, m) => hmac2(sha2568, typeof k === "string" ? utf8ToBytes3(k) : k, utf8ToBytes3(m));
  const sig = bytesToHex8(hm(hm(hm(hm(hm(`AWS4${cred.token ?? ""}`, day), s.region), s.service), "aws4_request"), `AWS4-HMAC-SHA256
${amz}
${scope}
${shaHex(utf8ToBytes3(canon2))}`));
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${cred.user ?? ""}/${scope}, SignedHeaders=${names2.join(";")}, Signature=${sig}`;
}
var RETRY = /* @__PURE__ */ new Set([429, 500, 502, 503, 504]);
var delay = (r, n, base) => {
  const h = r.headers.get("retry-after"), t = h ? /^\d+(\.\d+)?$/.test(h) ? Number(h) * 1e3 : Date.parse(h) - Date.now() : NaN;
  return Math.min(3e4, Math.max(0, Number.isFinite(t) ? t : base * 2 ** n));
};
async function send(c, url2, base, method, headers, sent, f, via, bin = false) {
  if (via && (bin || sent !== void 0 && typeof sent !== "string")) throw new Error("Files can't go through your relay: send them from here");
  const tries = c.retry ? c.retry.max ?? 3 : 0;
  for (let n = 0; ; n++) {
    const stop = new AbortController(), timer2 = setTimeout(() => stop.abort(), 15e3);
    let r;
    try {
      r = await f(via ? `${trimSlash(via)}/fwd` : url2, via ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: url2, base, method, headers, body: sent }), signal: stop.signal } : { method, headers, body: sent, signal: stop.signal });
    } catch (e) {
      throw new Error(stop.signal.aborted ? `${c.name} didn't answer` : via ? `Couldn't reach your relay: ${e.message}` : c.browser === false && typeof document !== "undefined" ? `${c.name} doesn't answer browsers: use Utopia on your phone, or send it through your relay (Settings \u2192 Connections)` : `Couldn't reach ${c.name}: ${e.message}`);
    } finally {
      clearTimeout(timer2);
    }
    if (via && r.headers.get("x-relay-error")) throw new Error(`Your relay refused it: ${r.headers.get("x-relay-error")}`);
    if (n < tries && RETRY.has(r.status)) {
      await new Promise((ok2) => setTimeout(ok2, delay(r, n, c.retry?.base ?? 500)));
      continue;
    }
    if (bin) {
      const bytes = new Uint8Array(await r.arrayBuffer().catch(() => {
        throw new Error(`${c.name}'s answer broke off`);
      }));
      if (bytes.length > ANSWER_BYTES) throw new Error(tooBig(c.name, bytes.length));
      return { r, text: r.ok ? "" : new TextDecoder().decode(bytes.slice(0, 2e3)), bytes };
    }
    const text3 = await r.text().catch(() => Promise.reject(new Error(via ? "Your relay cut the answer off: too big or too slow" : `${c.name}'s answer broke off`)));
    if (text3.length > ANSWER_BYTES) throw new Error(tooBig(c.name, text3.length));
    return { r, text: text3 };
  }
}
var shape = (v, o) => {
  const x = pick(v, o.pick);
  if (o.map === void 0) return x;
  const one = (d) => evaluate(o.map, { data: d, scope: ROOT_SCOPE, functions: basicFunctions });
  try {
    return Array.isArray(x) ? x.map(one) : one(x);
  } catch (e) {
    throw new Error(`Couldn't map the answer: ${e.message}`);
  }
};
var parse2 = (text3) => {
  try {
    return text3 ? JSON.parse(text3) : null;
  } catch {
    return text3;
  }
};
function prepare(c, op, args, cred) {
  const o = Object.hasOwn(c.ops, op) ? c.ops[op] : void 0;
  if (!o || typeof o.path !== "string") throw new Error(`${c.name} has no ${op}`);
  const base = trimSlash(c.base === "ask" ? cred.base ?? "" : c.base);
  if (!baseOk(base)) throw new Error(`${c.name} needs a web address: connect it in Settings \u2192 Connections`);
  if (c.auth.type !== "none" && !cred.token) throw new Error(`Connect ${c.name} in Settings \u2192 Connections`);
  const path = o.path.replace(PH, (_, k) => {
    if (args[k] == null || args[k] === "") throw new Error(`${c.name} ${o.name ?? op} needs ${k}`);
    return encodeURIComponent(String(args[k]));
  });
  const root = new URL(`${base}/`), url2 = new URL(base + path), inBase = (u) => u.origin === root.origin && u.pathname.startsWith(root.pathname);
  if (!inBase(url2) || /\/\.\.?(\/|$)/.test(path)) throw new Error(`${c.name}: that path leaves ${root.host}`);
  for (const [k, v] of Object.entries(fill2(o.query ?? {}, args) ?? {})) if (v !== "" && v != null) url2.searchParams.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  const headers = { accept: "application/json", ...c.headers };
  authorize(c, cred, headers, url2);
  const method = o.method ?? (o.body === void 0 && o.form === void 0 ? "GET" : "POST"), plain = method === "GET" || o.body === void 0 ? void 0 : fill2(o.body, args);
  let body3;
  if (o.form !== void 0 && method !== "GET") {
    body3 = new FormData();
    for (const [k, v] of Object.entries(fill2(o.form, args) ?? {})) {
      if (v instanceof Uint8Array) body3.append(k, new Blob([v], { type: String(args.mime ?? "application/octet-stream") }), String(args.name ?? k));
      else if (v != null) body3.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    }
  } else if (plain instanceof Uint8Array) {
    body3 = plain;
    headers["content-type"] = o.type ?? String(args.mime ?? "application/octet-stream");
  } else if (plain !== void 0) {
    const raw = typeof o.type === "string" && typeof plain === "string";
    headers["content-type"] = raw ? o.type : "application/json";
    body3 = raw ? plain : JSON.stringify(plain);
  }
  return { o, base, url: url2, method, headers, body: body3, inBase };
}
var linkNext = (r) => /<([^>]+)>\s*;\s*rel="?next"?/i.exec(r.headers.get("link") ?? "")?.[1];
async function callConnector(c, op, args, cred, f = (...a) => fetch3(...a), via) {
  if (c.transport === "mcp") return callMcp(c, op, args, cred, f, via);
  const { o, base, url: first, method, headers, body: body3, inBase } = prepare(c, op, args, cred);
  if (o.stream) throw new Error(`${c.name} ${o.name ?? op} is a live stream: open it as one`);
  const max = Math.min(o.page?.max ?? 5, 50), out = [];
  let url2 = first;
  for (let n = 1; ; n++) {
    const h = { ...headers };
    sign2(c, cred, method, url2, h, body3);
    const { r, text: text3, bytes } = await send(c, url2.href, base, method, h, body3, f, via, o.as === "bytes");
    const v = parse2(text3);
    if (!r.ok) throw Object.assign(new Error(`${c.name} said ${r.status}${((m) => m ? `: ${m}` : "")(reason(v))}`), { status: r.status });
    if (bytes) return bytes;
    const items = shape(v, o), p = o.page;
    if (!p) return items;
    out.push(...Array.isArray(items) ? items : [items]);
    const nx = p.type === "page" ? Array.isArray(items) && items.length ? n + 1 : void 0 : p.type === "cursor" ? pick(v, p.next) : (p.next ? pick(v, p.next) : void 0) ?? linkNext(r);
    if (n >= max || nx == null || nx === "" || nx === false) return out;
    url2 = new URL(first);
    if (p.type === "link") {
      url2 = new URL(String(nx), first);
      if (!inBase(url2)) return out;
    } else url2.searchParams.set(p.param ?? "page", String(nx));
  }
}
var mcpParse = (text3) => {
  const t = text3.trim();
  if (!t) return void 0;
  if (/^(event|data|id|retry):/m.test(t) && t.includes("data:")) {
    const datas = t.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim());
    for (let i = datas.length - 1; i >= 0; i--) try {
      const j = JSON.parse(datas[i]);
      if (isObj(j)) return j;
    } catch {
    }
    return void 0;
  }
  return tryParse(t, void 0);
};
var mcpText = (result) => (Array.isArray(result.content) ? result.content : []).filter((x) => isObj(x) && x.type === "text" && typeof x.text === "string").map((x) => x.text).join("\n").trim();
var mcpValue = (result) => {
  if (!isObj(result)) return result;
  if (result.structuredContent !== void 0) return result.structuredContent;
  const text3 = mcpText(result);
  if (text3) {
    return tryParse(text3, text3);
  }
  return result.content ?? result;
};
var sessions = /* @__PURE__ */ new Map();
var mcpWire = (c, cred, st) => async (url2, init) => {
  if (init?.method !== "POST") return new Response(null, { status: 405 });
  const headers = { ...Object.fromEntries(new Headers(init.headers)), ...c.headers };
  if (st.stateless) delete headers["mcp-session-id"];
  authorize(c, cred, headers);
  const body3 = String(init.body), call = "id" in JSON.parse(body3);
  let got;
  try {
    got = await send(c, String(url2), String(url2), "POST", headers, body3, st.f, st.via);
  } catch (e) {
    if (!call) return new Response(null, { status: 202 });
    st.down = true;
    throw e;
  }
  const { r, text: text3 } = got, msg = mcpParse(text3);
  if (call && !r.ok || call && !isObj(msg)) throw Object.assign(new Error(`${c.name} said ${isObj(msg) && isObj(msg.error) ? typeof msg.error.message === "string" ? msg.error.message : "an MCP error" : r.status}`), { status: r.status, www: r.headers.get("www-authenticate") ?? void 0 });
  const sid = r.headers.get("mcp-session-id");
  return call ? new Response(JSON.stringify(msg), { headers: { "content-type": "application/json", ...sid && { "mcp-session-id": sid } } }) : new Response(null, { status: 202 });
};
async function mcpConnect(c, endpoint, cred, f, via) {
  globalThis.TransformStream ??= (await import("web-streams-polyfill")).TransformStream;
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js"), { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const make4 = async (stateless) => {
    const st = { f, via, stateless }, client = new Client({ name: "Utopia", version: "1" }, { capabilities: {} });
    const t = new StreamableHTTPClientTransport(new URL(endpoint), { fetch: mcpWire(c, cred, st), ...stateless && { sessionId: "stateless" } });
    try {
      await client.connect(t);
    } catch (e) {
      if (stateless || st.down || e.status === 401) throw e;
      return make4(true);
    }
    return { client, sid: stateless ? void 0 : t.sessionId, st };
  };
  return make4(false);
}
async function mcpRpc(c, endpoint, method, params, cred, f, via) {
  const { ResultSchema, McpError } = await import("@modelcontextprotocol/sdk/types.js");
  const key = `${endpoint} ${cred.token ?? ""}`;
  const open3 = () => {
    let p = sessions.get(key);
    if (!p) sessions.set(key, p = mcpConnect(c, endpoint, cred, f, via).catch((e) => (sessions.delete(key), Promise.reject(e))));
    return p;
  };
  const go = async (conn2) => {
    conn2.st.f = f;
    conn2.st.via = via;
    try {
      return await conn2.client.request({ method, params }, ResultSchema);
    } catch (e) {
      throw e instanceof McpError ? new Error(`${c.name} said ${e.message.replace(/^MCP error -?\d+: /, "")}`) : e;
    }
  };
  const conn = await open3();
  try {
    return await go(conn);
  } catch (e) {
    if (e.status !== 404 || !conn.sid) throw e;
    sessions.delete(key);
    return go(await open3());
  }
}
var mcpBase = (c, cred) => {
  const b = c.base === "ask" ? cred.base ?? "" : c.base, q = b.indexOf("?"), at = trimSlash(q < 0 ? b : b.slice(0, q));
  if (!baseOk(at)) throw new Error(`${c.name} needs a web address: connect it in Settings \u2192 Connections`);
  if (c.auth.type !== "none" && !cred.token) throw new Error(`Connect ${c.name} in Settings \u2192 Connections`);
  return q < 0 ? at : at + b.slice(q);
};
async function callMcp(c, op, args, cred, f = (...a) => fetch3(...a), via) {
  const o = Object.hasOwn(c.ops, op) ? c.ops[op] : void 0;
  if (!o) throw new Error(`${c.name} has no ${op}`);
  const base = mcpBase(c, cred), name = o.tool ?? o.name ?? op, toolArgs = o.body !== void 0 ? fill2(o.body, args) : args;
  const result = await mcpRpc(c, base, "tools/call", { name, arguments: toolArgs ?? {} }, cred, f, via);
  if (isObj(result) && result.isError) throw new Error(`${c.name}: ${mcpText(result) || "that tool failed"}`);
  return o.pick ? pick(result, o.pick) : mcpValue(result);
}

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/sync/folder.ts
var fetch4 = netFetch("folder");
var homeFolders = (x) => {
  const ids2 = /* @__PURE__ */ new Set(), seen2 = /* @__PURE__ */ new Set();
  return (Array.isArray(x) ? x : []).flatMap((f) => {
    if (!f || typeof f !== "object" || typeof f.id !== "string" || !f.id || ids2.has(f.id)) return [];
    ids2.add(f.id);
    const apps = (Array.isArray(f.apps) ? f.apps : []).filter((a) => typeof a === "string" && !seen2.has(a) && !!seen2.add(a));
    return [{ id: f.id, name: typeof f.name === "string" && Array.from(f.name.trim()).slice(0, 40).join("") || "Folder", apps }];
  });
};
var APP = ".utopia.json";
var DATA = ".data.json";
var INDEX = "utopia.json";
var ids = (names2, ext) => names2.filter((n) => n.endsWith(ext)).map((n) => n.slice(0, -ext.length)).filter((id2) => /^[a-z0-9][a-z0-9-]*$/.test(id2));
var hash = (json) => sum(utf8ToBytes4(json));
async function load2(s, base) {
  const names2 = await s.list();
  if (!names2.includes(INDEX)) return null;
  const text3 = async (n) => {
    const t = await s.read(n);
    if (t === null) throw new UserError("{n} is still uploading. Try again in a minute.", { n });
    return t;
  };
  const index = JSON.parse(await text3(INDEX)), sums = index?.sums, got = {}, last = base ?? {};
  const get = async (n, old) => {
    const t = await text3(n), v = JSON.parse(t), want2 = sums?.[n];
    got[n] = hash(JSON.stringify(v));
    if (want2 && got[n] !== want2 && t.endsWith("\n") && (old === void 0 || hash(JSON.stringify(old)) !== want2)) throw new UserError("{n} is still uploading. Try again in a minute.", { n });
    return v;
  };
  const all = async (ext, old = {}) => Object.fromEntries(await Promise.all(ids(names2, ext).map(async (id2) => [id2, await get(id2 + ext, old[id2])])));
  const snap = { order: index?.order ?? [], grants: index?.grants ?? {}, signers: index?.signers, locks: index?.locks, folders: index?.folders, apps: await all(APP, last.apps), data: await all(DATA, last.data) };
  return { snap, sums, got };
}
async function save2(s, next, prev, wire2, was) {
  const put = async (n, v, old, had) => {
    const json = JSON.stringify(v);
    if (json === JSON.stringify(old)) return had ?? hash(json);
    const t = JSON.stringify(v, null, 1) + "\n";
    await s.write(n, t);
    if (await s.read(n) !== t) throw new Error(`Couldn't save ${n} to the folder`);
    return hash(json);
  };
  const sums = {};
  for (const [id2, p] of Object.entries(next.apps)) sums[id2 + APP] = await put(id2 + APP, p, prev?.snap.apps[id2], prev?.got[id2 + APP]);
  for (const [id2, d] of Object.entries(next.data)) sums[id2 + DATA] = await put(id2 + DATA, d, prev?.snap.data[id2], prev?.got[id2 + DATA]);
  for (const id2 of Object.keys(prev?.snap.apps ?? {})) if (!next.apps[id2]) await Promise.all([s.remove(id2 + APP), s.remove(id2 + DATA)]);
  const head2 = (s2, sums2) => ({ app: "Utopia", order: s2.order, folders: s2.folders, grants: s2.grants, signers: s2.signers, locks: s2.locks, sums: sums2 });
  sums[CRDT] = await put(CRDT, wire2, was, prev?.got[CRDT]);
  await put(INDEX, head2(next, Object.fromEntries(Object.entries(sums).sort(([x], [y]) => x < y ? -1 : 1))), prev && head2(prev.snap, prev.sums));
}
var CRDT = "utopia.crdt.json";
async function syncFolder(s, store, base) {
  const theirs = await load2(s, base), had = await s.read(CRDT);
  let content3;
  try {
    content3 = had && JSON.parse(had);
  } catch {
    throw new UserError("{n} is still uploading. Try again in a minute.", { n: CRDT });
  }
  take(store, content3 || theirs?.snap || {});
  if (content3 && theirs && [void 0, hash(JSON.stringify(content3))].includes(theirs.sums?.[CRDT])) {
    const was = load();
    take(was, content3);
    edit(store, filed(snapshot(was)), filed(theirs.snap));
  }
  await save2(s, snapshot(store), theirs, wire(store), content3);
}
var filed = ({ order, grants, signers, locks, folders, apps, data }) => ({ order, grants, signers, locks, folders, apps, data });
var NAME = "f-[a-z0-9][a-z0-9-]*-[0-9a-f]{16}\\.[a-z0-9]{1,5}";
var EXT = /^(?:mp3|m4a|aac|wav|ogg|opus|flac|webm|mp4|m4v|mov|jpe?g|png|gif|webp|heic|avif|pdf|txt|csv|zip|glb|gltf)$/;
var sum = (b) => shaHex(b, 16);
var fileName = (app, hash2, ext) => `f-${/^[a-z0-9][a-z0-9-]*$/.test(app) ? app : "utopia"}-${hash2.slice(0, 16).toLowerCase()}.${EXT.test(ext = ext.toLowerCase()) ? ext : "bin"}`;
var fileOf = (uri) => new RegExp(`^(?:media:|file:.*/)(${NAME})$`).exec(uri)?.[1];
var filesIn = (v) => new Set([...JSON.stringify(v ?? null).matchAll(new RegExp(`(?:media:|/)(${NAME})(?![a-z0-9])`, "g"))].map((m) => m[1]));
var readFile = async (s, n) => {
  const b = await s.readBytes(n);
  return b && n.includes(`-${sum(b)}.`) ? b : null;
};
async function putFiles(s, names2, get) {
  if (!names2.size) return [];
  const there = new Set(await s.list()), stuck = [];
  for (const n of names2) {
    const f = there.has(n) ? null : await get(n).catch(() => null);
    if (f) await s.writeBytes(n, f.bytes, f.mime || "application/octet-stream").catch(() => stuck.push(n));
  }
  return stuck;
}
async function folderFiles(s) {
  const names2 = (await s.list()).filter((n) => !n.endsWith(".json") && !n.startsWith(".") && !fileOf(`media:${n}`) && !/^u-[0-9a-f]{32}\.bin$/.test(n));
  return Promise.all(names2.slice(0, 300).map(async (name) => ({ id: name, name, url: await s.url(name) })));
}
var davStore = (base, user = "", pass = "") => {
  const root = base.replace(/\/?$/, "/"), auth = user ? { authorization: basicAuth(user, pass) } : {};
  const req = async (n, init = {}) => fetch4(root + encodeURIComponent(n), { ...init, headers: { ...auth, ...init.headers } });
  const put = async (n, body3, type) => {
    const r = await req(n, { method: "PUT", body: body3, headers: { "content-type": type } });
    if (!r.ok) throw new UserError("The folder said {status}", { status: r.status });
  };
  return {
    name: new URL(root).host,
    list: async () => {
      const r = await fetch4(root, { method: "PROPFIND", headers: { ...auth, depth: "1" } });
      if (!r.ok) throw new UserError("The folder said {status}", { status: r.status });
      return [...(await r.text()).matchAll(/<(?:\w+:)?href>([^<]+)<\//gi)].map((m) => decodeURIComponent(m[1].replace(/\/$/, "").split("/").pop() ?? "")).filter((n) => n && !root.endsWith(`/${n}/`));
    },
    read: async (n) => {
      const r = await req(n);
      return r.ok ? r.text() : null;
    },
    write: (n, t) => put(n, t, "application/json"),
    readBytes: async (n) => {
      const r = await req(n);
      return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
    },
    writeBytes: (n, b, mime) => put(n, b, mime),
    remove: async (n) => void await req(n, { method: "DELETE" }),
    url: async (n) => root + encodeURIComponent(n)
  };
};
var connectorStore = (c, cred, f) => {
  const cc = { ...c, ops: { ...c.ops, ...c.ops.get && { get: { ...c.ops.get, as: "bytes" } } } };
  const call = (op, args = {}) => callConnector(cc, op, args, cred, f);
  const missing = (e) => e.status === 404 ? null : Promise.reject(e);
  const bytes = (n) => call("get", { name: n }).then((r) => r instanceof Uint8Array ? r : r == null ? null : utf8ToBytes4(typeof r === "string" ? r : JSON.stringify(r)), missing);
  const put = (name, data, mime) => call("put", { name, data, mime }).then(() => void 0);
  return {
    name: c.name,
    list: async () => {
      const r = await call("list"), safe3 = (x) => {
        try {
          return decodeURIComponent(x);
        } catch {
          return x;
        }
      };
      const names2 = typeof r === "string" ? [...r.matchAll(/<(?:\w+:)?(?:Key|href)>([^<]+)</gi)].map((m) => m[1]).filter((x) => !x.endsWith("/")).map((x) => safe3(x.split("/").pop() ?? "")) : Array.isArray(r) ? r.map((x) => typeof x === "string" ? x : String(x?.name ?? "")) : [];
      return names2.filter(Boolean);
    },
    read: async (n) => ((b) => b ? new TextDecoder().decode(b) : null)(await bytes(n)),
    write: (n, t) => put(n, utf8ToBytes4(t), "application/json"),
    readBytes: bytes,
    writeBytes: put,
    remove: async (n) => void await call("delete", { name: n }).catch(missing),
    url: async (n) => c.ops.url ? String(await call("url", { name: n })) : `data:application/octet-stream;base64,${b64(await bytes(n) ?? new Uint8Array())}`
  };
};
var openDav = (d) => d.connector ? connectorStore(d.connector, { user: d.user, token: d.pass }) : davStore(d.url, d.user, d.pass);

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/sync/blobs/chunks.ts
import { gcm as gcm4 } from "@noble/ciphers/aes.js";
import { randomBytes as randomBytes6 } from "@noble/ciphers/utils.js";
import { utf8ToBytes as utf8ToBytes5 } from "@noble/hashes/utils.js";
var CHUNK = 4 * 2 ** 20;
var LARGE_MAX = 2 ** 31;
var piece = (b) => `c-${sum(b)}.bin`;
var sealJson = (key, n, m) => {
  const nonce2 = randomBytes6(12), ct = gcm4(key, nonce2, utf8ToBytes5(`m:${n}`)).encrypt(utf8ToBytes5(JSON.stringify(m))), out = new Uint8Array(12 + ct.length);
  out.set(nonce2);
  out.set(ct, 12);
  return out;
};
var manifest2 = async (s, key, n) => {
  const b = await s.readBytes(blobName(key, n));
  try {
    return b && JSON.parse(new TextDecoder().decode(gcm4(key, b.slice(0, 12), utf8ToBytes5(`m:${n}`)).decrypt(b.slice(12))));
  } catch {
    return null;
  }
};
async function putLarge(s, key, n, bytes) {
  if (bytes.length > LARGE_MAX) return { big: true, sent: 0 };
  const there = new Set(await s.list());
  if (there.has(blobName(key, n))) return { big: false, sent: 0 };
  const parts = [];
  let sent = 0;
  for (let i = 0; i < bytes.length || !i; i += CHUNK) {
    const c = bytes.subarray(i, i + CHUNK), p = piece(c), at = blobName(key, p);
    parts.push(p);
    if (!there.has(at)) await s.writeBytes(at, sealBytes(key, p, c), "application/octet-stream"), there.add(at), sent++;
  }
  await s.writeBytes(blobName(key, n), sealJson(key, n, { size: bytes.length, chunk: CHUNK, parts }), "application/octet-stream");
  return { big: false, sent };
}
async function fetchRange(s, key, n, from2, len) {
  const m = await manifest2(s, key, n);
  if (!m) return null;
  const end = Math.min(from2 + len, m.size), out = new Uint8Array(Math.max(0, end - from2));
  for (let i = Math.floor(from2 / m.chunk); i * m.chunk < end; i++) {
    const p = m.parts[i], raw = p && await s.readBytes(blobName(key, p));
    if (!raw) return null;
    let c;
    try {
      c = openBytes(key, p, raw);
    } catch {
      return null;
    }
    const lo = Math.max(from2, i * m.chunk);
    out.set(c.subarray(lo - i * m.chunk, end - i * m.chunk), lo - from2);
  }
  return out;
}
var fetchLarge = async (s, key, n) => {
  const m = await manifest2(s, key, n), b = m && await fetchRange(s, key, n, 0, m.size);
  return b && n.includes(`-${sum(b)}.`) ? b : null;
};

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/sync/blobs.ts
var BLOB_MAX = 25 * 2 ** 20;
var BLOB = /^u-[0-9a-f]{32}\.bin$/;
var NO_HOME = "That file was added on another of your devices. To open it here, choose where photos and files live: Settings \u2192 Storage (your Google account, a folder, Google Drive or Drime) or Settings \u2192 Backup (OneDrive, Dropbox)";
var blobKey = (spaceKey) => sha2569(new Uint8Array([...spaceKey, 5]));
var blobName = (key, n) => `u-${bytesToHex9(hmac3(sha2569, key, utf8ToBytes6(n))).slice(0, 32)}.bin`;
function sealBytes(key, n, b) {
  const nonce2 = randomBytes7(12), ct = gcm5(key, nonce2, utf8ToBytes6(n)).encrypt(b), out = new Uint8Array(12 + ct.length);
  out.set(nonce2);
  out.set(ct, 12);
  return out;
}
function openBytes(key, n, sealed3) {
  const b = gcm5(key, sealed3.slice(0, 12), utf8ToBytes6(n)).decrypt(sealed3.slice(12));
  if (!n.includes(`-${sum(b)}.`)) throw new Error(`${n} doesn't match its contents`);
  return b;
}
async function putBlobs(s, key, names2, get) {
  const todo = [...names2], stuck = [], big = [];
  if (!todo.length) return { stuck, big };
  const there = new Set(await s.list());
  for (const n of todo) {
    const at = blobName(key, n);
    if (there.has(at)) continue;
    const f = await get(n).catch(() => null);
    if (!f) continue;
    if (f.bytes.length > BLOB_MAX) {
      const r = await putLarge(s, key, n, f.bytes).catch(() => null);
      if (!r) stuck.push(n);
      else if (r.big) big.push(n);
    } else await s.writeBytes(at, sealBytes(key, n, f.bytes), "application/octet-stream").then(() => there.add(at), () => stuck.push(n));
  }
  return { stuck, big };
}
async function fetchBlob(s, key, n) {
  const b = await s.readBytes(blobName(key, n));
  try {
    return b && openBytes(key, n, b);
  } catch {
    return b ? fetchLarge(s, key, n) : null;
  }
}

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/sync/nearby.ts
var nearby_exports = {};
__export(nearby_exports, {
  WINDOW: () => WINDOW,
  acceptPair: () => acceptPair,
  isMine: () => isMine,
  lanIo: () => lanIo,
  lines: () => lines,
  offerPair: () => offerPair,
  sas: () => sas,
  serve: () => serve,
  splitAddr: () => splitAddr,
  tagOf: () => tagOf,
  tagUuid: () => tagUuid,
  uuidTag: () => uuidTag
});
import { x25519 as x255192 } from "@noble/curves/ed25519.js";
import { hmac as hmac4 } from "@noble/hashes/hmac.js";
import { sha256 as sha25610 } from "@noble/hashes/sha2.js";
import { equalBytes } from "@noble/ciphers/utils.js";
import { bytesToHex as bytesToHex10, hexToBytes as hexToBytes4, randomBytes as randomBytes8 } from "@noble/hashes/utils.js";
var WINDOW = 6e5;
var tagKey = (key) => sha25610(new Uint8Array([...key, 3]));
var u32 = (n) => new Uint8Array([n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255]);
var mac = (key, w2, nonce2) => hmac4(sha25610, tagKey(key), new Uint8Array([...u32(w2), ...nonce2])).slice(0, 12);
function tagOf(key, now = Date.now(), nonce2 = randomBytes8(4)) {
  return bytesToHex10(nonce2) + bytesToHex10(mac(key, Math.floor(now / WINDOW), nonce2));
}
function isMine(key, tag, now = Date.now()) {
  if (typeof tag !== "string" || !/^[0-9a-f]{32}$/.test(tag)) return false;
  const nonce2 = hexToBytes4(tag.slice(0, 8)), m = hexToBytes4(tag.slice(8)), w2 = Math.floor(now / WINDOW);
  return [w2 - 1, w2, w2 + 1].some((x) => equalBytes(mac(key, x, nonce2), m));
}
var tagUuid = (t) => `${t.slice(0, 8)}-${t.slice(8, 12)}-${t.slice(12, 16)}-${t.slice(16, 20)}-${t.slice(20)}`;
var uuidTag = (u) => u.replace(/-/g, "").toLowerCase();
function sas(shared2, a, b) {
  const h = sha25610(new Uint8Array([...shared2, ...a, ...b]));
  return String(((h[0] << 24 | h[1] << 16 | h[2] << 8 | h[3]) >>> 0) % 1e6).padStart(6, "0");
}
var boxKey = (shared2) => sha25610(new Uint8Array([...shared2, ...new TextEncoder().encode("utopia-pair-v1")]));
var want = async (ch, t) => {
  const m = await ch.recv();
  if (m.t !== t) throw new Error(m.t === "no" ? "The other device said no" : "The other device didn't follow the pairing");
  return m;
};
async function offerPair(ch, name, secret, ask) {
  const sk = x255192.utils.randomSecretKey(), pk = x255192.getPublicKey(sk);
  ch.send({ t: "hello", c: shaHex(pk), n: name });
  const r = await want(ch, "pk"), theirs = hexToBytes4(String(r.pk));
  ch.send({ t: "reveal", pk: bytesToHex10(pk) });
  const shared2 = x255192.getSharedSecret(sk, theirs), ok2 = want(ch, "ok");
  ok2.catch(() => void 0);
  if (!await ask(String(r.n ?? "A new device"), sas(shared2, pk, theirs))) return ch.send({ t: "no" }), false;
  await ok2;
  ch.send({ t: "code", box: seal(boxKey(shared2), secret) });
  return true;
}
async function acceptPair(ch, name, ask) {
  const h = await want(ch, "hello"), sk = x255192.utils.randomSecretKey(), pk = x255192.getPublicKey(sk);
  ch.send({ t: "pk", pk: bytesToHex10(pk), n: name });
  const theirs = hexToBytes4(String((await want(ch, "reveal")).pk));
  if (shaHex(theirs) !== h.c) throw new UserError("The other device changed its key mid-pairing: not paired");
  const shared2 = x255192.getSharedSecret(sk, theirs);
  if (!await ask(String(h.n ?? "Your device"), sas(shared2, theirs, pk))) return ch.send({ t: "no" }), null;
  ch.send({ t: "ok" });
  const c = open2(boxKey(shared2), String((await want(ch, "code")).box));
  return typeof c?.code === "string" ? c : null;
}
var who = (s, m) => {
  try {
    const w2 = open2(s.key, String(m.who));
    return typeof w2 === "string" ? w2 : null;
  } catch {
    return null;
  }
};
async function lanIo(ch, s, me2) {
  ch.send({ t: "who", who: seal(s.key, me2) });
  const peer = who(s, await want(ch, "who"));
  if (!peer) throw new UserError("That device has another sync code");
  const io = {
    async get() {
      ch.send({ t: "get" });
      const r = await want(ch, "blob");
      return { rev: Number(r.rev), ...typeof r.blob === "string" && { blob: r.blob } };
    },
    async put(rev, blob) {
      ch.send({ t: "put", rev, blob });
      return (await want(ch, "put")).ok === true;
    }
  };
  return { io, peer };
}
async function serve(ch, s, side2, start = randomBytes8(4).reduce((a, b) => a * 256 + b, 0) >>> 1) {
  const peer = who(s, await want(ch, "who"));
  if (!peer) return ch.close();
  ch.send({ t: "who", who: seal(s.key, side2.me) });
  let rev = start, served = false;
  for (; ; ) {
    const m = await ch.recv().catch(() => null);
    if (!m) return;
    if (m.t === "get") {
      served = true;
      ch.send({ t: "blob", rev, blob: seal(s.key, side2.wire(), s.id, rev, true) });
    } else if (m.t === "put") {
      let theirs;
      try {
        if (m.rev !== rev || !served) throw new UserError("moved on");
        theirs = open2(s.key, String(m.blob), s.id, rev + 1);
      } catch {
        ch.send({ t: "put", ok: false });
        continue;
      }
      side2.take(theirs, peer);
      rev++;
      served = false;
      ch.send({ t: "put", ok: true });
    } else return ch.close();
  }
}
function lines(write, close2, wait = 12e4) {
  const q = [], waiting = [];
  let ended = null;
  const end = (e = new Error("The other device went away")) => {
    if (!ended) {
      ended = e;
      waiting.splice(0).forEach((w2) => w2.no(e));
    }
  };
  const chan = {
    send: (m) => {
      if (!ended) write(JSON.stringify(m));
    },
    recv: () => q.length ? Promise.resolve(q.shift()) : ended ? Promise.reject(ended) : new Promise((ok2, no) => {
      const w2 = { ok: (m) => (clearTimeout(t), ok2(m)), no: (e) => (clearTimeout(t), no(e)) };
      const t = setTimeout(() => {
        waiting.splice(waiting.indexOf(w2), 1);
        no(new Error("The other device stopped answering"));
      }, wait);
      waiting.push(w2);
    }),
    close: () => {
      end();
      close2();
    },
    push(line) {
      let m;
      try {
        m = JSON.parse(line);
      } catch {
        return chan.close();
      }
      const w2 = waiting.shift();
      if (w2) w2.ok(m);
      else q.push(m);
    },
    end: () => end()
  };
  return chan;
}
function splitAddr(a) {
  const m = /^(?:\[([^\]]+)\]|([^:\s]+)):(\d{1,5})$/.exec(a.trim()), port = Number(m?.[3]);
  return m && port > 0 && port < 65536 ? { host: m[1] ?? m[2], port } : null;
}

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/shared.ts
var shared_exports = {};
__export(shared_exports, {
  Closed: () => Closed,
  DEFAULT_RELAY: () => DEFAULT_RELAY,
  close: () => close,
  guardRows: () => guardRows,
  handOver: () => handOver,
  joinShare: () => joinShare,
  newShare: () => newShare,
  passOf: () => passOf,
  passes: () => passes,
  people: () => people,
  roleOf: () => roleOf,
  rotate: () => rotate,
  rowCan: () => rowCan,
  rowRole: () => rowRole,
  sendRequest: () => sendRequest,
  sessionId: () => sessionId,
  shareLink: () => shareLink,
  shareText: () => shareText,
  slice: () => slice,
  syncShare: () => syncShare,
  within: () => within2
});
import { ed25519 as ed255195, x25519 as x255193 } from "@noble/curves/ed25519.js";
import { bytesToHex as bytesToHex12, hexToBytes as hexToBytes6, randomBytes as randomBytes9 } from "@noble/curves/utils.js";
import { sha256 as sha25611 } from "@noble/hashes/sha2.js";

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/util/id.ts
var crypt = () => globalThis.crypto;
function newId(bytes = 8) {
  const c = crypt();
  if (c?.getRandomValues) return Array.from(c.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
  let s = "";
  while (s.length < bytes * 2) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/spec/tokens.ts
import { ed25519 as ed255194 } from "@noble/curves/ed25519.js";
import { bytesToHex as bytesToHex11, hexToBytes as hexToBytes5 } from "@noble/curves/utils.js";
var DAY = 864e5;
var MAX_TTL = 7 * DAY;
var body2 = (t) => new TextEncoder().encode(canon(t));
var nonce = () => newId(12);
function mint(o) {
  const now = o.now ?? Date.now(), ttl = Math.min(o.ttl ?? DAY, MAX_TTL);
  if (!(ttl > 0) || !o.caps.length) throw new Error("a token needs at least one capability and a time above zero");
  const nb = o.scope && (o.scope.app || o.scope.session) ? { ...o.scope.app && { app: o.scope.app }, ...o.scope.session && { session: o.scope.session } } : void 0;
  const t = { v: 1, iss: keyOf(o.secret), aud: o.to, att: o.caps.map((c) => ({ with: c, can: "run", ...nb && { nb } })), exp: now + ttl, nbf: now, nnc: nonce(), ...o.parent && { prf: [o.parent] } };
  return JSON.stringify({ ...t, sig: bytesToHex11(ed255194.sign(body2(t), hexToBytes5(o.secret))) });
}

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/nostrPort.ts
var isNostr = (relay) => relay === "nostr" || relay.startsWith("nostr:");
var make3;
var unwired = Promise.reject(new Error("Nostr used before packages/device/device.ts loaded: import it first"));
unwired.catch(() => void 0);
var nostrIo = (relay, s) => make3?.(relay, s) ?? { get: () => unwired, put: () => unwired };

// ../../../../../../../private/var/folders/kj/vs2s56dd2sb2d8vymk714fyc0000gn/T/v287-GYjiBi/packages/runtime/session/shared.ts
var fetch5 = netFetch("sync", { gate: "relays" });
var Closed = class extends Error {
};
var Moved = class extends Error {
  constructor(code, owner, members) {
    super("moved");
    this.code = code;
    this.owner = owner;
    this.members = members;
  }
  code;
  owner;
  members;
};
var pick2 = (o, f) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => f(k)));
var ofApp = (id2) => (k) => k === id2 || k.startsWith(`${id2}/`);
function slice(s, id2) {
  const f = ofApp(id2);
  return { order: [id2], apps: pick2(s.apps, f), data: pick2(s.data, f), signers: pick2(s.signers, f) };
}
function within2(s, id2, part) {
  if (!part.apps?.[id2]) return s;
  const d = part.data?.[id2];
  return {
    ...s,
    order: s.order?.includes(id2) ? s.order : [id2, ...s.order ?? []],
    apps: { ...s.apps, [id2]: part.apps[id2] },
    data: d === void 0 ? pick2(s.data, (k) => k !== id2) : { ...s.data, [id2]: d },
    signers: { ...pick2(s.signers, (k) => k !== id2), ...part.signers }
  };
}
var memberId = () => bytesToHex12(randomBytes9(8));
var shareLink = (c, domain) => `https://${domain}/open#${shareText(c)}`;
var DEFAULT_RELAY = "nostr";
function newShare(relay, app) {
  const k = keygen();
  return { relay: relay.trim() || DEFAULT_RELAY, code: newCode(), app, role: "owner", me: memberId(), key: k.secret, owner: k.key };
}
var sessionId = (c) => `${c.owner}.${c.code}`;
var shareText = (c, need = needOf("list")) => make2({ secret: c.key, session: sessionId(c), app: c.app, role: "viewer", transport: need, relay: c.relay, ...c.name && { name: c.name }, ttl: 24 * 36e5 }).text;
function joinShare(text3) {
  const i = read2(text3), [owner, ...code] = i.session.split(".");
  if (i.transport !== needOf("list")) throw new UserError("That is a live-play invite, not an app share");
  if (!i.relay) throw new UserError("This invite has no relay: ask the sender to set one in People");
  if (!owner || !code.length) throw new UserError("That isn't a Utopia share link: the invite is damaged");
  return { relay: i.relay, code: code.join("."), app: i.app, owner, role: "viewer", me: memberId(), key: keygen().secret, ...!i.legacy && { inv: i.id } };
}
var capsOf = (role, app) => can(role, "write") ? [`${app}.*`] : [`${app}.view`];
var passInfo = (key, sealed3) => {
  try {
    const t = JSON.parse(open2(key, sealed3));
    return { exp: t.exp, cap: t.att[0].with };
  } catch {
    return { exp: 0, cap: "" };
  }
};
function passes(c, members, signer2, now = Date.now()) {
  const out = { ...members };
  for (const [id2, m] of Object.entries(members)) {
    if (m.role === "owner") continue;
    const k = dh(c.key, m.key), had = passInfo(k, m.pass), caps = capsOf(m.role, c.app);
    if (had.exp - now > 6 * 36e5 && had.cap === caps[0]) continue;
    out[id2] = { ...m, pass: seal(k, mint({ secret: signer2, to: m.key, caps, scope: { app: c.app, session: sessionId(c) }, now })) };
  }
  return out;
}
function passOf(part, c) {
  const sealed3 = part.members?.[c.me]?.pass;
  try {
    return sealed3 ? open2(dh(c.key, c.owner), sealed3) : null;
  } catch {
    return null;
  }
}
var roleOf = (part, c) => c.role === "owner" ? "owner" : part.members?.[c.me]?.key === keyOf(c.key) ? part.members[c.me].role === "owner" ? "editor" : part.members[c.me].role : null;
function people(part, c) {
  if (!c) return { on: false, role: "owner", count: 1, members: [], options: [] };
  const members = Object.entries(part.members ?? {}).map(([id2, m]) => ({ id: id2, role: m.role, me: id2 === c.me, name: m.name?.trim() || (id2 === c.me ? "You" : `Device ${fingerprint(m.key)}`) }));
  return { on: true, role: roleOf(part, c) ?? "viewer", count: Math.max(1, members.length), members, options: members.map((m) => ({ label: m.name, value: m.name })) };
}
var rosterOf = (m) => `roster:${canon(m)}`;
var dh = (secret, key) => sha25611(x255193.getSharedSecret(ed255195.utils.toMontgomerySecret(hexToBytes6(secret)), ed255195.utils.toMontgomery(hexToBytes6(key))));
var envelope = (c, s, v, rev) => {
  const signed = JSON.stringify(v);
  return { signed, by: c.me, sig: sign(c.key, `${s.id}:${rev}:${signed}`) };
};
function vet(c, s, t, rev) {
  const e = t ?? {};
  let b;
  try {
    b = JSON.parse(e.signed) ?? {};
  } catch {
    return void 0;
  }
  const said = `${s.id}:${rev}:${e.signed}`, m = b.members ?? {}, w2 = Object.hasOwn(m, e.by ?? "") ? m[e.by] : void 0;
  if (b.closed && holds(c.owner, e.sig, said)) {
    if (b.next?.[c.me]) {
      const [code, owner, members] = open2(dh(c.key, c.owner), b.next[c.me]).split("\n");
      throw new Moved(code, owner, members ? parseJson(members) : void 0);
    }
    throw new Closed("This share was closed, or you were removed from it");
  }
  return w2 && can(w2.role, "write") && holds(c.owner, b.roster, rosterOf(m)) && holds(w2.key, e.sig, said) ? b : void 0;
}
var url = (relay, id2) => `${relay.replace(/\/$/, "")}/s/${id2}`;
var inbox = (s) => ({ id: shaHex(new Uint8Array([...s.key, 2]), 32), key: sha25611(new Uint8Array([...s.key, 3])) });
var nostrOf = (relay, s) => isNostr(relay) ? nostrIo(relay, s) : void 0;
var pull = async (relay, s) => {
  const n = nostrOf(relay, s), got = n ? await n.get() : await fetch5(url(relay, s.id)).then((r) => r.json());
  return { rev: got.rev, t: got.blob ? open2(s.key, got.blob, s.id, got.rev) : void 0 };
};
var slicing = (store, b, more = []) => ({ ...snapshot(store), conflicts: [...open(store), ...more], ...b?.members && { members: b.members }, ...b?.roster && { roster: b.roster } });
async function syncShare(c, base, mine, s = space(c.code), seen2, leave = false) {
  try {
    const role = roleOf(base, c), store = seed(lib(base)), held = enforce(c, base, mine);
    mine = held.mine;
    let got, out = { members: base.members, roster: base.roster };
    const round2 = async (members, roster) => {
      out = { members, roster };
      const wrap2 = {
        open: (t, rev) => (got = vet(c, s, t, rev), got?.members && (out = { members: got.members, roster: got.roster }), got ? content2(got) : {}),
        seal: (w2, rev) => envelope(c, s, { ...w2, members, roster }, rev),
        stale: () => JSON.stringify([got?.members, got?.roster]) !== JSON.stringify([members, roster])
        // a new roster is published though the content is the same
      };
      edit(store, lib(base), lib(mine));
      await syncCrdt(nostrOf(c.relay, s) ?? c.relay, s, store, seen2, wrap2);
    };
    if (role === "owner") {
      const box = await inboxOf(c, s), asks = box.asks ?? {}, members = { ...demoted(mine.members ?? base.members, c.me), [c.me]: { role: "owner", key: c.owner, ...c.name && { name: c.name } } };
      for (const [k, a] of Object.entries(asks)) if (holds(members[k]?.key, a.leave, `leave:${k}`)) delete members[k];
      await round2(members, sign(c.key, rosterOf(members)));
      return { ...slicing(store, out, held.conflicts), members, roster: sign(c.key, rosterOf(members)), asks: pick2(asks, (k) => !Object.hasOwn(members, k) && !asks[k].leave), ...box.requests && { requests: box.requests } };
    }
    if (role && can(role, "write")) {
      await round2(base.members, base.roster);
      if (!leave) return slicing(store, out, held.conflicts);
    }
    const pulled = await pull(c.relay, s), v = pulled.t === void 0 ? void 0 : vet(c, s, pulled.t, pulled.rev);
    if (v) take(store, content2(v));
    const result = v ? slicing(store, v) : base;
    if (!roleOf(result, c) || leave) await postAsk(c, s, { key: keyOf(c.key), ...c.name && { name: c.name }, ...c.inv && { inv: c.inv }, ...leave && { leave: sign(c.key, `leave:${c.me}`) } });
    return result;
  } catch (e) {
    if (!(e instanceof Moved)) throw e;
    c.code = e.code;
    if (e.owner) Object.assign(c, { owner: e.owner, role: e.owner === keyOf(c.key) ? "owner" : c.role === "owner" ? "editor" : c.role });
    return syncShare(c, e.owner && e.members && c.role === "owner" ? { ...base, members: e.members } : base, mine, space(c.code), void 0, leave);
  }
}
var content2 = (b) => b.crdt ? { crdt: b.crdt } : lib(b);
var lib = (s) => ({ order: s.order, apps: s.apps, data: s.data, signers: s.signers });
async function inboxOf(c, s) {
  const store = load(), { t } = await pull(c.relay, inbox(s));
  if (t) take(store, t);
  return snapshot(store);
}
async function postAsk(c, s, ask) {
  const store = load();
  edit(store, { asks: {} }, { asks: { [c.me]: ask } });
  await syncCrdt(nostrOf(c.relay, inbox(s)) ?? wholeIo(c.relay, inbox(s).id), inbox(s), store);
}
async function sendRequest(c, req, s = space(c.code)) {
  const store = load();
  edit(store, { requests: {} }, { requests: { [req.id]: req } });
  await syncCrdt(nostrOf(c.relay, inbox(s)) ?? wholeIo(c.relay, inbox(s).id), inbox(s), store);
}
async function close(c, s = space(c.code), next) {
  const to = next && Object.fromEntries(Object.entries(next.members).filter(([k]) => k !== c.me).map(([k, m]) => [k, seal(dh(c.key, m.key), next.owner ? `${next.code}
${next.owner}
${JSON.stringify(next.members)}` : next.code)]));
  for (let tries = 0; tries < 4; tries++) {
    const n = nostrOf(c.relay, s), got = n ? await n.get() : await fetch5(url(c.relay, s.id)).then((r) => r.json());
    const blob = seal(s.key, envelope(c, s, { closed: true, ...to && { next: to } }, got.rev + 1), s.id, got.rev + 1);
    if (n) {
      if (await n.put(got.rev, blob)) return;
      continue;
    }
    const put = await fetch5(url(c.relay, s.id), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev: got.rev, blob }) });
    if (put.ok) return;
    if (put.status !== 409) throw new Error(`Sync relay said ${put.status}`);
  }
  throw new Error("Sync kept colliding: try again");
}
var demoted = (m, keep2) => Object.fromEntries(Object.entries(m ?? {}).map(([k, v]) => [k, k !== keep2 && v.role === "owner" ? { ...v, role: "editor" } : v]));
async function handOver(c, part, to) {
  if (!can(c.role, "manage")) throw new UserError("Only the owner can hand this share over");
  const next = part.members?.[to];
  if (!next || to === c.me) throw new UserError("Pick another person who is on this share");
  const code = newCode(), members = { ...part.members, [c.me]: { ...part.members?.[c.me], role: "editor", key: keyOf(c.key) } };
  await close(c, void 0, { code, members, owner: next.key });
  return { ...c, code, owner: next.key, role: "editor" };
}
async function rotate(c, part, without2) {
  if (!can(c.role, "manage")) throw new Error("Only the owner can remove people");
  const share = { ...c, code: newCode() }, members = without2.reduce((m, k) => left(m, k), part.members ?? {});
  const { asks: _, ...base } = await syncShare(share, {}, { ...part, members });
  await close(c, void 0, { code: share.code, members });
  return { share, base };
}
var rowRole = (r, key) => key === r.owner ? "owner" : r.roles[key] ?? r.default ?? "editor";
var rowCan = (r, key, act) => {
  const x = rowRole(r, key);
  return act === "delete" ? x === "owner" : x === "owner" || x === "editor";
};
function guardRows(before, after, rules, by, at = Date.now()) {
  const rows2 = Object.fromEntries(Object.entries(after).map(([t, v]) => [t, { ...v }])), conflicts2 = [];
  for (const r of rules) {
    const was = before[r.table]?.[r.row], now = after[r.table]?.[r.row];
    if (JSON.stringify(was) === JSON.stringify(now)) continue;
    const gone3 = now === void 0;
    if (rowCan(r, by, gone3 ? "delete" : "edit")) continue;
    if (was === void 0) delete (rows2[r.table] ??= {})[r.row];
    else (rows2[r.table] ??= {})[r.row] = was;
    conflicts2.push({ app: r.app, path: `${r.table}/${r.row}`, other: gone3 ? null : now, at, by, ...gone3 && { gone: true }, keep: was ?? null, keepGone: was === void 0 });
  }
  return { rows: rows2, conflicts: conflicts2 };
}
var rowsOf = (d) => Object.fromEntries(Object.entries(d ?? {}).flatMap(([t, v]) => Array.isArray(v) && v.every((x) => x && typeof x === "object" && "id" in x) ? [[t, Object.fromEntries(v.map((x) => [String(x.id), x]))]] : []));
var rowsBack = (d, rows2, was) => Object.fromEntries(Object.entries(d).map(([t, v]) => {
  if (!rows2[t] || !Array.isArray(v)) return [t, v];
  const have = new Set(v.map((x) => String(x.id))), keep2 = v.map((x) => rows2[t][String(x.id)] ?? x).filter((x) => rows2[t][String(x.id)] !== void 0);
  return [t, [...keep2, ...Object.keys(rows2[t]).filter((k) => !have.has(k) && was[t]?.[k] !== void 0).map((k) => rows2[t][k])]];
}));
function enforce(c, base, mine) {
  const rules = (mine.rules ?? base.rules)?.filter((r) => r.app === c.app), d = mine.data?.[c.app];
  if (!rules?.length || !d || typeof d !== "object") return { mine, conflicts: [] };
  const was = rowsOf(base.data?.[c.app]), { rows: rows2, conflicts: conflicts2 } = guardRows(was, rowsOf(d), rules, c.me);
  return { mine: { ...mine, data: { ...mine.data, [c.app]: rowsBack(d, rows2, was) } }, conflicts: conflicts2 };
}
export {
  blobs_exports as blobs,
  crdt_exports as crdt,
  devicekeys_exports as devicekeys,
  folder_exports as folder,
  live_exports as live,
  nearby_exports as nearby,
  shared_exports as shared,
  shortcode_exports as shortcode,
  sync_exports as sync
};
