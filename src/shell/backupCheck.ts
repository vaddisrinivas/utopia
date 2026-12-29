import { strFromU8 } from "fflate";
import { comesShutText, look, makeBackup, notIn, preview, rest, type Backup } from "@utopia/device/backup";
import { conclude, passFull, plan, settle, stateOf, type Plan } from "@utopia/device/backups";
import { isSealed } from "@utopia/sync/applock";
import { BLOB_MAX, blobKey, openBytes } from "@utopia/sync/blobs";
import { fileSpaces } from "@utopia/sync/devicesync";
import { fileOf, filesIn } from "@utopia/sync/folder";
import { library } from "@utopia/device/device";
import { tryParse } from "@utopia/util/json";
import { UserError } from "@utopia/util/say";
import { hasCode, kinds, LEFT, limit, type Left } from "./backupFiles";
import { hashOf, pickBig, zipList, type Big } from "./bigFile";
import { t } from "./strings";
import { w } from "./strings/localize";

// Checks a picked backup file, or the ZIP of files beside one (ADR 0186): it is opened and compared in memory, and nothing of it is taken in.
const SHUT = ".sealed", what = (names: string[]) => kinds(notIn({ data: names.map((n) => `media:${n}`) }));

const ours = (n: string) => !!fileOf(`media:${n.replace(SHUT, "")}`);
/** Why the ZIP can't be read: one of Utopia's by the first name in it was cut short, anything else isn't ours. */
async function unread(zip: Big) {
  const h = await zip.read(0, 30), n = strFromU8(await zip.read(30, (h[26] ?? 0) + 256 * (h[27] ?? 0)));
  return ours(n) ? new Cut("This backup file is damaged or cut short") : new UserError("That isn't a Utopia backup");
}
/** The files in the ZIP that don't match the hash in their name or don't open here (`bad`), those of `need` it lacks, and those it says it left out, with why (`left`). A ZIP without a file of Utopia's is refused, and other files in one don't count. One file is read at a time. */
export async function checkFiles(zip: Big, need: string[]) {
  const all = await zipList(zip).catch(async (e) => { passFull(e); throw await unread(zip); }), files = all.filter((f) => ours(f.name));
  if (!files.length) throw new UserError("That isn't a Utopia backup");
  const bad: string[] = [], keys = hasCode() && files.some((f) => f.name.endsWith(SHUT)) ? fileSpaces(library.vaultCode()).map(blobKey) : [];
  for (const f of files) {
    const n = f.name.replace(SHUT, ""), b = f.size <= BLOB_MAX + 1024 ? await f.get().catch(passFull) : null; // as Import: a larger one is none of ours
    const plain = f.name === n ? b : b && keys.reduce<Uint8Array | null>((had, k) => { try { return had ?? openBytes(k, n, b); } catch { return null; } }, null);
    if (!plain || !n.includes(`-${await hashOf(plain)}.`)) bad.push(n);
    await rest();
  }
  const note = await all.find((f) => f.name === LEFT)?.get().catch(passFull), says = note && tryParse<Left | null>(strFromU8(note), null), had = new Set(files.map((f) => f.name.replace(SHUT, "")));
  const left = Object.fromEntries(Object.entries(says ?? {}).filter(([n]) => ours(n) && !had.has(n)));
  return { names: [...had, ...Object.keys(left)], bad, lacks: need.filter((n) => !had.has(n) && !left[n]), left };
}
class Cut extends UserError {}
/** One that passed stays until another passes: a worse copy says nothing about it. */
const noteZip = (zip: NonNullable<Plan["zip"]>) => { const had = plan().zip; if (!zip.wrong || !had?.names || had.wrong) conclude({ zip }); };
/** A new ZIP went out: it waits to be picked, and one that passed counts until then. */
export const zipSaved = () => { const had = plan().zip; conclude({ zip: had?.names && !had.wrong ? { ...had, saved: Date.now() } : { at: Date.now() } }); };
/** What a ZIP left out, of the files in `need`: those damaged on this device apart from the rest. */
const leftText = (left: Left = {}, need = Object.keys(left)) => {
  const all = need.filter((n) => left[n]), hurt = all.filter((n) => left[n] === "damaged"), out = all.filter((n) => left[n] !== "damaged");
  return [out.length && t("backup.filesLeft", { what: what(out), mb: limit() / 2 ** 20 }), hurt.length && w("Damaged on this device: {what}", { what: what(hurt) })].filter(Boolean).join(" ");
};
/** The locked apps a backup can't give back, and those left out of it because their lock is half done. */
const lockText = ({ shut, half }: NonNullable<Plan["out"]>) => {
  const name = (id: string) => library.get(id)?.name ?? id, names = (l: string[]) => l.map(name).join(", ");
  return [shut.length && w("A backup can't open these locked apps: {names}. Set up a sync code, or turn their lock off, before you back up.", { names: names(shut) }), half.length && [t("backup.notIn", { what: names(half) }), ...half.map((id) => w("{name} is locked: unlock it first", { name: name(id) }))].join(" ")].filter(Boolean).join(" ");
};
/** How much a backup has. A locked app's entries can't be counted, so it is named: "0 list items" alone reads as if there was nothing in it. */
export const summaryText = (b: Backup) => { const shut = Object.keys(b.apps).filter((id) => isSealed(b.data[id])); return `${t("backup.summary", preview(b))}${shut.length ? ` · ${w(shut.length === 1 ? "{n} locked app" : "{n} locked apps", { n: shut.length })}: ${shut.map((id) => b.apps[id]!.name).join(", ")}` : ""}`; };
/** What is known of a backup that was opened and compared with nothing. */
const openedText = (b: Backup) => [w("It opens. What is in it wasn't compared: {what}", { what: summaryText(b) }), b.left?.length && w("This Utopia can't open: {names}", { names: b.left.map((l) => l.name).join(", ") }), comesShutText(b), b.unsealed?.length && lockText({ shut: [], half: b.unsealed }), what([...filesIn(b.data)]) && t("backup.notIn", { what: what([...filesIn(b.data)]) })].filter(Boolean).join(". ").replace(/\.\. /g, ". ");

