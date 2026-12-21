import { UserError } from "@utopia/util/say";
import { gunzipSync, inflateSync, unzlibSync } from "fflate";
import PRESENTEncrypt from "cyberchef/src/core/operations/PRESENTEncrypt.mjs";
import PRESENTDecrypt from "cyberchef/src/core/operations/PRESENTDecrypt.mjs";
import MicrosoftScriptDecoder from "cyberchef/src/core/operations/MicrosoftScriptDecoder.mjs";
import Lorenz from "cyberchef/src/core/operations/Lorenz.mjs";
import MultipleBombe from "cyberchef/src/core/operations/MultipleBombe.mjs";
import LS47Encrypt from "cyberchef/src/core/operations/LS47Encrypt.mjs";
import LS47Decrypt from "cyberchef/src/core/operations/LS47Decrypt.mjs";
import * as LS47lib from "cyberchef/src/core/lib/LS47.mjs";
import IndexOfCoincidence from "cyberchef/src/core/operations/IndexOfCoincidence.mjs";
import LuhnChecksum from "cyberchef/src/core/operations/LuhnChecksum.mjs";
import LZNT1Decompress from "cyberchef/src/core/operations/LZNT1Decompress.mjs";
import LZStringCompress from "cyberchef/src/core/operations/LZStringCompress.mjs";
import LZStringDecompress from "cyberchef/src/core/operations/LZStringDecompress.mjs";
import { b64, hex, unb64, unhex, utf8, type Tool } from "./kit";
import { args, chef } from "./cc";
import { dataIn, decode, encode, fmtIn, FORMATS, inBytes, latin1, mk, unlatin1 } from "./chef-g-p-lib";
import { cryptModes, MODES, PADS, type Block } from "./chef-g-p-gost";

// Classical and historical ciphers, small block ciphers, bit operations, checksums, compression and "Magic".

// ---------- PRESENT: CyberChef's cipher as one ECB block, so cryptModes adds CFB/OFB/CTR ----------
export function present(key: Uint8Array): Block {
  if (key.length !== 10 && key.length !== 16) throw new UserError("PRESENT keys are 10 bytes (80-bit) or 16 bytes (128-bit)");
  const blk = (Op: typeof PRESENTEncrypt) => { const op = new Op(), a = args(op, { Key: { string: hex(key), option: "Hex" }, Mode: "ECB", Input: "Hex", Output: "Hex", Padding: "NO" }); return (b: Uint8Array) => unhex(op.run(hex(b), a)); };
  return { size: 8, enc: blk(PRESENTEncrypt), dec: blk(PRESENTDecrypt) };
}

// ---------- Lorenz SZ40/42 (CyberChef; our 12 wheels in χ1-5, ψ1-5, μ61, μ37 order) ----------
const LORENZ_SIZES = [41, 31, 29, 26, 23, 43, 47, 51, 53, 59, 61, 37], WHEELS = ["Χ1", "Χ2", "Χ3", "Χ4", "Χ5", "Ψ1", "Ψ2", "Ψ3", "Ψ4", "Ψ5", "Μ61", "Μ37"];
const runLorenz = async (i: Record<string, unknown>) => {
  const pats = String(i.wheels ?? "").trim() ? String(i.wheels).trim().split(/\s*\n\s*/) : null, starts = String(i.starts).split(/[\s,]+/).map(Number), ita = (t: unknown) => (t === "Plaintext" ? t : "ITA2");
  if ((pats && pats.length !== 12) || starts.length !== 12) throw new UserError("Give 12 start positions and blank or 12 wheel patterns of lengths {a0} using x and .", { a0: LORENZ_SIZES.join(", ") });
  const wheels = WHEELS.flatMap((w, k) => [[`${w} start (1-${LORENZ_SIZES[k]})`, starts[k]], ...(pats ? [[`${w} lugs (${LORENZ_SIZES[k]})`, pats[k]]] : [])]);
  return String(await chef(Lorenz, String(i.input ?? ""), { Model: i.model, "Wheel Pattern": pats ? "Custom" : "KH Pattern", Mode: i.inputType === "Plaintext" ? "Send" : "Receive", "Input Type": ita(i.inputType), "Output Type": ita(i.outputType), "ITA2 Format": "5/8/9", ...Object.fromEntries(wheels) }));
};

