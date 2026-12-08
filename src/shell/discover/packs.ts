import { Platform } from "react-native";
import { library, type Listing } from "../../utopia/device";
import type { Flow } from "../../utopia/flows";
import { folderOf, folders, moveTo, newFolder } from "../../utopia/home";
import { initialData } from "../../utopia/package";
import { parsePack, ruleApps, type Pack } from "../../utopia/pack";
import { details } from "./fetch";

declare const require: { context(dir: string, deep: boolean, re: RegExp): { keys(): string[]; (k: string): unknown } };
const BASE = process.env.EXPO_BASE_URL ?? "";
/** Where pack rules live. */
export const WORKFLOWS = "workflows";
/** On the web the catalog's packs.json (publish.mts checked it against the index); on a phone the packs/ files shipped in the binary. */
const raw = async (): Promise<[unknown, string?][]> => {
  if (Platform.OS === "web") return ((await (await fetch(`${BASE}/catalog/packs.json`)).json())?.packs ?? []).map((p: unknown) => [p]);
  const ctx = require.context("../../../packs", false, /\.pack\.json$/);
  return ctx.keys().map((k) => [ctx(k), k.replace(/^.*\/|\.pack\.json$/g, "")]);
};
let list: Promise<Pack[]> | undefined;
/** The packs Discover offers. One that doesn't read is left out; none at all is an empty row, never an error. */
export const packs = () => (list ??= raw().catch(() => []).then((ps) => ps.flatMap(([p, id]) => { try { return [parsePack(p, id).pack]; } catch { return []; } })));

const key = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();
/** Your folder with the pack's folder name, if you have one: getting a pack again (or another pack naming it) files into it. */
export const folderFor = (k: Pack) => folders().find((f) => key(f.name) === key(k.folder));

/** What getting a pack did: ids got now, ids you had, things skipped (in words), rules added. */
export type Got = { pack: Pack; got: string[]; had: string[]; skipped: string[]; rules: number; folder?: string };
const why = (e: unknown) => String((e as Error)?.message ?? e).split("\n")[0].replace(/\.$/, "");

/**
 * Gets a pack: each app the way one Get does (its full file, checked against its listing, the publisher pin), files the pack's apps
 * in its folder (yours of that name if you have one), and adds its rules to Workflows switched off (Workflows too, if you lack it).
 * Grants nothing: each app asks for what it needs when you first open it, and a rule runs only once you turn it on and allow its
 * apps in Your data. Apps you have stay as they are. Getting it again files and adds nothing twice.
 */
export async function getPack(k: Pack, listings: Listing[]): Promise<Got> {
  const by = new Map(listings.map((p) => [p.utopia.id, p])), name = (id: string) => library.get(id)?.name ?? by.get(id)?.name ?? id;
  const want = [...k.apps, ...(k.rules.length && !k.apps.includes(WORKFLOWS) ? [WORKFLOWS] : [])], g: Got = { pack: k, got: [], had: [], skipped: [], rules: 0 };
  // downloads at once, installs one by one: a refused file skips that app, not the pack
  const files = await Promise.allSettled(want.map((id) => (library.get(id) ? Promise.resolve(null) : by.has(id) ? details(by.get(id)!) : Promise.reject(new Error("it isn't in Discover")))));
  want.forEach((id, i) => {
    const f = files[i];
    if (library.get(id)) return void (k.apps.includes(id) && g.had.push(id));
    try {
      if (f.status === "rejected") throw f.reason;
      library.install(f.value!);
      g.got.push(id);
    } catch (e) {
      const w = by.has(id) ? `couldn't get it: ${why(e)}` : "it isn't in Discover";
      g.skipped.push(id === WORKFLOWS && !k.apps.includes(id) ? `its rules (they live in Workflows: ${w})` : `${name(id)} (${w})`);
    }
  });
  const mine = folderFor(k), filed = k.apps.filter((id) => library.get(id) && [undefined, mine?.id].includes(folderOf(id)?.id)); // an app you already filed stays in your folder
  if (filed.length) g.folder = mine ? (filed.forEach((id) => mine.apps.includes(id) || moveTo(id, mine.id)), mine.name) : (newFolder(k.folder, ...filed), k.folder);
  const wf = library.get(WORKFLOWS);
  if (wf && k.rules.length) {
    const d = library.data(WORKFLOWS) ?? initialData(wf), have = ((d.flows ?? []) as Flow[]).filter(Boolean), ids = new Set(have.map((f) => f.id));
    const add = k.rules.flatMap((r): Flow[] => {
      const id = `pack:${k.id}:${r.id}`, gone = ruleApps(r).find((a) => !library.get(a));
      if (ids.has(id)) return [];
      if (gone) return (g.skipped.push(`the rule "${r.name || r.id}" (it needs ${name(gone)})`), []);
      return [{ ...r, id, enabled: false }];
    });
    if (add.length) library.save(WORKFLOWS, { ...d, flows: [...have, ...add] });
    g.rules = add.length;
  }
  return g;
}

/** A rule in words, for the pack's sheet. */
export const ruleText = (r: Flow, name: (id: string) => string) => {
  const [from, to] = [r.on, r.then].map((x) => name(String(x ?? "").split("/")[0]));
  return `${r.name ? `${r.name}: ` : ""}when ${from} gets a new item, ${r.then === "notify" ? "notify you" : r.then === "speak" ? "read it aloud" : `add one to ${to}`}`;
};

const n = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
/** What to say after: `done` for a toast, `problem` for a Banner that stays until you've read it. */
export function told(g: Got): { done?: string; problem?: string } {
  const apps = g.got.filter((id) => g.pack.apps.includes(id)).length + g.had.length;
  const done = apps ? `${g.got.length || g.rules ? "Got" : "You already have"} ${g.pack.name}: ${n(apps, "app")}${g.folder ? ` in ${g.folder}` : ""}${g.rules ? `, ${n(g.rules, "rule")} in Workflows, off until you turn ${g.rules === 1 ? "it" : "them"} on` : ""}` : undefined;
  const problem = g.skipped.length ? `${apps ? "Skipped" : `Couldn't get ${g.pack.name}`}: ${g.skipped.join("; ")}.` : undefined;
  return { done, problem };
}