/** Checks what the person picks and says how it is (a full device: that, and nothing is noted); "" when nothing was picked. Only the backup that waited for its check changes what is known of the last one. */
export const checkPicked = () => picked().catch((e) => { passFull(e); throw e; });
async function picked(): Promise<string> {
  const b = await pickBig(["application/json", "application/zip"]);
  if (!b) return "";
  if (strFromU8(await b.read(0, 2)) === "PK") {
    const { names, bad, lacks, left } = await checkFiles(b, plan().need ?? [...filesIn(makeBackup().data)]).catch((e: UserError) => { if (e instanceof Cut) noteZip({ at: Date.now(), names: [], wrong: w(e.template, e.values) }); throw e; });
    const wrong = [bad.length && t("backup.filesBad", { n: bad.length }), lacks.length && t("backup.notIn", { what: what(lacks) })].filter(Boolean).join(". ");
    noteZip({ at: Date.now(), names, left, wrong });
    return wrong || [w("Checked: all {n} files are whole", { n: names.length - Object.keys(left).length }), leftText(left)].filter(Boolean).join(". ");
  }
  const text = strFromU8(await b.read(0, b.size)), at = Number(/"at": ?(\d+)/.exec(text.slice(0, 200))?.[1]); // near its start, also when its end is missing
  const { want } = plan();
  if (at && want?.at === at && want.place === "file") return await settle(text), [w("Checked: this backup opens and nothing was changed here"), backupProof().said].filter(Boolean).join(". "); // one in a folder is checked there: a copy says nothing about it
  if (/"sealed": ?"/.test(text.slice(0, 200)) && !hasCode()) throw new UserError("No key on this device opens this backup, so it can't be checked.");
  return openedText(await look(text));
}

/** For a screen: how the newest backup and the ZIP of its files are, a sentence on it, and the last good one. `state`: none; later (not checked yet); part (files it names are in no ZIP, or a locked app it can't give back); failed; shut (no key here opens it); good. */
export function backupProof() {
  const p = plan(), { last, good, bad, want, zip, out, need = [] } = p, state = stateOf(p), had = new Set(zip?.names), left = leftText(zip?.left as Left, need), lacks = need.filter((n) => !had.has(n));
  const said = {
    none: () => "", shut: () => w("No key on this device opens this backup, so it can't be checked."),
    failed: () => (bad ? w(bad.msg, bad.values) : zip!.wrong!),
    later: () => !last!.verified && want && want.place !== "file" ? w("Not checked yet: that waits for Wi-Fi and for battery saver to be off.") : w("Not checked yet: the file is outside Utopia. Tap Check a backup file and pick it."),
    part: () => [lacks.length && t("backup.notIn", { what: what(lacks) }), out && lockText(out), left].filter(Boolean).join(" "),
    good: () => left,
  }[state]();
  const { at, to, file } = bad ?? last ?? { at: 0, to: "", file: undefined };
  return { state, said, at, to, file, good };
}