// ---------- Multiple Bombe (CyberChef; rotor names looked up in its "German Service Enigma" preset) ----------
const ROTORS = Object.fromEntries((new MultipleBombe().args[0].value[1].value[0] as string).split("\n").map((w, k) => [["I", "II", "III", "IV", "V", "VI", "VII", "VIII"][k], w]));
function bombeAll(cipher: string, crib: string, offset: number, names: string[], refl: string, max: number) {
  const op = new MultipleBombe(), byWiring = Object.fromEntries(names.map((n) => [ROTORS[n]?.split("<")[0], n]));
  const reflector = (op.args[0].value[1].value[2] as string).split("\n")[refl === "C" ? 1 : 0];
  const r = op.run(cipher, args(op, { "Standard Enigmas": "User defined", "Main rotors": names.map((n) => ROTORS[n] ?? n).join("\n"), Reflectors: reflector, Crib: crib, "Crib offset": offset }));
  return r.bombeRuns.flatMap((run: { rotors: string[]; result: string[][] }) => run.result.map(([start, steckers, decrypt]) => `Rotors ${run.rotors.map((w) => byWiring[w]).reverse().join(" ")}, reflector ${refl}, start ${start}, steckers: ${steckers || "(none)"}\n  Preview: ${decrypt.slice(0, 60)}`)).slice(0, max);
}

