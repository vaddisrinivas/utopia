// PDF passwords on @cantoo/pdf-lib (it opens RC4/AES-128/AES-256 files and writes AES-256, AES-128 or RC4-128).
// What is ours: reading the /Encrypt dictionary for the info tools, and the permission names.
import { UserError } from "@utopia/util/say";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString, type EncryptionAlgorithm, type PDFContext, type PDFObject, type SecurityOptions } from "@cantoo/pdf-lib";

type Method = "None" | "RC4" | "AESV2" | "AESV3";
export type Security = { v: number; r: number; p: number; stm: Method; owner: boolean };
/** A PDF object as plain JS: names → strings, strings → bytes, dicts → objects (references followed). */
export type JS = number | string | boolean | Uint8Array | null | JS[] | { [k: string]: JS };
export function toJS(ctx: PDFContext, o: PDFObject | undefined, depth = 0): JS {
  const v = o instanceof PDFRef ? ctx.lookup(o) : o;
  if (v instanceof PDFNumber) return v.asNumber();
  if (v instanceof PDFName) return v.decodeText();
  if (v instanceof PDFString || v instanceof PDFHexString) return v.asBytes();
  if (v instanceof PDFArray) return depth > 16 ? [] : v.asArray().map((x) => toJS(ctx, x, depth + 1));
  if (v instanceof PDFDict) return depth > 16 ? {} : Object.fromEntries(v.entries().map(([k, x]) => [k.decodeText(), toJS(ctx, x, depth + 1)]));
  return v?.toString() === "true" ? true : v?.toString() === "false" ? false : null;
}

export const PERMS: Record<string, number> = { print: 1 << 2, modify: 1 << 3, copy: 1 << 4, annotate: 1 << 5, forms: 1 << 8, accessibility: 1 << 9, assemble: 1 << 10, "print-high": 1 << 11 };
export const permList = (p: number) => Object.entries(PERMS).map(([k, bit]) => [k, (p & bit) !== 0] as const);
export type Algo = "aes-256" | "aes-128" | "rc4-128";
const ALGO: Record<Algo, EncryptionAlgorithm> = { "aes-256": "AES-256", "aes-128": "AES-128", "rc4-128": "RC4-128" };

export type NewSec = SecurityOptions;
export function newSecurity(userPw: string, ownerPw: string, allowed: string[] = Object.keys(PERMS), algo: Algo = "aes-256"): NewSec {
  const has = (k: string) => allowed.includes(k);
  return {
    userPassword: userPw, ownerPassword: ownerPw || userPw, algorithm: ALGO[algo], allowWeakCryptography: algo.startsWith("rc4"),
    permissions: { printing: has("print-high") ? "highResolution" : has("print") ? "lowResolution" : false, modifying: has("modify"), copying: has("copy"), annotating: has("annotate"), fillingForms: has("forms"), contentAccessibility: has("accessibility"), documentAssembly: has("assemble") },
  };
}
/** Save `doc` encrypted (no object streams, so the output reads in every viewer). */
export async function saveEncrypted(doc: PDFDocument, s: NewSec): Promise<Uint8Array> {
  doc.encrypt(s);
  return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
}

const method = (enc: Record<string, JS>): Method => {
  const v = Number(enc.V) || 0, cf = (enc.CF ?? {}) as Record<string, Record<string, JS>>;
  return v < 4 ? "RC4" : ({ AESV2: "AESV2", AESV3: "AESV3", V2: "RC4" } as const)[String(cf[String(enc.StmF)]?.CFM)] ?? "None";
};
export type Opened = { doc: PDFDocument; sec?: Security; enc?: Record<string, JS> };
/** Load with pdf-lib, decrypting an encrypted file when the password fits. `auth = false` only reads /Encrypt. */
export async function loadPdf(bytes: Uint8Array, password = "", auth = true): Promise<Opened> {
  const raw = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  if (!raw.isEncrypted) return { doc: raw };
  const enc = toJS(raw.context, raw.context.trailerInfo.Encrypt) as Record<string, JS>;
  if (!auth) return { doc: await PDFDocument.create(), enc };
  if (enc.Filter !== "Standard") throw new UserError("Unsupported security handler {a0} (certificate/public-key encryption can't be opened)", { a0: String(enc.Filter ?? "?") });
  const open = (pw: string) => PDFDocument.load(bytes, { password: pw, updateMetadata: false });
  let doc: PDFDocument;
  try { doc = await open(password); } catch { throw new UserError("{m}", { m: password ? "Wrong password" : "This PDF needs a password" }); }  // error-ok: the cause adds nothing for the reader, the fixed sentence is the message
  const p = Number(enc.P) | 0, restricted = (p & (PERMS.print | PERMS.modify | PERMS.copy | PERMS.annotate)) !== (PERMS.print | PERMS.modify | PERMS.copy | PERMS.annotate);
  // The library does not say which password fitted: a non-empty one that opens a file whose empty user password also opens it is the owner; so is any unrestricted file.
  const owner = !restricted || (!!password && (await open("").then(() => true, () => false)));
  return { doc, sec: { v: Number(enc.V) || 0, r: Number(enc.R) || 0, p, stm: method(enc), owner }, enc };
}
