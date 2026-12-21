// Packs: several apps got at once (packs/<id>.pack.json), filed in one home folder, with Workflows rules that arrive switched off.
// Pure, so scripts/publish.mts can check packs too.
import { parseTarget } from "@utopia/runtime/connector";
import { isExtensionKey } from "@utopia/runtime/authoring";
import type { Flow } from "@utopia/runner/flows";

/** A pack. `rules` are Workflows rules (flows.ts Flow). A pack grants nothing: each app still asks for itself, and each rule waits for you. */
export type Pack = { id: string; name: string; icon: string; description: string; apps: string[]; folder: string; rules: Flow[]; ext?: Record<string, unknown> };
/** `ext`: the pack's own keys (x-<vendor>-… or reverse-DNS names, see isExtensionKey) are kept as written, never warned about. */
const ID = /^[a-z0-9][a-z0-9-]*$/, LIST = /^[a-z0-9][a-z0-9-]*\/[A-Za-z0-9_]+$/;
const KEYS = ["id", "name", "icon", "description", "apps", "folder", "rules"], RULE_KEYS = ["id", "name", "when", "on", "field", "is", "every", "at", "days", "below", "above", "charging", "lat", "lng", "radius", "then", "set", "run", "item", "text", "enabled"];
const ON = ["added", "changed", "removed"];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const said = (v: unknown) => typeof v === "string" && v.trim() !== "";
/** The apps a rule needs: where it reads, the app it runs and, unless it notifies or speaks, where it adds. */
export const ruleApps = (r: Flow) => [r.on, r.then, r.run].flatMap((x) => (x?.startsWith("connector:") ? (x.slice(10).split("/")[0].includes(".") ? [x.slice(10).split(".")[0]] : []) : x && x.includes("/") ? [x.split("/")[0]] : []));

/**
 * Reads a pack file (`id` from its file name). Throws every reason it can't be used, in plain words. Keys this Utopia doesn't know
 * are warnings and left out, so a newer pack still works here.
 */
