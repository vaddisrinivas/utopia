// Anki .apkg → flashcard rows. An .apkg is a zip with the collection (a SQLite file: notes, cards, decks, note types) and the media files.
// Each card is a row (question, answer, deck, labels) with its schedule as FSRS fields (state, due, stability, difficulty, reps, lapses, scheduled_days, last_review), so `fsrs()` carries on where Anki stopped. The note's own fields and the card's own columns stay in `$raw`.
// Size: only the entries read are unzipped, the SQLite file is read in place (sqlite.ts), media is attached only for the files a note names.
import { unzipSync } from "fflate";
import { b64 } from "@utopia/util/bytes";
import type { ImportRow } from "./formats";
import { SqliteFile, type Cell } from "./sqlite";
import { asObj as obj, asText as str } from "@utopia/util/obj";

type Json = Record<string, unknown>;
const arr = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const DAY = 86_400_000;
const MAX_COLLECTION = 1024 * 1024 * 1024; export const MAX_MEDIA = 100 * 1024 * 1024;
/** HTML's Latin-1 names, in code order from U+00A0: fast-xml-parser's `htmlEntities` leaves the accented letters out. */
export const LATIN1 = "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml".split(" ").map((n, i) => [n, String.fromCharCode(160 + i)] as const);
const ENT: Record<string, string> = { ...Object.fromEntries(LATIN1), nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", euro: "€", trade: "™" };

/** Anki's HTML as plain text with the marks Markdown has: line breaks, bold, italic, images. */
export function ankiText(html: string): string {
  return html
    .replace(/\[sound:([^\]]+)\]/g, "")
    .replace(/<img[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi, "![]($1)")
    .replace(/<br\s*\/?>|<\/(?:div|p|li|tr)>/gi, "\n")
    .replace(/<(?:b|strong)>([\s\S]*?)<\/(?:b|strong)>/gi, "**$1**")
    .replace(/<(?:i|em)>([\s\S]*?)<\/(?:i|em)>/gi, "*$1*")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#?\w+);/g, (m, e: string) => ENT[e] ?? (/^#(\d+|x[\da-f]+)$/i.test(e) && Number(e.slice(1).replace(/^x/i, "0x")) <= 0x10ffff ? String.fromCodePoint(Number(e.slice(1).replace(/^x/i, "0x"))) : m))
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
const media = (html: string) => [...html.matchAll(/\[sound:([^\]]+)\]|<img[^>]*\bsrc=["']([^"']+)["']/gi)].map((m) => m[1] ?? m[2]);

/** Anki's card columns as FSRS fields. `crt` is the collection's creation time (seconds): review cards are due in days after it, learning cards (suspended or buried too) at an epoch second. New cards carry only their state, which is what ts-fsrs reads as new. */
function fsrsOf(c: { type: number; queue: number; due: number; ivl: number; factor: number; reps: number; lapses: number }, crt: number): Json {
  if (c.type === 0) return { state: 0, reps: 0, lapses: 0 };
  const due = c.due > 1e9 ? c.due * 1000 : (crt + c.due * 86400) * 1000, ivl = Math.max(c.ivl, 0), ease = c.factor ? c.factor / 1000 : 2.5;
  const out: Json = {
    state: c.type, due: new Date(due).toISOString(), stability: Math.max(ivl, 1), reps: c.reps, lapses: c.lapses, scheduled_days: ivl, elapsed_days: 0, learning_steps: 0,
    difficulty: Math.round(Math.min(10, Math.max(1, 10 - ((ease - 1.3) * 9) / 2.2)) * 100) / 100, // ease 1.3 is the hardest, 3.5 the easiest
  };
  if (c.type === 2 && ivl) out.last_review = new Date(due - ivl * DAY).toISOString();
  return out;
}

const REF = /\{\{\s*(?:[\w-]+:)*([^}:]+?)\s*\}\}/g;
/** The fields a template shows, in order, without the special ones (FrontSide, Tags, Deck…). */
const shown = (tmpl: string, names: string[]) => [...tmpl.matchAll(REF)].map((m) => m[1]).filter((n) => names.includes(n));
const cloze = (text: string, n: number, reveal: boolean) => text.replace(/\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g, (_, i: string, a: string, h?: string) => (reveal || Number(i) !== n ? a : `[${h ?? "..."}]`));