// ---------- Microsoft Script Encoder (JScript.Encode / VBScript.Encode): CyberChef's decoder, plus the length and checksum it skips ----------
function msDecode(s: string) {
  const m = s.match(/#@~\^([A-Za-z0-9+/]{6})==([\s\S]*?)([A-Za-z0-9+/]{6})==\^#~@/);
  if (!m) throw new UserError("No encoded script block (#@~^…^#~@) found");
  const len = (b: string) => { const x = unb64(b + "=="); return x[0] | (x[1] << 8) | (x[2] << 16) | (x[3] << 24); };
  const out: string = MicrosoftScriptDecoder._decode(m[2].slice(0, len(m[1])));
  let sum = 0;
  for (const ch of out) sum = (sum + ch.charCodeAt(0)) >>> 0;
  return { script: s.replace(m[0], out), checksumOk: sum === len(m[3]) };
}

// ---------- LZString (lz-string via CyberChef; URI-safe and byte output are re-spellings of its Base64 and raw forms) ----------
const LZF = ["Base64", "URI-safe", "UTF-16", "Raw (UTF-16 chars)", "Uint8Array (hex)"];
const lzFmt = (f: string) => (f === "Base64" || f === "URI-safe" ? "Base64" : f === "UTF-16" ? "UTF16" : "default");
export const lzCompress = async (s: string, f: string) => {
  const r = String(await chef(LZStringCompress, s, { "Compression Format": lzFmt(f) }));
  if (f === "URI-safe") return r.replace(/=+$/, "").replace(/\//g, "-");
  return f === "Uint8Array (hex)" ? hex(Uint8Array.from(Array.from(r).flatMap((c) => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 255]))) : r;
};
export const lzDecompress = async (s: string, f: string) => {
  const raw = f === "URI-safe" || f === "Base64" ? s.replace(/-/g, "/").replace(/\s/g, "") : f === "Uint8Array (hex)" ? (() => { const b = decode(s, "Hex"); return String.fromCharCode(...Array.from({ length: b.length >> 1 }, (_, i) => (b[2 * i] << 8) | b[2 * i + 1])); })() : s;
  const r = await chef(LZStringDecompress, raw, { "Compression Format": lzFmt(f) });
  if (raw && (!r || r === "null")) throw new UserError("Not LZString data");
  return String(r);
};

// ---------- Magic ----------
const ENGLISH = [8.2, 1.5, 2.8, 4.3, 12.7, 2.2, 2.0, 6.1, 7.0, 0.15, 0.77, 4.0, 2.4, 6.7, 7.5, 1.9, 0.095, 6.0, 6.3, 9.1, 2.8, 0.98, 2.4, 0.15, 2.0, 0.074];
function score(b: Uint8Array) {
  if (!b.length) return 0;
  let printable = 0; const counts = new Array(26).fill(0); let letters = 0;
  for (const x of b) { if ((x >= 32 && x < 127) || x === 9 || x === 10 || x === 13) printable++; const l = x | 32; if (l >= 97 && l <= 122) (counts[l - 97]++, letters++); }
  let chi = 0; if (letters) for (let i = 0; i < 26; i++) { const e = (ENGLISH[i] / 100) * letters; chi += (counts[i] - e) ** 2 / e; }
  const valid = (() => { try { new TextDecoder("utf-8", { fatal: true }).decode(b); return 1; } catch { return 0.6; } })();
  return (printable / b.length) * valid * (letters ? 1 / (1 + chi / (letters * 4)) : 0.3);
}
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const DECODERS: [string, (s: string, b: Uint8Array) => Uint8Array | null][] = [
  ["From Base64", (s) => (/^[A-Za-z0-9+/\s]+={0,2}\s*$/.test(s) && s.replace(/\s/g, "").length % 4 === 0 && s.trim().length >= 4 && !/^[0-9a-fA-F\s]+$/.test(s) ? unb64(s) : null)],
  ["From Base64url", (s) => (/^[A-Za-z0-9_-]+$/.test(s.trim()) && /[_-]/.test(s) ? unb64(s.trim().replace(/-/g, "+").replace(/_/g, "/")) : null)],
  ["From Hex", (s) => { const t = s.replace(/0x|[\s:,]/gi, ""); return /^[0-9a-fA-F]+$/.test(t) && t.length % 2 === 0 && t.length >= 2 ? decode(t, "Hex") : null; }],
  ["From Base32", (s) => { const t = s.replace(/\s|=+$/g, "").toUpperCase(); if (!/^[A-Z2-7]+$/.test(t) || t.length < 8 || /^[A-Z]+$/.test(t)) return null; const out: number[] = []; let v = 0, n = 0; for (const c of t) { v = (v << 5) | BASE32.indexOf(c); n += 5; if (n >= 8) (out.push((v >> (n - 8)) & 255), (n -= 8)); } return Uint8Array.from(out); }],
  ["From Binary", (s) => { const t = s.replace(/\s/g, ""); return /^[01]+$/.test(t) && t.length % 8 === 0 ? Uint8Array.from(t.match(/.{8}/g)!, (x) => parseInt(x, 2)) : null; }],
  ["From Decimal", (s) => { const p = s.trim().split(/[\s,]+/); return p.length > 1 && p.every((x) => /^\d{1,3}$/.test(x) && +x < 256) ? Uint8Array.from(p.map(Number)) : null; }],
  ["URL Decode", (s) => (/%[0-9a-f]{2}/i.test(s) ? (() => { try { return utf8(decodeURIComponent(s)); } catch { return null; } })() : null)],
  ["ROT13", (s) => (/[a-z]{3}/i.test(s) && !/[^\x20-\x7e\s]/.test(s) ? utf8(s.replace(/[a-z]/gi, (c) => String.fromCharCode(((c.charCodeAt(0) & 31) + 12) % 26 + (c.charCodeAt(0) & 96) + 1))) : null)],
  ["Gunzip", (_, b) => (b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : null)],
  ["Zlib Inflate", (_, b) => (b[0] === 0x78 && [0x01, 0x5e, 0x9c, 0xda].includes(b[1]) ? unzlibSync(b) : null)],
  ["Raw Inflate", (_, b) => (b.length > 4 && score(b) < 0.5 ? (() => { const r = inflateSync(b); return r.length ? r : null; })() : null)],
];
function magic(input: Uint8Array, depth: number) {
  const results: { recipe: string[]; data: Uint8Array; score: number }[] = [{ recipe: [], data: input, score: score(input) }];
  const seen = new Set([hex(input)]);
  let frontier = results.slice();
  for (let d = 0; d < depth; d++) {
    const next: typeof results = [];
    for (const r of frontier) {
      const s = unlatin1(r.data);
      for (const [name, f] of DECODERS) {
        if (name === "ROT13" && r.recipe[r.recipe.length - 1] === "ROT13") continue;
        let out: Uint8Array | null = null;
        try { out = f(s, r.data); } catch { out = null; }
        if (!out || !out.length || seen.has(hex(out))) continue;
        seen.add(hex(out));
        next.push({ recipe: [...r.recipe, name], data: out, score: score(out) });
      }
    }
    results.push(...next); frontier = next;
  }
  // Prefer English-looking, fully printable results; ties go to shorter recipes.
  return results.sort((a, b) => b.score - a.score || a.recipe.length - b.recipe.length).slice(0, 6);
}

// ---------- Tools ----------
const bytesOut = (b: Uint8Array, f: string) => encode(b, f);
const presentIn = (dec: boolean) => [...dataIn(dec ? "Hex" : "UTF-8"), { name: "key", label: "Key (hex, 10 or 16 bytes)" }, { name: "iv", label: "IV (hex)" }, { name: "mode", kind: "choice" as const, options: MODES, value: "ECB" }, { name: "padding", kind: "choice" as const, options: PADS, value: "PKCS5" }, fmtIn("outputFormat", dec ? "UTF-8" : "Hex")];
const presentRun = (i: Record<string, unknown>, dec: boolean) => bytesOut(cryptModes(present(decode(i.key, "Hex")), String(i.mode), decode(i.input, String(i.inputFormat)), decode(i.iv, "Hex"), dec, String(i.padding)), String(i.outputFormat));
const BOMBE_CIPHER = "UWNIXZASDCCLUYBMEJEFKZCZVVUCCJLKQBROIH";
const lorenzIn = [{ name: "input", kind: "long" as const }, { name: "model", kind: "choice" as const, options: ["SZ40", "SZ42a", "SZ42b"], value: "SZ40" }, { name: "inputType", label: "Input", kind: "choice" as const, options: ["Plaintext", "ITA2 (Bletchley)"], value: "Plaintext" }, { name: "outputType", label: "Output", kind: "choice" as const, options: ["ITA2 (Bletchley)", "Plaintext"], value: "ITA2 (Bletchley)" }, { name: "starts", label: "Start positions (12 numbers: χ1-5, ψ1-5, μ61, μ37)", value: "1,1,1,1,1,1,1,1,1,1,1,1" }, { name: "wheels", label: "Wheel patterns (12 lines of x/. — blank = KH pattern)", kind: "long" as const }];
const LS_KEY = "ef_abcdlmghijk()/:?!'stnopqrz.uvwxy5601234+*789,-";
const LS47 = LS47lib as unknown as { encryptPad(k: string, p: string, sig: string, pad: number): string; decryptPad(k: string, c: string, pad: number): string };
const lsText = (s: unknown) => String(s ?? "").toLowerCase().replace(/ /g, "_");
/** "Key grid": the 49-letter grid as is (CyberChef's ops only take a password; its lib takes the grid). */
const lsGrid = (k: string) => { if (k.length !== 49 || new Set(k).size !== 49 || [...k].some((c) => !LS_ALPHA.includes(c))) throw new UserError("A key grid is all 49 LS47 characters, each once ({a0})", { a0: LS_ALPHA }); return k; };
const LS_ALPHA = "_abcdefghijklmnopqrstuvwxyz.0123456789,-+*/:?!'()";
const lsRun = async (i: Record<string, unknown>, enc: boolean) => {
  const pad = Math.max(0, Number(i.padding) || 0), text = lsText(i.input);
  if (i.keyType === "Key grid") { const k = lsGrid(lsText(i.key)); return enc ? LS47.encryptPad(k, text, String(i.signature ?? ""), pad) : LS47.decryptPad(k, text, pad); }
  return String(await chef(enc ? LS47Encrypt : LS47Decrypt, text, { Password: lsText(i.key), Padding: pad, Signature: String(i.signature ?? "") }));
};
const lsIn = [{ name: "input", kind: "long" as const }, { name: "key", label: "Password or 49-character key grid" }, { name: "keyType", label: "Key is", kind: "choice" as const, options: ["Password", "Key grid"], value: "Password" }];
const MS_SAMPLE = '<script language="JScript.Encode">#@~^RQAAAA==-mD~sX|:/TP{~J:+dYbxL~@!F@*@!+@*@!&@*eEI@#@&@#@&\x7fjm.raY 214Wv:zms/obI0xEAAA==^#~@</script>';

export const tools: Tool[] = [
  mk({
    id: "presentencrypt", name: "PRESENT Encrypt", summary: "Encrypt with the lightweight PRESENT block cipher (80/128-bit keys) in ECB/CBC/CFB/OFB/CTR.", group: "crypto",
    in: presentIn(false), run: (i) => presentRun(i, false),
    tests: [
      [{ input: "0000000000000000", inputFormat: "Hex", key: "00000000000000000000", padding: "NO" }, "5579c1387b228445"],
      [{ input: "0000000000000000", inputFormat: "Hex", key: "ffffffffffffffffffff", padding: "NO" }, "e72c46c0f5945049"],
      [{ input: "ffffffffffffffff", inputFormat: "Hex", key: "00000000000000000000", padding: "NO" }, "a112ffc72f68417b"],
      [{ input: "ffffffffffffffff", inputFormat: "Hex", key: "ffffffffffffffffffff", padding: "NO" }, "3333dcd3213210d2"],
    ],
  }),
  mk({
    id: "presentdecrypt", name: "PRESENT Decrypt", summary: "Decrypt PRESENT block cipher data.", group: "crypto",
    in: presentIn(true), run: (i) => presentRun(i, true),
    tests: [
      [{ input: "3333dcd3213210d2", key: "ffffffffffffffffffff", padding: "NO", outputFormat: "Hex" }, "ffffffffffffffff"],
      [{ input: presentRun({ input: "Lightweight!", inputFormat: "UTF-8", key: "000102030405060708090a0b0c0d0e0f", iv: "0011223344556677", mode: "CBC", padding: "PKCS5", outputFormat: "Hex" }, false), key: "000102030405060708090a0b0c0d0e0f", iv: "0011223344556677", mode: "CBC" }, "Lightweight!"],
    ],
  }),
  mk({
    id: "multiple-bombe", name: "Multiple Bombe", summary: "Turing–Welchman Bombe attack on Enigma ciphertext with a crib, trying every order of the chosen rotors.", group: "crypto",
    in: [{ name: "ciphertext", kind: "long" }, { name: "crib", label: "Crib (known plaintext)" }, { name: "offset", label: "Crib offset", kind: "number", value: 0 }, { name: "rotors", label: "Rotors to try", value: "I II III IV V" }, { name: "reflector", kind: "choice", options: ["B", "C"], value: "B" }, { name: "maxStops", label: "Max stops", kind: "number", value: 20 }],
    run: (i) => { const s = bombeAll(String(i.ciphertext), String(i.crib), Number(i.offset) || 0, String(i.rotors).trim().split(/[\s,]+/), String(i.reflector), Number(i.maxStops) || 20); return s.length ? `${s.length} stop(s) (rings at A; assumes the middle rotor doesn't step within the crib)\n\n${s.join("\n")}` : "No stops found"; },
    tests: [
      [{ ciphertext: BOMBE_CIPHER, crib: "WETTERVORHERSAGEBISKAYA", rotors: "I II IV" }, (o) => String(o).includes("Rotors II IV I, reflector B, start KQR") && String(o).includes("WETTERVORHERSAGEBISKAYA")],
    ],
  }),
  mk({
    id: "lorenz", name: "Lorenz", summary: "Simulate the Lorenz SZ40/SZ42 teleprinter cipher machine (Tunny), with custom wheel patterns.", group: "crypto",
    in: lorenzIn, run: runLorenz,
    tests: [
      [{ input: "HELLO WORLD" }, async (o) => (await runLorenz({ input: String(o), model: "SZ40", inputType: "ITA2 (Bletchley)", outputType: "Plaintext", starts: "1,1,1,1,1,1,1,1,1,1,1,1" })) === "HELLO WORLD"],
      [{ input: "HELLO", wheels: LORENZ_SIZES.map((n) => ".".repeat(n)).join("\n") }, "HELLO"],
      [{ input: "AB", wheels: LORENZ_SIZES.map((n, k) => (k === 0 ? "x" : ".").repeat(n)).join("\n") }, "4O"],
      [{ input: "ATTACK AT DAWN", model: "SZ42a", starts: "3,5,7,9,11,13,15,17,19,21,23,25" }, async (o) => (await runLorenz({ input: String(o), model: "SZ42a", inputType: "ITA2 (Bletchley)", outputType: "Plaintext", starts: "3,5,7,9,11,13,15,17,19,21,23,25" })) === "ATTACK AT DAWN"],
    ],
  }),
  mk({
    id: "ls47-encrypt", name: "LS47 Encrypt", summary: "Encrypt with the LS47 hand cipher (7×7 tile grid), with optional random padding and a signature.", group: "crypto",
    in: [...lsIn, { name: "padding", label: "Random padding letters", kind: "number", value: 10 }, { name: "signature" }],
    run: (i) => lsRun(i, true),
    tests: [
      [{ input: "y", key: LS_KEY, keyType: "Key grid", padding: 0 }, "wkis"],
      [{ input: "y", key: LS_KEY, padding: 0 }, "4i)l"],
      [{ input: "meet me at noon", key: "s3cret", padding: 10, signature: "bob" }, async (o) => String(o).length === 31 && (await lsRun({ input: String(o), key: "s3cret", padding: 10 }, false)) === "meet_me_at_noon---bob"],
    ],
  }),
  mk({
    id: "ls47-decrypt", name: "LS47 Decrypt", summary: "Decrypt LS47 ciphertext and drop the leading padding.", group: "crypto",
    in: [...lsIn, { name: "padding", label: "Padding letters to drop", kind: "number", value: 10 }],
    run: async (i) => (await lsRun(i, false)).replace(/---$/, "").replace(/_/g, " "),
    tests: [
      [{ input: "wkis", key: LS_KEY, keyType: "Key grid", padding: 0 }, "y"],
      [{ input: "4i)l", key: LS_KEY, padding: 0 }, "y"],
      [lsRun({ input: "attack at dawn!", key: "correct horse", padding: 10 }, true).then((c) => ({ input: c, key: "correct horse" })), "attack at dawn!"],
    ],
  }),
  mk({
    id: "microsoft-script-decoder", name: "Microsoft Script Decoder", summary: "Decode JScript.Encode / VBScript.Encode (#@~^…^#~@) scripts and check their checksum.", group: "encode",
    in: [{ name: "input", kind: "long" }],
    run: (i) => { let s = String(i.input ?? ""), ok = true, n = 0; while (/#@~\^/.test(s) && n++ < 1000) { const r = msDecode(s); s = r.script; ok &&= r.checksumOk; } if (!n) throw new UserError("No encoded script block (#@~^…^#~@) found"); return ok ? s : `${s}\n\n(warning: checksum mismatch, the encoded text may be damaged)`; },
    tests: [[{ input: MS_SAMPLE }, '<script language="JScript.Encode">var my_msg = "Testing <1><2><3>!";\r\n\r\nWScript.Echo(my_msg);</script>'], [{ input: MS_SAMPLE.replace("I0xEAAA", "I0xFAAA") }, (o) => String(o).includes("WScript.Echo(my_msg);") && String(o).includes("checksum mismatch")]],
  }),
  mk({
    id: "index-of-coincidence", name: "Index of Coincidence", summary: "Index of coincidence of the letters A–Z: about 0.067 for English, 0.038 for random text.", group: "crypto",
    in: [{ name: "text", kind: "long" }],
    run: async (i) => String(await chef(IndexOfCoincidence, String(i.text ?? ""))).split("\n\n")[0],
    tests: [[{ text: "AABB" }, "Index of Coincidence: 0.3333333333333333\nNormalized: 8.666666666666666"], [{ text: "abcdefghijklmnopqrstuvwxyz" }, "Index of Coincidence: 0\nNormalized: 0"]],
  }),
  mk({
    id: "parity-bit", name: "Parity Bit", summary: "Add, check or strip even/odd parity bits on blocks of binary data.", group: "encode",
    in: [{ name: "input", label: "Binary (0/1)", kind: "long" }, { name: "parity", kind: "choice", options: ["Even", "Odd"], value: "Even" }, { name: "position", kind: "choice", options: ["End", "Start"], value: "End" }, { name: "action", kind: "choice", options: ["Add", "Check", "Remove"], value: "Add" }, { name: "blockSize", label: "Block size (bits, 0 = split on spaces)", kind: "number", value: 0 }],
    run: (i) => {
      const s = String(i.input ?? "").trim(), size = Number(i.blockSize) || 0;
      if (/[^01\s]/.test(s)) throw new UserError("Input must be binary digits");
      const blocks = size ? s.replace(/\s/g, "").match(new RegExp(`.{1,${size}}`, "g")) ?? [] : s.split(/\s+/).filter(Boolean);
      const par = (b: string) => (([...b].filter((x) => x === "1").length + (i.parity === "Odd" ? 1 : 0)) % 2).toString();
      if (i.action === "Add") return blocks.map((b) => (i.position === "End" ? b + par(b) : par(b) + b)).join(" ");
      const split = (b: string) => (i.position === "End" ? [b.slice(0, -1), b.slice(-1)] : [b.slice(1), b[0]]);
      if (i.action === "Remove") return blocks.map((b) => split(b)[0]).join(" ");
      return blocks.map((b) => { const [d, p] = split(b); return `${b}: ${par(d) === p ? "ok" : "parity error"}`; }).join("\n");
    },
    tests: [[{ input: "1011001 1100000" }, "10110010 11000000"], [{ input: "10110010 11000001", action: "Check" }, "10110010: ok\n11000001: parity error"], [{ input: "10110011", parity: "Odd", position: "Start", action: "Remove" }, "0110011"], [{ input: "11111110000000", blockSize: 7, parity: "Odd" }, "11111110 00000001"]],
  }),
  mk({
    id: "not", name: "NOT", summary: "Bitwise NOT of every byte.", group: "encode",
    in: [...dataIn("Hex"), fmtIn("outputFormat", "Hex")],
    run: (i) => bytesOut(inBytes(i).map((x) => ~x & 255), String(i.outputFormat)),
    tests: [[{ input: "00ff0f" }, "ff00f0"], [{ input: "abc", inputFormat: "UTF-8" }, "9e9d9c"]],
  }),
  mk({
    id: "or", name: "OR", summary: "Bitwise OR each byte with a repeating key.", group: "encode",
    in: [...dataIn("Hex"), { name: "key" }, { name: "keyFormat", label: "Key format", kind: "choice", options: FORMATS, value: "Hex" }, fmtIn("outputFormat", "Hex")],
    run: (i) => { const k = decode(i.key, String(i.keyFormat)); if (!k.length) throw new UserError("Enter a key"); return bytesOut(inBytes(i).map((x, n) => x | k[n % k.length]), String(i.outputFormat)); },
    tests: [[{ input: "00f00f", key: "0f" }, "0fff0f"], [{ input: "HELLO", inputFormat: "UTF-8", key: " ", keyFormat: "UTF-8", outputFormat: "UTF-8" }, "hello"]],
  }),
  mk({
    id: "luhn-checksum", name: "Luhn Checksum", summary: "Luhn (mod 10, or mod N for other bases) checksum, validity and the check digit to append.", group: "number",
    in: [{ name: "input", label: "Number" }, { name: "radix", kind: "number", value: 10 }],
    run: async (i) => String(await chef(LuhnChecksum, String(i.input ?? "").replace(/[\s-]/g, "").toLowerCase(), { Radix: Number(i.radix) || 10 })),
    tests: [[{ input: "4111 1111 1111 1111" }, "Checksum: 0\nCheckdigit: 3\nLuhn Validated String: 41111111111111113"], [{ input: "7992739871" }, "Checksum: 6\nCheckdigit: 3\nLuhn Validated String: 79927398713"], [{ input: "79927398713" }, "Checksum: 0\nCheckdigit: 8\nLuhn Validated String: 799273987138"]],
  }),
  mk({
    id: "lznt1-decompress", name: "LZNT1 Decompress", summary: "Decompress Microsoft LZNT1 data (NTFS / RtlDecompressBuffer).", group: "files",
    in: [...dataIn("Hex"), fmtIn("outputFormat", "UTF-8")],
    run: async (i) => bytesOut((await chef(LZNT1Decompress, inBytes(i))) as Uint8Array, String(i.outputFormat)),
    tests: [[{ input: "05b0086162630620" }, "abcabcabcabc"], [{ input: "0230414243 0000" }, "ABC"]],
  }),
  mk({
    id: "lzstring-compress", name: "LZString Compress", summary: "Compress text in the lz-string format (Base64, URI-safe, UTF-16 or bytes).", group: "files",
    in: [{ name: "input", kind: "long" }, { name: "format", kind: "choice", options: LZF, value: "Base64" }],
    run: (i) => lzCompress(String(i.input ?? ""), String(i.format)),
    tests: [
      [{ input: "Hello, world! Hello, world! Ünïcödé ✓" }, "BIUwNmD2A0AEDukBOYAmBCWoIwctmAOwHYD3AxgG+oCXsgyORA=="],
      [{ input: "Hello, world! Hello, world! Ünïcödé ✓", format: "URI-safe" }, "BIUwNmD2A0AEDukBOYAmBCWoIwctmAOwHYD3AxgG+oCXsgyORA"],
      [{ input: "abcabcabc", format: "Uint8Array (hex)" }, "218230c6a1e40000"], [{ input: "" }, "Q==="], [{ input: "a" }, "IZA="],
    ],
  }),
  mk({
    id: "lzstring-decompress", name: "LZString Decompress", summary: "Decompress lz-string data back to text.", group: "files",
    in: [{ name: "input", kind: "long" }, { name: "format", kind: "choice", options: LZF, value: "Base64" }],
    run: (i) => lzDecompress(String(i.input ?? ""), String(i.format)),
    tests: [
      [{ input: "BIUwNmD2A0AEDukBOYAmBCWoIwctmAOwHYD3AxgG+oCXsgyORA==" }, "Hello, world! Hello, world! Ünïcödé ✓"],
      [{ input: "\u10e1\u0c51\u545c\u4020 ", format: "UTF-16" }, "abcabcabc"], [{ input: "218230c6a1e40000", format: "Uint8Array (hex)" }, "abcabcabc"],
    ],
  }),
  mk({
    id: "magic", name: "Magic", summary: "Detect layered encodings (Base64, hex, Base32, binary, URL, ROT13, gzip/zlib…) and show the most readable decodings.", group: "encode",
    in: [{ name: "input", kind: "long" }, { name: "depth", label: "Max layers", kind: "number", value: 3 }],
    run: (i) => magic(latin1(String(i.input ?? "")), Math.min(5, Math.max(1, Number(i.depth) || 3))).map((r) => `${r.recipe.join(" → ") || "(as is)"}  [score ${r.score.toFixed(2)}]\n  ${(() => { try { return new TextDecoder("utf-8", { fatal: true }).decode(r.data); } catch { return unlatin1(r.data); } })().slice(0, 200)}`).join("\n\n"),
    tests: [
      [{ input: b64(utf8(hex(utf8("hello world, this is magic")))) }, (o) => String(o).startsWith("From Base64 → From Hex") && String(o).split("\n")[1].trim() === "hello world, this is magic"],
      [{ input: "Uryyb jbeyq, guvf vf n frperg zrffntr" }, (o) => String(o).startsWith("ROT13") && String(o).includes("Hello world, this is a secret message")],
    ],
  }),
];
