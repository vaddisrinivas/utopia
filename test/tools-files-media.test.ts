import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { brotliCompressSync, brotliDecompressSync, constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { testTools } from "./toolHarness";
import { tools } from "../packages/tools/files-media";
import { readZip, writeZip } from "../packages/tools/files-media-archive";
import { setFlacTags } from "../packages/tools/files-media-audio";
import { brotli, unbrotli } from "../packages/tools/files-media-brotli";
import { bunzip2 } from "../packages/tools/files-media-bzip2";
import { loudness, osc } from "../packages/tools/files-media-dsp";
import { lz4, unlz4, unlzma, unxz } from "../packages/tools/files-media-lz";
import { decodeAudio, encodeAudio, writeFlac, writeWav } from "../packages/tools/files-media-pcm";
import { probe } from "../packages/tools/files-media-probe";
import { readTags } from "../packages/tools/files-media-tags";
import { sqliteCounts, sqliteSchema, sqlReady } from "../packages/tools/files-media-sqlite";
import { unzstd, zstd } from "../packages/tools/files-media-zstd";
import { str, unb64, utf8 } from "../packages/tools/kit";

testTools(tools);

// Interop with reference implementations: files made by the real CLIs (xz, lzma, bzip2, lz4, flac, ffmpeg/LAME) and Node's zlib.
const TEXT = "Utopia runs tools on the phone. Utopia runs tools on the phone.\n";
const CLI = { xz: "/Td6WFoAAATm1rRGBMAvQCEBHAAAAAAAAAAAAKD4A+XgAD8AJ10AKp0J5zO3Hf3NjcmI3aJ374xZR3Lp3iLz7NWmLoXww8eNJjoxq4AAAAAxEOOzxt7iHwABS0B1YtdFH7bzfQEAAAAABFla", lzma: "XQAAAAT//////////wAqnQnnM7cd/c2NyYjdonfvjFlHcuneIvPs1aYuhfDDx40mOjby8gc3/RAWAA==", bzip2: "QlpoOTFBWSZTWUsVQJsAAAfTgAAQQAECACJl3gAgAEBVU2Ueo0YQpgAJpDKlPUpVV11NMmXG1ninRCVmnaDTb8XckU4UJBLFUCbA", lz4: "BCJNGGRApysAAAD/EVV0b3BpYSBydW5zIHRvb2xzIG9uIHRoZSBwaG9uZS4gIAAIUG9uZS4KAAAAAA7Ptfg=", lz4legacy: "AiFMGCsAAAD/EVV0b3BpYSBydW5zIHRvb2xzIG9uIHRoZSBwaG9uZS4gIAAIUG9uZS4K" };
const WAV = "UklGRgQCAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YeABAABUAlwVFykSNyQ/QD9TOFMqtRfwAUDsndjlyVfBZ8DNxh7Uf+b+++IRuSUNNSQ+3j8LOl4tThsMBgnw9NsWzGjC978jxTrR4+Lz9wEOXyKyMgI9IUClOx8w5x4KCvvzWN+SzqTD2r+kw5LOV9/78wkK6B4gMKY7HkADPbAyYCL/Dfb33+I80SDF+r9lwhnM8dsL8AoGUBtdLQw63j8jPg81tiXnEfj7huYW1NfGWsBlwdbJrtgt7AMCnhdtKjg4Xj8DPzg35Ci7Ff//ROob18jI/MCjwMnHlNVi6Pz90xNSJyo2nD6mPyo56it6GQgEGu5L2vLK3cEiwPTFpNKv5Pf59A8PJOczmz0HQOA6wy4gHQoIAvKg3VDN/cLhv1rE4c8Y4ff1BQyoIG4xWzwnQFw8bjGoIAUM9vUY4eDPWsTiv/3CUM2g3QLyCggfHcQu4DoHQJo95zMOJPUP9vmx5KLS9cUgwN7B8MpN2hnuCAR5GekrKjmkP50+KDZVJ88TAv5b6JrVwMeswPLA1MgQ11Hq9P/HFdooQjf8PmI/NDhsKqEX/AE67J3Y7MlIwXzAr8ZD1FPmMfyqEfUlzDRnPpo/TjoeLYkb2QUx8NrbH8x3wsu/c8W70KHj3PajD7sf4zc=";
const FLAC = "ZkxhQwAAACIQABAAAACgAACgAfQA8AAAAPBiY7uMkL6xIMlIsW7QUcejhAAAKCAAAAByZWZlcmVuY2UgbGliRkxBQyAxLjUuMCAyMDI1MDIxMQAAAAD/+GQIAO9gRAJUFVwpF7W4u37ASIwAAGIp8rcybSozo9KOZCSks/k8nPycGIRERIjpjQ1kQiIhFpmN95CSISKHn9GhRBCQkiTh8+IiFCFIrtvLGEiEJEte2N0iQhESpjZ/kiCRESHL3ulEQhEmicj1c5Cmpql2oqs/nuNOFqiRqEbBOyUrkqT/a2GIVG5ZPata8hr/Uja+P6ewOKAEEPnk";
const MP3 = "SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYzLjE2LjEwMAAAAAAAAAAAAAAA/+M4xAAAAAAAAAAAAEluZm8AAAAPAAAABwAAAtAAZmZmZmZmZmZmZmZmZmaAgICAgICAgICAgICAgJmZmZmZmZmZmZmZmZmZs7Ozs7Ozs7Ozs7Ozs7OzzMzMzMzMzMzMzMzMzMzm5ubm5ubm5ubm5ubm5v//////////////////AAAAAExhdmM2My4yNAAAAAAAAAAAAAAAAAL0IAAAAAAAAALQ5RyUuwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/+MYxAAK+I7FuUMAAqoFKLbQHd3d3P4iIifu7u//1wMDA3NQQOIg+D78EHXf4Y4DfpDHLv5zp93SJoc4WcQ3/GVEJRyhC3+D/+MYxA8QmUKQAZRQAG8H6ge5ABlxEnAPiYDmR1gd6mHvgGgCQCorCKC6//IR6KpEPh8ab//5CgNCUJA1/4lOg1W0AAWyC2TV/+MYxAcNwJ5yWdUAAvb//UZEWNiHBdIGzQGARIBhnpAY6EABwiDIw7ybIiXTnW/0f7f9///t+/1f//+v6SB///31WkXtMCCM/+MYxAsNsKY0KAa8RokjQJTj2DDAFLNt2gsz0A/zCdBCMDIAsoAKUTROVKw7D/p///////////+lzz/8MMMMM8/1hhzVSX29/+MYxA8PUL5oAVwQAGGFeNzTKEU1rgQMGJB4d8rpuE3mLQiDgfTWXLf+N555552MBofg4c1ghyjuGOUVJEkxwEslUl49jMDw/+MYxAwO2OqYAZRYACxrMkl+GKAt8A1rgBheUjJNHxmGgI5uTCejUz//7zQ3eCYkb/C4JiQLiv/iwuKiykxBTUU0LjCqqqqq/+MYxAsAAANIAcAAAKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq";
const big = utf8(Array.from({ length: 4000 }, (_, k) => `line ${k} ${(k * 7919) % 1000} of the sample text`).join("\n"));

describe("files-media interop", () => {
  it("decodes files made by the xz, lzma, bzip2 and lz4 tools", () => {
    expect(str(unxz(unb64(CLI.xz)))).toBe(TEXT);
    expect(str(unlzma(unb64(CLI.lzma)))).toBe(TEXT);
    expect(str(bunzip2(unb64(CLI.bzip2)))).toBe(TEXT);
    expect(str(unlz4(unb64(CLI.lz4)))).toBe(TEXT);
  });
  it("unlz4 reads legacy frames (lz4 -l), concatenated frames and skippable frames", () => {
    expect(str(unlz4(unb64(CLI.lz4legacy)))).toBe(TEXT);
    const skip = Uint8Array.of(0x50, 0x2a, 0x4d, 0x18, 3, 0, 0, 0, 1, 2, 3);
    expect(str(unlz4(Buffer.concat([unb64(CLI.lz4), skip, lz4(utf8("more\n")), unb64(CLI.lz4legacy)])))).toBe(`${TEXT}more\n${TEXT}`);
    const bad = unb64(CLI.lz4).slice();
    bad[bad.length - 1] ^= 1;
    expect(() => unlz4(bad)).toThrow(/content checksum/);
    const badHead = unb64(CLI.lz4).slice();
    badHead[6] ^= 1;
    expect(() => unlz4(badHead)).toThrow(/header checksum/);
  });
  it("zip writer stores entries deflate can't shrink, deflates the rest", () => {
    let x = 2463534242;
    const noise = Uint8Array.from({ length: 4096 }, () => ((x ^= x << 13), (x ^= x >>> 17), (x ^= x << 5), x & 255)), z = writeZip([{ path: "noise.bin", data: noise }, { path: "big.txt", data: big }]);
    const [a, b] = readZip(z);
    expect([a.method, b.method]).toEqual(["stored", "deflate"]);
    expect(a.packed).toBe(noise.length);
    expect(Buffer.from(a.read())).toEqual(Buffer.from(noise));
    expect(Buffer.from(b.read())).toEqual(Buffer.from(big));
  });
  it("readTags keeps custom keys: Vorbis comments and ID3 TXXX", async () => {
    const f = setFlacTags(writeFlac({ rate: 8000, ch: [new Float32Array(800)], bits: 16 }), { TITLE: "T", TRACKNUMBER: "3", MYKEY: "hello" });
    expect((await readTags(f)).tags).toMatchObject({ title: "T", track: "3", mykey: "hello" });
    const frame = (id: string, body: number[]) => [...utf8(id), 0, 0, 0, body.length, 0, 0, ...body];
    const fr = [...frame("TIT2", [3, ...utf8("Song")]), ...frame("TXXX", [3, ...utf8("Custom Thing"), 0, ...utf8("v1")])];
    const t = await readTags(Uint8Array.of(...utf8("ID3"), 3, 0, 0, 0, 0, 0, fr.length, ...fr, ...new Uint8Array(64)));
    expect(t.tags).toEqual({ title: "Song", "custom thing": "v1" });
    const same = setFlacTags(writeFlac({ rate: 8000, ch: [new Float32Array(800)], bits: 16 }), { TITLE: "T", MYKEY: "T" });
    expect((await readTags(same)).tags).toMatchObject({ title: "T", mykey: "T" }); // kept even when its value repeats a standard tag
  });
  it("zstd and brotli round-trip with Node's zlib", () => {
    for (const lvl of [1, 3, 19]) expect(Buffer.from(unzstd(new Uint8Array(zstdCompressSync(big, { params: { [constants.ZSTD_c_compressionLevel]: lvl } }))))).toEqual(Buffer.from(big));
    expect(Buffer.from(zstdDecompressSync(zstd(big)))).toEqual(Buffer.from(big));
    for (const q of [1, 5, 11]) expect(Buffer.from(unbrotli(new Uint8Array(brotliCompressSync(big, { params: { [constants.BROTLI_PARAM_QUALITY]: q } }))))).toEqual(Buffer.from(big));
    expect(Buffer.from(brotliDecompressSync(brotli(big)))).toEqual(Buffer.from(big));
  });
  it("reads a SQLite database written by SQLite", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fm-")), path = join(dir, "t.db"), db = new DatabaseSync(path);
    db.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); CREATE INDEX nb ON notes(body);");
    const ins = db.prepare("INSERT INTO notes (body) VALUES (?)");
    for (let k = 0; k < 500; k++) ins.run(`note ${k} `.repeat(k % 40));
    db.close();
    const d = new Uint8Array(readFileSync(path));
    rmSync(dir, { recursive: true });
    await sqlReady;
    expect(sqliteSchema(d).map((x) => `${x.type} ${x.name}`)).toEqual(["table notes", "index nb"]);
    expect(sqliteCounts(d).counts).toEqual({ notes: 500 });
  }, 30_000); // spawns the sqlite3 CLI: slow on CI runners
  it("decodes a FLAC from the reference encoder sample-exactly, and its own FLAC losslessly", () => {
    const w = decodeAudio(unb64(WAV)), f = decodeAudio(unb64(FLAC));
    expect(Array.from(f.ch[0])).toEqual(Array.from(w.ch[0]));
    const back = decodeAudio(encodeAudio(w, "flac"));
    expect(Array.from(back.ch[0])).toEqual(Array.from(w.ch[0]));
  });
  it("measures EBU R128 loudness: a stereo 1 kHz sine at -23 dBFS reads -23 LUFS", () => {
    const amp = 10 ** (-23 / 20), c = osc("sine", 48000 * 3, 48000, () => 1000, amp);
    expect(loudness({ rate: 48000, ch: [c, c], bits: 16 })).toBeCloseTo(-23, 1);
    expect(decodeAudio(writeWav({ rate: 48000, ch: [c], bits: 16 }, 24)).bits).toBe(24);
  });
  it("probes an MP3 from LAME, using its gapless info", () => {
    const p = probe(unb64(MP3));
    expect(p.format).toBe("MPEG-2.5 Layer III");
    expect(p.streams[0].rate).toBe(8000);
    expect(p.duration).toBe(0.366); // as ffprobe reports: Info frame excluded, LAME-tag delay and padding trimmed
  });
});