/** A card's question and answer, as Anki's HTML: every field its front shows, and every other one its back does. */
function sides(model: Json, ord: number, values: string[]): [string, string] {
  const fields = arr(model.flds).map((f) => str(f.name)), tmpl = arr(model.tmpls)[model.type === 1 ? 0 : ord] ?? {}, t = values[0] ?? "";
  const show = (l: string[]) => l.map((n) => values[fields.indexOf(n)] ?? "").filter(Boolean).join("<br>"), back = [...new Set(shown(str(tmpl.afmt), fields))];
  if (model.type === 1) return [cloze(t, ord + 1, false), [cloze(t, ord + 1, true), show([...new Set([fields[1] ?? "", ...back])].filter((n) => n !== fields[0]))].filter(Boolean).join("<br>")];
  const front = [...new Set(shown(str(tmpl.qfmt).replace(/\{\{\s*type:[^}]*\}\}/g, ""), fields))], qs = front.length ? front : [fields[ord === 1 ? 1 : 0] ?? ""], rest = back.filter((n) => !qs.includes(n)); // {{type:Back}} on the front is a box to type in, not the answer
  return [show(qs), show(rest.length ? rest : [fields.find((n) => !qs.includes(n)) ?? ""])];
}

/** Reads an .apkg's bytes: one row per card. A card that can't be read is left out and listed in `skipped`. */
export function parseApkg(zip: Uint8Array): ImportRow[] & { skipped?: { title: string }[] } {
  const names: string[] = [], sizes = new Map<string, number>();
  unzipSync(zip, { filter: (f) => (names.push(f.name), sizes.set(f.name, f.originalSize), false) });
  const wanted = ["collection.anki21", "collection.anki2"].find((n) => names.includes(n));
  if (!wanted) throw new Error(names.includes("collection.anki21b") ? "This Anki file uses the newest format. In Anki, export again with “Support older Anki versions” ticked." : "Not an Anki package: no collection inside");
  if ((sizes.get(wanted) ?? 0) > MAX_COLLECTION) throw new Error("This Anki collection is too large to read");
  const files = unzipSync(zip, { filter: (f) => f.name === wanted || f.name === "media" });
  const db = new SqliteFile(files[wanted]);
  const col = [...db.table("col", true)][0];
  if (!col) throw new Error("Not an Anki package: no collection inside");
  const crt = Number(col[1]), models = obj(JSON.parse(str(col[9]))), decks = obj(JSON.parse(str(col[10])));
  const notes = new Map<number, Cell[]>();
  for (const n of db.table("notes", true)) notes.set(Number(n[0]), n);
  if (notes.size === 1 && [...notes.values()][0][6] && /Please update to the latest Anki/i.test(str([...notes.values()][0][6]))) throw new Error("This Anki file uses the newest format. In Anki, export again with “Support older Anki versions” ticked.");
  const names2 = files.media ? obj(JSON.parse(new TextDecoder().decode(files.media))) : {}, entryOf = new Map(Object.entries(names2).map(([k, v]) => [str(v), k]));
  const want = new Set<string>();
  const rows: ImportRow[] = [], skipped: { title: string }[] = [];
  for (const c of db.table("cards", true)) {
    const [id, nid, did, ord, , , type, queue, due, ivl, factor, reps, lapses] = c.map((v) => (typeof v === "number" ? v : 0));
    const note = notes.get(nid);
    try {
      if (!note) throw new Error();
      const model = obj(models[str(note[2])]), fields = arr(model.flds).map((f) => str(f.name)), values = str(note[6]).split("\x1f");
      const [q, a] = sides(model, ord, values);
      const all = values.join("\n"), used = media(all);
      used.forEach((m) => want.add(m));
      const deck = str(obj(decks[String(did)]).name);
      const guid = str(note[1]);
      const tags = str(note[5]).split(/\s+/).filter(Boolean);
      rows.push({
        externalId: `${guid}-${ord}`, question: ankiText(q), answer: ankiText(a), ...(deck ? { deck } : {}), ...(tags.length ? { labels: tags } : {}),
        ...fsrsOf({ type, queue, due, ivl, factor, reps, lapses }, crt),
        ...(used.length ? { files: used } : {}),
        $raw: { card: { id, nid, did, ord, type, queue, due, ivl, factor, reps, lapses }, note: { id: nid, guid, model: str(model.name), fields: Object.fromEntries(fields.map((f, i) => [f, values[i] ?? ""])) } },
      });
    } catch { skipped.push({ title: str(note?.[6]).split("\x1f")[0].slice(0, 40) || String(id) }); }
  }
  // media: attach the bytes of the files the notes name (one more pass over the zip, reading only those entries)
  const entries = new Set([...want].map((m) => entryOf.get(m)).filter((x): x is string => !!x));
  let budget = MAX_MEDIA;
  const got = entries.size ? unzipSync(zip, { filter: (f) => entries.has(f.name) && f.originalSize <= budget && ((budget -= f.originalSize), true) }) : {};
  const attach = (m: string) => { const e = entryOf.get(m), bytes = e ? got[e] : undefined; return bytes ? { name: m, size: bytes.length, data: b64(bytes) } : { name: m, missing: true }; };
  for (const r of rows) if (Array.isArray(r.files)) r.files = (r.files as string[]).map(attach);
  return skipped.length ? Object.assign(rows, { skipped }) : rows;
}
