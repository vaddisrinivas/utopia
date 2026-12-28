import { SOURCES } from "@utopia/import";
import { bare, markOf } from "@utopia/runtime/formats/csv";
/** What a file says about where it came from: the first pattern its start has. A ZIP is told by the names in it (SEES). Nothing fits: the person says. */
const TELLS: [id: string, sign: RegExp][] = [
  ["vcard", /^BEGIN:VCARD/i], ["ical", /^BEGIN:VCALENDAR/i], ["gpx", /<gpx[\s>]/], ["enex", /<en-export/], ["tcx", /<TrainingCenterDatabase/], ["recipe", /"@type"\s*:\s*\[?\s*"Recipe"/],
  ["keep", /^[[{][^]*"(userEditedTimestampUsec|createdTimestampUsec)"/], ["trello", /^\{[^]*"idBoard"/], ["things", /^things:|^[[{][^]*"type"\s*:\s*"(to-do|project)"/],
  ["linear", /^[[{][^]*"identifier"\s*:\s*"[A-Z][A-Z0-9]*-\d+"/], ["todoist", /^"?TYPE"?,"?CONTENT\b|^[[{][^]*"(day_order|child_order|added_at|is_deleted)"/i], ["ticktick", /^"?(Folder Name|List Name)"?,|\n"?(Folder Name|List Name)"?,/],
  ["ynab", /^[^\n]*\bPayee\b[^\n]*\b(Outflow|Memo)\b/], ["goodreads", /^"?Book Id\b/], ["letterboxd", /^[^\n]*Letterboxd URI/], ["anki", /^#(separator|html|notetype|deck):/], ["markdown", /^---\r?\n/], ["notion", /^#{1,3} /],
];
const SEES: typeof TELLS = [["apkg", /collection\.anki2/], ["keep", /Takeout\/[^]{0,40}Keep|\/Keep\//], ["notion", /[0-9a-f]{32}(_all)?\.(md|csv)|Part-\d+\.zip/i], ["zip", /\.(md|csv)/i]]; // Notion puts its ids in the names; a ZIP without them may be from anywhere
/** A table by its first two lines: as many cells in both, and no space after the mark, as a sentence has. */
// error-ok: tells a table from a sentence, no error is worded here
const table = (text: string) => { const [a, b = ""] = bare(text).split(/\r?\n/), m = markOf(text), n = a.split(m).length; return n > 1 && n === b.split(m).length && !/[,;] |^[[{<]/.test(a); };
/** The id of the source a picked file is from, or nothing. Only its start is read, and of a ZIP its end too, where it lists its files. */
export function sourceOf(b: Uint8Array, name = ""): string | undefined {
  const latin = (x: Uint8Array) => Array.from(x, (c) => String.fromCharCode(c)).join("");
  if (b[0] === 0x50 && b[1] === 0x4b) { const names = latin(b.slice(0, 4096)) + latin(b.slice(-65536)), id = SEES.find(([, sign]) => sign.test(names))?.[0]; return SOURCES.find((x) => x.id === id)?.bytes && id; }
  if (latin(b.slice(8, 12)) === ".FIT") return "fit";
  const text = new TextDecoder().decode(b.slice(0, 200_000)).replace(/^\uFEFF/, "").trimStart();
  return text.includes("\0") ? undefined : TELLS.find(([, sign]) => sign.test(text))?.[0] ?? (/\.(csv|tsv)$/i.test(name) || table(text) ? "csv" : undefined);
}
