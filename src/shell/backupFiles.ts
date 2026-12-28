import { strFromU8, strToU8 } from "fflate";
import { makeBackup, notIn, parseBackup, shutIn, type Backup } from "@utopia/device/backup";
import { library, raw } from "@utopia/device/device";
import { kept, taken } from "@utopia/device/mediaStore";
import { isLocked, isSealed } from "@utopia/sync/applock";
import { BLOB_MAX, blobKey, openBytes, sealBytes } from "@utopia/sync/blobs";
import { fileSpaces } from "@utopia/sync/devicesync";
import { sendFile } from "@utopia/sync/files";
import { fileOf, filesIn } from "@utopia/sync/folder";
import { localDay } from "@utopia/util/date";
import { asFull } from "@utopia/net/failed";
import { secret } from "@utopia/net/secrets";
import { tryParse } from "@utopia/util/json";
import { isWeb } from "@utopia/util/platform";
import { UserError } from "@utopia/util/say";
import { sleep } from "@utopia/util/time";
import { toast } from "@utopia/util/toast";
import { hashOf, pickBig, writer, zipList, zipTo, type Big, type Writer } from "./bigFile";
import { t } from "./strings";
import { w } from "./strings/localize";

// The files a backup only names (photos, recordings, attachments, 3D models), in a ZIP beside it (ADR 0180).
/** The most that goes in, in bytes: less on a phone, where sealing is slow. */
export const limit = () => (!isWeb() || /Mobi|Android/.test(globalThis.navigator?.userAgent ?? "") ? 50 : 200) * 2 ** 20;
/** A sync code is here already: asking for the keys makes one. */
export const hasCode = () => !!tryParse<{ code?: string } | null>(secret("sync"), null)?.code;
/** The entry of the ZIP that says what stayed out and why, by file name; only there when something did. */
export const LEFT = "left-out.json"; export type Left = Record<string, "locked" | "gone" | "damaged" | "large">;
type Named = Pick<Backup, "apps" | "data" | "locks" | "unsealed">;
const SHUT = ".sealed", keys = () => fileSpaces(library.vaultCode()).map(blobKey);
const refs = (names: string[]) => ({ data: names.map((n) => `media:${n}`) });
/** "2 pictures, 1 recording" */
export const kinds = (n: ReturnType<typeof notIn>) => (Object.keys(n) as (keyof typeof n)[]).filter((k) => n[k]).map((k) => t(`backup.${k}`, { n: n[k] })).join(", ");