export function parsePack(input: unknown, id?: string): { pack: Pack; warnings: string[] } {
  if (!isObj(input)) throw new Error("A pack must be a JSON object");
  const x = input, bad: string[] = [], warnings: string[] = [], pid = id ?? x.id;
  if (typeof pid !== "string" || !ID.test(pid)) bad.push(`The pack's id ${JSON.stringify(pid ?? "")} must be lowercase letters, digits and dashes`);
  if (!said(x.name)) bad.push("The pack needs a name");
  if (!said(x.icon)) bad.push("The pack needs an icon (a name of the icon set)");
  if (typeof x.description !== "string") bad.push("The pack needs a description");
  if (!said(x.folder)) bad.push("The pack needs a folder name");
  else if (Array.from((x.folder as string).trim()).length > 40) bad.push("The folder name is longer than 40 characters");
  const apps = Array.isArray(x.apps) ? x.apps : [];
  if (!apps.length) bad.push("The pack needs a list of app ids in apps");
  apps.forEach((a) => (typeof a === "string" && ID.test(a)) || bad.push(`apps: ${JSON.stringify(a)} isn't an app id`));
  if (new Set(apps).size < apps.length) warnings.push("apps: an app is listed twice; it's got once");
  const rules = x.rules === undefined ? [] : Array.isArray(x.rules) ? x.rules : (bad.push("rules must be a list"), []), ids = new Set<string>();
  const out = rules.flatMap((r, i): Flow[] => {
    const at = `Rule ${i + 1}`, n = bad.length;
    if (!isObj(r)) return (bad.push(`${at} must be an object`), []);
    // a rule on a list needs `on`; one on time, battery, network… doesn't. One that only sets or runs needs no `then`.
    if ((r.on !== undefined || r.when === undefined || ON.includes(r.when as string)) && (typeof r.on !== "string" || !LIST.test(r.on))) bad.push(`${at}: on must name an app's list, like "tasks/items"`);
    if ((r.then !== undefined || (r.set === undefined && r.run === undefined)) && (typeof r.then !== "string" || !(LIST.test(r.then) || r.then === "notify" || r.then === "speak" || parseTarget(r.then)))) bad.push(`${at}: then must be an app's list, "notify", "speak" or "connector:<account>/<op>"`);
    if (r.run !== undefined && (typeof r.run !== "string" || !LIST.test(r.run))) bad.push(`${at}: run must name an app's action, like "tasks/clearDone"`);
    for (const k of ["item", "set"]) if (r[k] !== undefined && !(isObj(r[k]) && Object.values(r[k]).every((v) => typeof v === "string"))) bad.push(`${at}: ${k} must map field names to text`);
    for (const k of ["id", "name", "text", "when", "field", "is", "every", "at"]) if (r[k] !== undefined && typeof r[k] !== "string") bad.push(`${at}: ${k} must be text`);
    if (r.days !== undefined && !(Array.isArray(r.days) && r.days.every((d) => typeof d === "string"))) bad.push(`${at}: days must be a list of days`);
    for (const k of ["below", "above"]) if (r[k] !== undefined && r[k] !== "" && typeof r[k] !== "number") bad.push(`${at}: ${k} must be a number`);
    if (r.charging !== undefined && r.charging !== "" && typeof r.charging !== "boolean") bad.push(`${at}: charging must be true or false`);
    const rid = typeof r.id === "string" && r.id ? r.id : String(i + 1); // names it in Workflows, so getting the pack twice adds it once
    if (ids.has(rid)) bad.push(`${at}: another rule has the id "${rid}"`);
    ids.add(rid);
    if (r.enabled === true) warnings.push(`${at}: rules arrive switched off, whatever enabled says`);
    Object.keys(r).forEach((k) => RULE_KEYS.includes(k) || warnings.push(`${at}: unknown key "${k}" left out`));
    if (bad.length > n) return [];
    const f = Object.fromEntries(RULE_KEYS.filter((k) => k !== "enabled" && r[k] !== undefined).map((k) => [k, r[k]])) as Flow;
    f.id = rid;
    ruleApps(f).forEach((a) => apps.includes(a) || a === "workflows" || warnings.push(`${at} needs ${a}, which isn't in this pack: it's skipped unless you have it`));
    return [f];
  });
  Object.keys(x).forEach((k) => KEYS.includes(k) || isExtensionKey(k) || warnings.push(`unknown key "${k}" left out (a newer Utopia may use it)`));
  if (bad.length) throw new Error(bad.join("\n"));
  return { pack: { id: pid as string, name: (x.name as string).trim(), icon: (x.icon as string).trim(), description: x.description as string, apps: [...new Set(apps as string[])], folder: (x.folder as string).trim(), rules: out, ...(Object.keys(x).some(isExtensionKey) ? { ext: Object.fromEntries(Object.entries(x).filter(([k]) => isExtensionKey(k))) } : {}) }, warnings };
}

/**
 * The packs a catalog publishes: each file checked, apps the catalog lacks reported and skipped (with the rules that need them),
 * a pack left with no apps left out. `files` are [file name, text]; `have` the catalog's app ids.
 */
export function catalogPacks(files: [string, string][], have: Set<string>): { packs: Pack[]; notes: string[] } {
  const packs: Pack[] = [], notes: string[] = [];
  for (const [file, text] of files) {
    try {
      const { pack, warnings } = parsePack(JSON.parse(text), file.replace(/\.pack\.json$/, ""));
      warnings.forEach((w) => notes.push(`${file}: ${w}`));
      const missing = pack.apps.filter((a) => !have.has(a)), apps = pack.apps.filter((a) => have.has(a));
      if (missing.length) notes.push(`${file}: skipped ${missing.join(", ")}: not in the catalog`);
      if (!apps.length) { notes.push(`${file}: left out: none of its apps are in the catalog`); continue; }
      const rules = pack.rules.filter((r) => ruleApps(r).every((a) => have.has(a)));
      if (rules.length < pack.rules.length) notes.push(`${file}: skipped ${pack.rules.length - rules.length} rule(s) whose apps aren't in the catalog`);
      packs.push({ ...pack, apps, rules });
    } catch (e) {
      notes.push(`${file}: left out: ${(e as Error).message.replace(/\n/g, "; ")}`);
    }
  }
  return { packs, notes };
}