/** The files `b` names that are here, smallest first; the others in `left`. `hide`: those a locked app names. */
async function filesOf(b: Named, left: Left) {
  const ids = Object.keys(b.data), of = (l: string[]) => filesIn(l.map((id) => b.data[id])), here: { f: string; size: number }[] = [];
  const never = new Set([...of(shutIn(b)), ...filesIn((b.unsealed ?? []).map(raw))]);
  for (const f of of(ids)) { const size = never.has(f) ? null : await kept.size(f).catch(() => null); if (size === null) left[f] = never.has(f) ? "locked" : "gone"; else here.push({ f, size }); }
  return { here: here.sort((x, y) => x.size - y.size), hide: of(ids.filter((id) => isSealed(b.data[id]) || isLocked(id))) };
}
/** The file's bytes, or null when it is damaged here: it could not be taken back. */
const whole = async (f: string) => { const b = (await kept.get(f).catch(() => null))?.bytes; return b && f.includes(`-${await hashOf(b)}.`) ? b : null; };
/** The ZIP and the names left out of it: over the limit (the smallest go first), not on this device, or in a locked app the backup can't give back. What a locked app names goes in sealed, or not at all. One file at a time, with a rest between two. */
export async function packFiles(b: Named = makeBackup(), seal = false, max = limit(), name = "utopia-backup-files.zip") {
  const left: Left = {}, { here, hide } = await filesOf(b, left);
  let room = max, n = 0, key: Uint8Array | undefined, to: Writer | undefined, zip: ReturnType<typeof zipTo> | undefined;
  const put = async (f: string, bytes: Uint8Array) => {
    zip ??= zipTo((to = writer(name)));
    if (seal || hide.has(f)) await zip.add(f + SHUT, sealBytes((key ??= keys()[0]), f, bytes)); else await zip.add(f, bytes);
  };
  try {
    for (const { f, size } of here) {
      const bytes = size > room ? null : await whole(f);
      if (!bytes) { left[f] = size > room ? "large" : "damaged"; continue; }
      await put(f, bytes);
      room -= bytes.length; n++;
      await sleep(0);
    }
    const out = Object.keys(left), z = zip as ReturnType<typeof zipTo> | undefined; // set in `put`, which TypeScript doesn't see
    if (out.length) await z?.add(LEFT, strToU8(JSON.stringify(left)));
    return { zip: (await z?.end()) ?? null, n, out };
  } catch (e) { to?.drop(); throw e; }
}
/** Says that it is working and lets the screen draw that: sealing a large file holds the screen for seconds on a slow phone. */
const working = async () => { toast(w("One moment…")); await sleep(150); };
/** Saves the ZIP and says what is in it and what is not, by kind and app. "" when the person closed the sheet. */
export async function saveFiles(seal: boolean): Promise<string> {
  await working();
  const name = `utopia-backup-files-${localDay()}.zip`, { zip, n, out } = await packFiles(makeBackup(), seal, limit(), name), apps = [...new Set(out.map((f) => /^f-(.+)-[0-9a-f]{16}\./.exec(f)![1]))].map((id) => library.get(id)?.name ?? id);
  const left = out.length ? t("backup.filesLeft", { what: `${kinds(notIn(refs(out)))} (${apps.join(", ")})`, mb: limit() / 2 ** 20 }) : "";
  if (!zip) throw new UserError(left);
  if (!(await sendFile(name, zip, "application/zip", "Utopia backup"))) return "";
  return [t("backup.filesSaved", { n }), left].filter(Boolean).join(". ");
}
/** Keeps the files of such a ZIP that this device lacks, each checked against the hash in its name. `bad`: changed, or sealed with a key that isn't here. */
async function takeFiles(zip: Big) {
  const all = (await zipList(zip).catch(() => { throw new UserError("This backup file is damaged or cut short"); })).map((f) => ({ ...f, n: f.name.replace(SHUT, "") })).filter((f) => fileOf(`media:${f.n}`) !== undefined), ks = hasCode() ? keys() : [];
  if (!all.length) throw new UserError("That isn't a Utopia backup");
  let n = 0, bad = 0;
  for (const f of all) {
    const bytes = f.size <= BLOB_MAX + 1024 ? await f.get().catch(() => null) : null, open = (k: Uint8Array) => { try { return openBytes(k, f.n, bytes!); } catch { return null; } };
    const b = !bytes ? null : f.name !== f.n ? ks.reduce<Uint8Array | null>((had, k) => had ?? open(k), null) : f.n.includes(`-${await hashOf(bytes)}.`) ? bytes : null;
    if (!b) { bad++; continue; }
    taken(f.n, 30); // its app may come later
    if (!(await kept.has(f.n))) await kept.put(f.n, b, "").catch((e) => { throw asFull(e); });
    n++;
    await sleep(0);
  }
  return { n, bad };
}
/** The Import button: a backup to look at, or the files beside one, taken at once (`said`: how that went). null when nothing was picked. */
export async function pickEither(): Promise<{ file: Backup } | { said: string } | null> {
  const b = await pickBig(["application/json", "application/zip"]);
  if (!b) return null;
  if (strFromU8(await b.read(0, 2)) !== "PK") return { file: parseBackup(strFromU8(await b.read(0, b.size))) };
  const r = await takeFiles(b);
  return { said: [t("backup.filesBack", { n: r.n }), r.bad && t("backup.filesBad", { n: r.bad })].filter(Boolean).join(". ") };
}
