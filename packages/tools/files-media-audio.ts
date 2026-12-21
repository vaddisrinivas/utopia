// Audio tools on WAV, AIFF and FLAC: editing, effects, analysis pictures, generators and tags. Output keeps the
// input's format unless a format is chosen.
import { UserError } from "@utopia/util/say";
import { readZip, writeZip } from "./files-media-archive";
import { biquad, concat, conform, db, denoise, filter, gain, loudness, noise, osc, peak, resample, reverb, slice, spectrogram, tempo, voiced, waveform, type Colour, type Wave } from "./files-media-dsp";
import { audioFormat, decodeAudio, encodeAudio, flacBlocks, flacStart, frames, writeFlac, writeWav, type Audio, type AudioFormat } from "./files-media-pcm";
import { readTags } from "./files-media-tags";
import { file, stem, str, tool, utf8, type Bytes, type Field, type Tool } from "./kit";

const AUDIO: Field = { name: "file", kind: "file", label: "Audio", accept: "audio/*", hint: "WAV, AIFF or FLAC" };
const FORMAT: Field = { name: "format", kind: "choice", options: ["wav", "flac", "aiff"], value: "wav" };
const KEEP: Field = { name: "format", kind: "choice", options: ["same", "wav", "flac", "aiff"], value: "same" };
const MIME: Record<AudioFormat, string> = { wav: "audio/wav", flac: "audio/flac", aiff: "audio/aiff" };

/** "90", "1:30", "1:02:03.5" or "2.5s" to seconds. */
export function secs(v: unknown, fallback = 0): number {
  const s = String(v ?? "").trim().replace(/s$/i, "");
  if (!s) return fallback;
  const n = s.split(":").reduce((t, p) => t * 60 + Number(p), 0);
  if (!Number.isFinite(n) || n < 0) throw new UserError("Not a time: {a0}", { a0: String(v) });
  return n;
}
/** A factor like "1.5", "150%" or a gain like "-6dB". */
function factor(v: unknown, fallback: number) {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return fallback;
  const n = parseFloat(s);
  if (!Number.isFinite(n)) throw new UserError("Not a factor: {a0}", { a0: String(v) });
  return s.endsWith("db") ? 10 ** (n / 20) : s.endsWith("%") ? n / 100 : n;
}
const load = (f: Bytes) => { if (!f?.data) throw new UserError("Pick an audio file"); return decodeAudio(f.data); };
function save(a: Audio, src: Bytes | undefined, suffix: string, fmt?: string): Bytes {
  const f = (fmt && fmt !== "same" ? fmt : src && audioFormat(src.data)) as AudioFormat || "wav";
  return file(`${src ? stem(src.name) : "audio"}${suffix}.${f}`, encodeAudio(a, f), MIME[f]);
}
const gen = (ch: Float32Array[], rate: number): Audio => ({ rate, ch, bits: 16 });
const fx = (id: string, name: string, summary: string, extra: Field[], suffix: string, apply: (a: Audio, i: Record<string, any>) => Audio, tests: Tool["tests"]) => // eslint-disable-line @typescript-eslint/no-explicit-any
  tool({ id, name, summary, group: "audio", in: [AUDIO, ...extra], run: (i) => save(apply(load(i.file), i), i.file, suffix, i.format), tests });

// ---------- test fixtures (synthesized) ----------
const RATE = 16000;
const sine = (f: number, s: number, amp = 0.5, rate = RATE) => osc("sine", Math.round(s * rate), rate, () => f, amp);
const wav = (ch: Float32Array[], name = "t.wav", rate = RATE, bits = 16) => file(name, writeWav({ rate, ch, bits }, bits), "audio/wav");
const tone = (s = 1, f = 440, amp = 0.5) => wav([sine(f, s, amp), sine(f * 1.5, s, amp)]);
const dec = (o: unknown) => decodeAudio((o as Bytes).data);
const near = (x: number, y: number, tol: number) => Math.abs(x - y) <= tol;
const rms = (c: Float32Array, a = 0, b = c.length) => { let e = 0; for (let i = a; i < b; i++) e += c[i] * c[i]; return Math.sqrt(e / Math.max(1, b - a)); };
/** Dominant frequency by counting upward zero crossings. */
const pitchOf = (c: Float32Array, rate: number) => { let z = 0; for (let i = 1; i < c.length; i++) if (c[i - 1] < 0 && c[i] >= 0) z++; return (z * rate) / c.length; };
const withSilence = () => { const s = new Float32Array(RATE * 3); s.set(sine(300, 1), RATE); return wav([s], "gap.wav"); };

// ---------- FLAC tags ----------
function vorbisEntries(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.length), vlen = v.getUint32(0, true), vendor = str(b.subarray(4, 4 + vlen)), out: string[] = [];
  for (let p = 8 + vlen, k = 0, n = v.getUint32(4 + vlen, true); k < n; k++) { const len = v.getUint32(p, true); out.push(str(b.subarray(p + 4, p + 4 + len))); p += 4 + len; }
  return { vendor, out };
}
/** Rewrites a FLAC's Vorbis comments: `edits` maps a key to its new value ("" removes it). Audio frames are untouched. */
export function setFlacTags(d: Uint8Array, edits: Record<string, string>): Uint8Array {
  const start = flacStart(d), { blocks, audio } = flacBlocks(d), vc = blocks.find((b) => b[0] === 4);
  const { vendor, out } = vc ? vorbisEntries(d.subarray(vc[1], vc[1] + vc[2])) : { vendor: "Utopia", out: [] as string[] };
  const keys = new Set(Object.keys(edits).map((k) => k.toUpperCase()));
  const list = [...out.filter((e) => !keys.has(e.slice(0, e.indexOf("=")).toUpperCase())), ...Object.entries(edits).filter(([, v]) => v !== "").map(([k, v]) => `${k.toUpperCase()}=${v}`)].map(utf8);
  const ven = utf8(vendor), body = new Uint8Array(8 + ven.length + list.reduce((s, e) => s + 4 + e.length, 0)), v = new DataView(body.buffer);
  v.setUint32(0, ven.length, true); body.set(ven, 4); v.setUint32(4 + ven.length, list.length, true);
  let p = 8 + ven.length;
  for (const e of list) { v.setUint32(p, e.length, true); body.set(e, p + 4); p += 4 + e.length; }
  const kept: [number, Uint8Array][] = [...blocks.filter((b) => b[0] !== 4 && b[0] !== 1).map((b) => [b[0], d.subarray(b[1], b[1] + b[2])] as [number, Uint8Array]), [4, body]];
  const head = kept.map(([t, b], k) => { const h = new Uint8Array(4 + b.length); h.set([(k === kept.length - 1 ? 0x80 : 0) | t, b.length >> 16, (b.length >> 8) & 255, b.length & 255]); h.set(b, 4); return h; });
  const parts = [d.subarray(0, start + 4), ...head, d.subarray(audio)], res = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
  parts.reduce((o, x) => (res.set(x, o), o + x.length), 0);
  return res;
}

// ---------- generators ----------
const DTMF: Record<string, [number, number]> = {};
"123A456B789C*0#D".split("").forEach((k, i) => (DTMF[k] = [[697, 770, 852, 941][i >> 2], [1209, 1336, 1477, 1633][i & 3]]));
export function dtmf(digits: string, toneMs: number, gapMs: number, rate = 8000) {
  const keys = digits.toUpperCase().replace(/[^0-9A-D*#,]/g, "").split("");
  if (!keys.length) throw new UserError("Type some digits (0-9, *, #, A-D; a comma pauses)");
  const t = Math.round((toneMs / 1000) * rate), g = Math.round((gapMs / 1000) * rate), out = new Float32Array(keys.length * (t + g));
  keys.forEach((k, n) => {
    if (k === ",") return;
    const [lo, hi] = DTMF[k], ramp = Math.round(rate * 0.005);
    for (let i = 0; i < t; i++) { const env = Math.min(1, i / ramp, (t - i) / ramp); out[n * (t + g) + i] = env * 0.35 * (Math.sin((2 * Math.PI * lo * i) / rate) + Math.sin((2 * Math.PI * hi * i) / rate)); }
  });
  return out;
}
function click(rate: number, f: number) { const n = Math.round(rate * 0.03), c = new Float32Array(n); for (let i = 0; i < n; i++) c[i] = Math.sin((2 * Math.PI * f * i) / rate) * Math.exp(-i / (rate * 0.006)) * 0.8; return c; }
export function metronome(bpm: number, beats: number, bars: number, rate = 44100) {
  const step = Math.round((60 / bpm) * rate), total = beats * bars, out = new Float32Array(step * total), hi = click(rate, 1500), lo = click(rate, 1000);
  for (let b = 0; b < total; b++) out.set((b % beats === 0 ? hi : lo).subarray(0, Math.min(hi.length, out.length - b * step)), b * step);
  return out;
}

// ---------- library organizing ----------
const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^\.+/, "").trim().slice(0, 80);
export async function organize(files: Bytes[], pattern: string) {
  const used = new Set<string>(), rows = [["file", "path", "artist", "album", "track", "title"]], entries: { path: string; data: Uint8Array }[] = [];
  for (const f of files) {
    let t: Record<string, string> = {};
    try { t = (await readTags(f.data)).tags; } catch { /* untagged */ }
    const ext = f.name.includes(".") ? f.name.slice(f.name.lastIndexOf(".")) : "";
    const v: Record<string, string> = { artist: t.albumartist || t.artist || "Unknown Artist", album: t.album || "Unknown Album", title: t.title || stem(f.name), track: (t.track ?? "").split("/")[0].padStart(2, "0").replace(/^0+$/, ""), year: (t.date ?? "").slice(0, 4), genre: t.genre || "Unknown Genre", disc: (t.disc ?? "").split("/")[0] };
    let path = pattern.replace(/\{(\w+)\}/g, (_, k) => safe(v[k.toLowerCase()] ?? "")).split("/").map((s) => s.trim() || "_").join("/") + ext;
    path = path.replace(/\/\s+/g, "/");
    for (let n = 2, base = path; used.has(path.toLowerCase()); n++) path = base.replace(/(\.[^./]*)?$/, ` (${n})$1`);
    used.add(path.toLowerCase());
    entries.push({ path, data: f.data });
    rows.push([f.name, path, v.artist, v.album, v.track, v.title]);
  }
  const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n") + "\n";
  return { zip: writeZip([...entries, { path: "index.csv", data: utf8(csv) }], 0), csv };
}

export const tools: Tool[] = [
  fx("audio.volume", "Change Volume", "Scale the volume: 0.5 halves it, 2 doubles it, \"-6dB\" works too (may clip).", [{ name: "factor", value: "0.5", hint: "e.g. 0.5, 150%, -6dB" }], "-vol", (a, i) => gain(a, factor(i.factor, 0.5)), [
    [{ file: tone(), factor: "0.5" }, (o) => near(peak(dec(o)), 0.25, 0.002)],
    [{ file: tone(), factor: "-6dB", format: "flac" }, (o) => (o as Bytes).name === "t-vol.flac" && near(peak(dec(o)), 0.5 * 10 ** (-6 / 20), 0.002)],
  ]),
  fx("audio.normalize", "Normalize Loudness", "Set integrated loudness (EBU R128 LUFS), keeping peaks under a ceiling.", [{ name: "target", kind: "number", value: -16, hint: "LUFS: -16 podcasts, -14 streaming, -23 broadcast" }, { name: "ceiling", kind: "number", value: -1, hint: "Max peak, dBFS" }], "-norm", (a, i) => {
    const l = loudness(a);
    if (!Number.isFinite(l)) throw new UserError("The audio is silent");
    return gain(a, Math.min(10 ** ((Number(i.target ?? -16) - l) / 20), 10 ** (Number(i.ceiling ?? -1) / 20) / Math.max(peak(a), 1e-9)));
  }, [
    [{ file: tone(2, 440, 0.05), target: -20 }, (o) => near(loudness(dec(o)), -20, 0.3)],
    [{ file: tone(2, 440, 0.5), target: -3, ceiling: -6 }, (o) => near(db(peak(dec(o))), -6, 0.1)],
  ]),
  fx("audio.fade", "Fade In/Out", "Fade in at the start and out at the end (equal-power curve).", [{ name: "fade_in", value: "1", hint: "seconds" }, { name: "fade_out", value: "1", hint: "seconds" }], "-fade", (a, i) => {
    const n = frames(a), fi = Math.min(n, Math.round(secs(i.fade_in, 1) * a.rate)), fo = Math.min(n, Math.round(secs(i.fade_out, 1) * a.rate));
    return { ...a, ch: a.ch.map((c) => c.map((x, k) => x * (k < fi ? Math.sin(((k / fi) * Math.PI) / 2) : 1) * (k >= n - fo ? Math.sin((((n - 1 - k) / fo) * Math.PI) / 2) : 1))) };
  }, [
    [{ file: tone(2), fade_in: "1", fade_out: "0.5" }, (o) => { const c = dec(o).ch[0]; return rms(c, 0, 800) < 0.03 && rms(c, 16000, 24000) > 0.3 && Math.abs(c[c.length - 1]) < 0.01; }],
    [{ file: tone(1), fade_in: "0", fade_out: "5" }, (o) => { const c = dec(o).ch[0]; return Math.abs(c[4]) > 0.05 && rms(c, 15000) < 0.03; }],
  ]),
  fx("audio.trim", "Trim Audio", "Keep a segment: start time and duration (blank = to the end).", [{ name: "start", value: "0", hint: "seconds or m:ss" }, { name: "duration", value: "", hint: "seconds; blank = to the end" }], "-trim", (a, i) => {
    const s = Math.round(secs(i.start) * a.rate), d = String(i.duration ?? "").trim();
    if (s >= frames(a)) throw new UserError("Start is past the end of the audio");
    return slice(a, s, d ? s + Math.round(secs(d) * a.rate) : frames(a));
  }, [
    [{ file: tone(2), start: "0.5", duration: "1" }, (o) => frames(dec(o)) === 16000],
    [{ file: tone(2), start: "0:01.5" }, (o) => frames(dec(o)) === 8000],
  ]),
  fx("audio.reverse", "Reverse Audio", "Play it backwards.", [], "-rev", (a) => ({ ...a, ch: a.ch.map((c) => c.slice().reverse()) }), [
    [{ file: wav([Float32Array.of(0.1, 0.2, 0.3)]) }, (o) => Array.from(dec(o).ch[0], (x) => Math.round(x * 10)).join() === "3,2,1"],
  ]),
  fx("audio.to-mono", "Stereo to Mono", "Downmix all channels to one by averaging.", [], "-mono", (a) => ({ ...a, ch: [a.ch[0].map((_, k) => a.ch.reduce((s, c) => s + c[k], 0) / a.ch.length)] }), [
    [{ file: wav([Float32Array.of(0.5, 0), Float32Array.of(0, -0.5)]) }, (o) => { const a = dec(o); return a.ch.length === 1 && near(a.ch[0][0], 0.25, 1e-3) && near(a.ch[0][1], -0.25, 1e-3); }],
  ]),
  fx("audio.resample", "Change Sample Rate", "Resample with a band-limited windowed-sinc filter.", [{ name: "rate", kind: "choice", options: ["8000", "16000", "22050", "24000", "32000", "44100", "48000", "96000"], value: "44100" }], "", (a, i) => resample(a, Number(i.rate ?? 44100)), [
    [{ file: tone(1, 440), rate: "44100" }, (o) => { const a = dec(o); return a.rate === 44100 && frames(a) === 44100 && near(pitchOf(a.ch[0], 44100), 440, 3); }],
    [{ file: tone(1, 1000), rate: "8000" }, (o) => { const a = dec(o); return a.rate === 8000 && near(pitchOf(a.ch[0], 8000), 1000, 3) && near(rms(a.ch[0], 100, 7900), 0.5 / Math.SQRT2, 0.01); }],
  ]),
  fx("audio.speed", "Change Speed (and Pitch)", "Tape-style speed change: 2 plays twice as fast and an octave higher.", [{ name: "factor", value: "1.25", hint: "0.25-4" }], "-speed", (a, i) => {
    const f = factor(i.factor, 1.25);
    if (f < 0.1 || f > 10) throw new UserError("Speed factor must be between 0.1 and 10");
    return { ...resample({ ...a, rate: a.rate * f }, a.rate), rate: a.rate };
  }, [
    [{ file: tone(2, 400), factor: "2" }, (o) => { const a = dec(o); return near(frames(a), 16000, 2) && near(pitchOf(a.ch[0], RATE), 800, 5); }],
    [{ file: tone(1, 600), factor: "50%" }, (o) => { const a = dec(o); return near(frames(a), 32000, 2) && near(pitchOf(a.ch[0], RATE), 300, 4); }],
  ]),
  fx("audio.tempo", "Change Tempo (Keep Pitch)", "Faster or slower without changing pitch (WSOLA time-stretch).", [{ name: "factor", value: "1.25", hint: "1.5 = 50% faster" }], "-tempo", (a, i) => {
    const f = factor(i.factor, 1.25);
    if (f < 0.25 || f > 4) throw new UserError("Tempo factor must be between 0.25 and 4");
    return tempo(a, f);
  }, [
    [{ file: tone(2, 400), factor: "2" }, (o) => { const a = dec(o); return frames(a) === 16000 && near(pitchOf(a.ch[0], RATE), 400, 6); }],
    [{ file: tone(1, 300), factor: "0.5" }, (o) => { const a = dec(o); return frames(a) === 32000 && near(pitchOf(a.ch[0], RATE), 300, 6) && rms(a.ch[0]) > 0.3; }],
  ]),
  fx("audio.pitch", "Pitch Shift", "Shift pitch in cents (100 = a semitone, 1200 = an octave), keeping the tempo.", [{ name: "cents", kind: "number", value: 100, hint: "-2400 to 2400" }], "-pitch", (a, i) => {
    const r = 2 ** (Number(i.cents ?? 100) / 1200);
    if (!(r >= 0.25 && r <= 4)) throw new UserError("Cents must be between -2400 and 2400");
    const stretched = tempo(a, 1 / r);
    return { ...resample({ ...stretched, rate: a.rate * r }, a.rate), rate: a.rate };
  }, [
    [{ file: tone(2, 300), cents: 1200 }, (o) => { const a = dec(o); return near(frames(a), 32000, 4) && near(pitchOf(a.ch[0], RATE), 600, 10); }],
    [{ file: tone(2, 600), cents: -700 }, (o) => near(pitchOf(dec(o).ch[0], RATE), 600 / 2 ** (7 / 12), 8)],
  ]),
  fx("audio.eq", "Bass / Treble", "Shelving EQ: bass (below ~100 Hz) and treble (above ~3 kHz) gain in dB.", [{ name: "bass", kind: "number", value: 0, hint: "-20 to 20 dB" }, { name: "treble", kind: "number", value: 0, hint: "-20 to 20 dB" }], "-eq", (a, i) => {
    const b = Math.max(-20, Math.min(20, Number(i.bass) || 0)), t = Math.max(-20, Math.min(20, Number(i.treble) || 0)), lo = biquad("lowshelf", 100, a.rate, b, 0.7), hi = biquad("highshelf", Math.min(3000, a.rate * 0.4), a.rate, t, 0.7);
    return { ...a, ch: a.ch.map((c) => filter(filter(c, lo), hi)) };
  }, [
    [{ file: wav([sine(40, 1, 0.1)]), bass: 12 }, (o) => near(db(rms(dec(o).ch[0], 4000) / rms(sine(40, 1, 0.1), 4000)), 12, 1)],
    [{ file: wav([sine(6000, 1, 0.5)]), treble: -10 }, (o) => near(db(rms(dec(o).ch[0], 2000) / rms(sine(6000, 1, 0.5), 2000)), -10, 1)],
  ]),
  fx("audio.reverb", "Add Reverb", "Room reverb (Freeverb); amount 0-100 sets size, decay and wet level.", [{ name: "amount", kind: "number", value: 50, hint: "0-100" }], "-reverb", (a, i) => reverb(a, Math.max(0, Math.min(100, Number(i.amount ?? 50))) / 100), [
    [{ file: wav([sine(500, 0.2)]), amount: 60 }, (o) => { const a = dec(o), c = a.ch[0]; return a.ch.length === 2 && frames(a) > 3200 * 2 && rms(c, 4000, 6000) > 0.002; }],
    [{ file: wav([sine(500, 0.2)]), amount: 0 }, (o) => { const a = dec(o); return frames(a) === 3200 + 8000 && rms(a.ch[0], 0, 3200) > 0.3; }],
  ]),
  fx("audio.denoise", "Reduce Background Noise", "Spectral gating: learns the noise floor from the quietest moments and lowers it.", [{ name: "strength", kind: "number", value: 1, hint: "0.5 gentle - 2 strong" }], "-clean", (a, i) => denoise(a, Math.max(0.1, Math.min(3, Number(i.strength ?? 1)))), [
    [{ file: (() => { const hiss = Float32Array.from(noise("white", RATE * 2, 7, 0.02)), s = sine(440, 0.6, 0.4); for (let k = 0; k < s.length; k++) hiss[RATE / 2 + k] += s[k]; return wav([hiss]); })() }, (o) => {
      const c = dec(o).ch[0];
      return rms(c, RATE * 1.5, RATE * 2) < rms(noise("white", RATE / 2, 7, 0.02)) / 4 && near(rms(c, RATE * 0.6, RATE * 1), 0.4 / Math.SQRT2, 0.05);
    }],
    [{ file: wav([Float32Array.from(noise("pink", RATE, 2, 0.05))]), strength: 2 }, (o) => rms(dec(o).ch[0], 4000, 12000) < rms(Float32Array.from(noise("pink", RATE, 2, 0.05)), 4000, 12000) / 3],
  ]),
  fx("audio.remove-silence", "Remove Silence", "Cut every stretch quieter than the threshold (keeps a short pad around sound).", [{ name: "threshold", kind: "number", value: -50, hint: "dBFS" }, { name: "min", value: "0.5", hint: "shortest silence to cut, seconds" }], "-tight", (a, i) => {
    const pad = Math.round(a.rate * 0.05), rs = voiced(a, Number(i.threshold ?? -50), secs(i.min, 0.5));
    if (!rs.length) throw new UserError("The audio is all silence at this threshold");
    return concat(rs.map(([s, e]) => slice(a, s - pad, e + pad)));
  }, [
    [{ file: (() => { const s = new Float32Array(RATE * 4); s.set(sine(300, 0.5), 8000); s.set(sine(300, 0.5), 48000); return wav([s]); })() }, (o) => near(frames(dec(o)), 16000 + 3200, 700)],
    [{ file: withSilence(), threshold: -30 }, (o) => near(frames(dec(o)), RATE + 1600, 700)],
  ]),
  fx("audio.trim-silence", "Trim Leading/Trailing Silence", "Cut silence at the start and end only.", [{ name: "threshold", kind: "number", value: -50, hint: "dBFS" }], "-trim", (a, i) => {
    const rs = voiced(a, Number(i.threshold ?? -50), Infinity), pad = Math.round(a.rate * 0.05);
    if (!rs.length) throw new UserError("The audio is all silence at this threshold");
    return slice(a, rs[0][0] - pad, rs[rs.length - 1][1] + pad);
  }, [
    [{ file: withSilence() }, (o) => near(frames(dec(o)), RATE + 1600, 700)],
    [{ file: (() => { const s = sine(300, 2, 0.2); s.fill(0, 0, 4000); s.fill(0, 20000); for (let k = 20000; k < 32000; k += 3) s[k] = 0.001; return wav([s]); })(), threshold: -40 }, (o) => near(frames(dec(o)), 16000 + 1600, 700)],
  ]),
  tool({
    id: "audio.convert", name: "Convert Audio", summary: "Convert between WAV, AIFF and FLAC, optionally changing bit depth.", group: "audio",
    in: [AUDIO, FORMAT, { name: "bits", kind: "choice", options: ["same", "16", "24", "32 float"], value: "same" }],
    run: (i) => {
      const a = load(i.file), f = (i.format ?? "wav") as AudioFormat, b = String(i.bits ?? "same");
      const bits = b === "same" ? (a.float ? 32 : a.bits) : parseInt(b);
      return file(`${stem(i.file.name)}.${f}`, encodeAudio({ ...a, bits, float: b === "32 float" || (b === "same" && a.float) }, f, bits), MIME[f]);
    },
    tests: [
      [{ file: tone(), format: "flac" }, (o) => (o as Bytes).name === "t.flac" && near(peak(dec(o)), 0.5, 1e-3)],
      [{ file: tone(), format: "aiff", bits: "24" }, (o) => { const a = dec(o); return a.bits === 24 && a.ch.length === 2 && near(peak(a), 0.5, 1e-3); }],
      [{ file: tone(), format: "wav", bits: "32 float" }, (o) => { const a = dec(o); return !!a.float && near(peak(a), 0.5, 1e-4); }],
    ],
  }),
  tool({
    id: "audio.to-flac", name: "Encode FLAC", summary: "Lossless FLAC from WAV or AIFF (fixed predictors, stereo decorrelation, MD5).", group: "audio", in: [AUDIO],
    run: (i) => { const a = load(i.file); return file(`${stem(i.file.name)}.flac`, writeFlac(a, a.float || a.bits > 24 ? 24 : Math.max(8, a.bits)), MIME.flac); },
    tests: [
      [{ file: tone() }, (o) => { const a = dec(o), b = decodeAudio(tone().data); return (o as Bytes).data.length < tone().data.length && a.ch.every((c, k) => c.every((x, j) => x === b.ch[k][j])); }],
      [{ file: wav([Float32Array.from(noise("pink", 5000, 3))], "n.wav", RATE, 24) }, (o) => { const a = dec(o), b = decodeAudio(wav([Float32Array.from(noise("pink", 5000, 3))], "n.wav", RATE, 24).data); return a.bits === 24 && a.ch[0].every((x, j) => x === b.ch[0][j]); }],
    ],
  }),
  tool({
    id: "audio.join", name: "Join Audio Files", summary: "Play files one after another (later files are matched to the first's rate and channels).", group: "audio",
    in: [{ name: "files", kind: "files", label: "Audio files", accept: "audio/*" }, { name: "gap", value: "0", hint: "seconds of silence between" }, KEEP],
    run: (i) => {
      const fs = (i.files ?? []) as Bytes[];
      if (fs.length < 2) throw new UserError("Pick at least two audio files");
      const first = load(fs[0]), gap = Math.round(secs(i.gap) * first.rate), parts: Audio[] = [];
      fs.forEach((f, k) => { if (k && gap) parts.push({ ...first, ch: first.ch.map(() => new Float32Array(gap)) }); parts.push(k ? conform(load(f), first) : first); });
      return save(concat(parts), fs[0], "-joined", i.format);
    },
    tests: [
      [{ files: [tone(1), wav([sine(200, 0.5, 0.5, 8000)], "b.wav", 8000)], gap: "0.25" }, (o) => { const a = dec(o); return a.ch.length === 2 && frames(a) === 16000 + 4000 + 8000; }],
      [{ files: [wav([sine(200, 0.25)], "m.wav"), tone(0.25)], format: "flac" }, (o) => { const a = dec(o); return (o as Bytes).name === "m-joined.flac" && a.ch.length === 1 && frames(a) === 8000; }],
    ],
  }),
  tool({
    id: "audio.mix", name: "Mix Two Audio Files", summary: "Overlay two tracks (voice over music); B can be turned down and the result is kept from clipping.", group: "audio",
    in: [{ ...AUDIO, name: "a", label: "Track A" }, { ...AUDIO, name: "b", label: "Track B" }, { name: "level_b", kind: "number", value: 0, hint: "dB for track B, e.g. -12 for background music" }, KEEP],
    run: (i) => {
      const a = load(i.a), b = conform(load(i.b), a), g = 10 ** ((Number(i.level_b) || 0) / 20), n = Math.max(frames(a), frames(b));
      const ch = a.ch.map((c, k) => { const o = new Float32Array(n); o.set(c); b.ch[k].forEach((x, j) => (o[j] += x * g)); return o; });
      const m = { ...a, ch }, p = peak(m);
      return save(p > 0.99 ? gain(m, 0.99 / p) : m, i.a, "-mix", i.format);
    },
    tests: [
      [{ a: wav([sine(300, 1, 0.3)]), b: wav([sine(500, 0.5, 0.3)]), level_b: -6 }, (o) => { const c = dec(o).ch[0]; return c.length === 16000 && rms(c, 0, 8000) > rms(c, 8000) * 1.1; }],
      [{ a: wav([sine(300, 0.5, 0.9)]), b: wav([sine(300, 0.5, 0.9)]) }, (o) => near(peak(dec(o)), 0.99, 0.01)],
    ],
  }),
  tool({
    id: "audio.extract-cover", name: "Extract Album Art", summary: "Save the cover image embedded in an MP3, M4A, FLAC or Ogg file.", group: "audio", in: [{ ...AUDIO, hint: "MP3, M4A, FLAC, Ogg or WAV" }],
    run: async (i) => {
      const pics = (await readTags(i.file.data)).pictures, p = pics.find((x) => x.kind === "Cover (front)") ?? pics[0];
      if (!p) throw new UserError("This file has no embedded cover art");
      return file(`${stem(i.file.name)}-cover.${p.mime.includes("png") ? "png" : p.mime.includes("gif") ? "gif" : p.mime.includes("webp") ? "webp" : "jpg"}`, p.data, p.mime);
    },
    tests: [
      [{ file: file("s.mp3", id3Fixture()) }, (o) => (o as Bytes).name === "s-cover.png" && (o as Bytes).data.length === 8],
      [{ file: file("s.flac", flacPicFixture()) }, (o) => (o as Bytes).name === "s-cover.jpg" && (o as Bytes).data[0] === 0xff],
    ],
  }),
  tool({
    id: "audio.flac-tags", name: "FLAC Tags", summary: "Read a FLAC's Vorbis comments; give edits (KEY=value per line, empty value removes) to get a re-tagged copy.", group: "audio",
    in: [{ ...AUDIO, label: "FLAC file", accept: "audio/flac" }, { name: "set", kind: "long", value: "", hint: "ARTIST=Someone\nTITLE=Song\nCOMMENT=" }],
    run: async (i) => {
      const d = i.file.data as Uint8Array;
      if (flacStart(d) < 0) throw new UserError("Not a FLAC file");
      const edits: Record<string, string> = {};
      for (const l of String(i.set ?? "").split(/\r?\n/)) { const eq = l.indexOf("="); if (eq > 0) edits[l.slice(0, eq).trim()] = l.slice(eq + 1); }
      if (Object.keys(edits).length) return file(i.file.name, setFlacTags(d, edits), MIME.flac);
      const { blocks } = flacBlocks(d), vc = blocks.find((b) => b[0] === 4), t = await readTags(d);
      return { vendor: vc ? vorbisEntries(d.subarray(vc[1], vc[1] + vc[2])).vendor : "", tags: t.tags, pictures: t.pictures.map((p) => `${p.kind}: ${p.mime}, ${p.data.length} bytes`) };
    },
    tests: [
      [{ file: file("s.flac", flacPicFixture()) }, (o) => JSON.stringify(o) === JSON.stringify({ vendor: "Utopia FLAC encoder", tags: { title: "Night Drive", artist: "Ada" }, pictures: ["Cover (front): image/jpeg, 4 bytes"] })],
      [{ file: file("s.flac", flacPicFixture()), set: "ARTIST=Bo\nALBUM=Roads\nTITLE=" }, (o) => { const d = (o as Bytes).data, { blocks } = flacBlocks(d), vc = blocks.find((b) => b[0] === 4)!; return vorbisEntries(d.subarray(vc[1], vc[1] + vc[2])).out.join() === "ARTIST=Bo,ALBUM=Roads" && blocks.filter((b) => b[0] === 6).length === 1 && frames(dec(o)) === 800; }],
    ],
  }),
  tool({
    id: "audio.waveform", name: "Waveform Image", summary: "PNG picture of the waveform, one lane per channel.", group: "audio", in: [AUDIO, { name: "size", value: "1200x240", hint: "WIDTHxHEIGHT" }, { name: "color", value: "#6d8bff" }],
    run: (i) => { const [w, h] = size(i.size, 1200, 240); return file(`${stem(i.file.name)}-waveform.png`, waveform(load(i.file), w, h, /^#[0-9a-f]{6}$/i.test(i.color ?? "") ? i.color : "#6d8bff"), "image/png"); },
    tests: [[{ file: tone(), size: "200x80" }, (o) => isPng(o, 200, 80)], [{ file: wav([sine(100, 0.1)]), size: "64x32", color: "#ff0000" }, (o) => isPng(o, 64, 32)]],
  }),
  tool({
    id: "audio.spectrogram", name: "Spectrogram", summary: "PNG spectrogram: time across, frequency up on a log scale.", group: "audio", in: [AUDIO, { name: "size", value: "1200x480", hint: "WIDTHxHEIGHT" }],
    run: (i) => { const [w, h] = size(i.size, 1200, 480); return file(`${stem(i.file.name)}-spectrogram.png`, spectrogram(load(i.file), w, h), "image/png"); },
    tests: [[{ file: tone(), size: "120x60" }, (o) => isPng(o, 120, 60)], [{ file: wav([sine(1000, 0.5)]), size: "bad" }, (o) => isPng(o, 1200, 480)]],
  }),
  tool({
    id: "audio.tone", name: "Tone Generator", summary: "A pure tone: sine, square, triangle or sawtooth (band-limited).", group: "audio",
    in: [{ name: "wave", kind: "choice", options: ["sine", "square", "triangle", "sawtooth"], value: "sine" }, { name: "frequency", kind: "number", value: 440, hint: "Hz" }, { name: "duration", value: "3", hint: "seconds" }, { name: "volume", kind: "number", value: 50, hint: "0-100" }, FORMAT],
    run: (i) => {
      const f = Number(i.frequency ?? 440), rate = 44100, n = Math.round(secs(i.duration, 3) * rate);
      if (!(f > 0 && f < rate / 2)) throw new UserError("Frequency must be between 1 and 22049 Hz");
      return save(gen([osc((i.wave ?? "sine") as Wave, n, rate, () => f, Number(i.volume ?? 50) / 100)], rate), undefined, `-${i.wave ?? "sine"}-${f}hz`, i.format ?? "wav");
    },
    tests: [
      [{ wave: "sine", frequency: 1000, duration: "0.5" }, (o) => { const a = dec(o); return (o as Bytes).name === "audio-sine-1000hz.wav" && frames(a) === 22050 && near(pitchOf(a.ch[0], 44100), 1000, 3) && near(peak(a), 0.5, 0.01); }],
      [{ wave: "square", frequency: 220, duration: "0.2", format: "flac" }, (o) => { const a = dec(o); return near(pitchOf(a.ch[0], 44100), 220, 6) && rms(a.ch[0]) > 0.4; }],
    ],
  }),
  tool({
    id: "audio.sweep", name: "Frequency Sweep", summary: "A sine gliding between two frequencies (logarithmic or linear).", group: "audio",
    in: [{ name: "start", kind: "number", value: 20, hint: "Hz" }, { name: "end", kind: "number", value: 20000, hint: "Hz" }, { name: "duration", value: "10", hint: "seconds" }, { name: "curve", kind: "choice", options: ["log", "linear"], value: "log" }, FORMAT],
    run: (i) => {
      const rate = 48000, a = Number(i.start ?? 20), b = Number(i.end ?? 20000), n = Math.round(secs(i.duration, 10) * rate);
      if (!(a > 0 && b > 0 && a < rate / 2 && b < rate / 2)) throw new UserError("Frequencies must be between 1 and 23999 Hz");
      return save(gen([osc("sine", n, rate, i.curve === "linear" ? (k) => a + ((b - a) * k) / n : (k) => a * (b / a) ** (k / n))], rate), undefined, `-sweep-${a}-${b}`, i.format ?? "wav");
    },
    tests: [[{ start: 100, end: 1000, duration: "1", curve: "linear" }, (o) => { const c = dec(o).ch[0]; return near(pitchOf(c.subarray(0, 4800), 48000), 145, 15) && near(pitchOf(c.subarray(43200), 48000), 955, 25); }],
      [{ start: 100, end: 1600, duration: "1" }, (o) => { const c = dec(o).ch[0]; return near(pitchOf(c.subarray(23000, 25000), 48000), 400, 25); }]],
  }),
  tool({
    id: "audio.binaural", name: "Binaural Beats", summary: "A different sine in each ear; the brain hears their difference as a beat (use headphones).", group: "audio",
    in: [{ name: "left", kind: "number", value: 200, hint: "Hz" }, { name: "right", kind: "number", value: 210, hint: "Hz" }, { name: "duration", value: "60", hint: "seconds or m:ss" }, { name: "volume", kind: "number", value: 30, hint: "0-100" }, FORMAT],
    run: (i) => {
      const rate = 44100, n = Math.round(secs(i.duration, 60) * rate), l = Number(i.left ?? 200), r = Number(i.right ?? 210), v = Number(i.volume ?? 30) / 100, ramp = Math.min(n / 2, rate);
      const env = (c: Float32Array) => c.map((x, k) => x * Math.min(1, k / ramp, (n - k) / ramp));
      return save(gen([env(osc("sine", n, rate, () => l, v)), env(osc("sine", n, rate, () => r, v))], rate), undefined, `-binaural-${Math.abs(r - l)}hz`, i.format ?? "wav");
    },
    tests: [[{ left: 200, right: 210, duration: "2" }, (o) => { const a = dec(o); return a.ch.length === 2 && near(pitchOf(a.ch[0], 44100), 200, 3) && near(pitchOf(a.ch[1], 44100), 210, 3); }],
      [{ left: 300, right: 304, duration: "3", volume: 50, format: "flac" }, (o) => { const a = dec(o); return Math.abs(a.ch[0][0]) < 0.01 && near(peak(a), 0.5, 0.01) && near(pitchOf(a.ch[1], 44100), 304, 3); }]],
  }),
  tool({
    id: "audio.noise", name: "White / Pink / Brown Noise", summary: "Coloured noise for sleep, focus or testing.", group: "audio",
    in: [{ name: "color", kind: "choice", options: ["white", "pink", "brown", "blue", "violet"], value: "pink" }, { name: "duration", value: "60", hint: "seconds or m:ss" }, { name: "volume", kind: "number", value: 25, hint: "0-100" }, FORMAT],
    run: (i) => {
      const rate = 44100, n = Math.round(secs(i.duration, 60) * rate), c = (i.color ?? "pink") as Colour, v = Number(i.volume ?? 25) / 100;
      return save(gen([noise(c, n, 1, v), noise(c, n, 2, v)], rate), undefined, `-${c}-noise`, i.format ?? "wav");
    },
    tests: [
      [{ color: "white", duration: "0.5" }, (o) => { const a = dec(o); return a.ch.length === 2 && frames(a) === 22050 && rms(a.ch[0]) > 0.1; }],
      [{ color: "brown", duration: "1" }, (o) => { const c = dec(o).ch[0]; let d = 0; for (let k = 1; k < c.length; k++) d += Math.abs(c[k] - c[k - 1]); return d / c.length < rms(c) / 5; }],
    ],
  }),
  tool({
    id: "dtmf-generator", name: "DTMF Tone Generator", summary: "Phone keypad tones for a string of digits (0-9, *, #, A-D; a comma pauses).", group: "audio",
    in: [{ name: "digits", value: "555-0134" }, { name: "tone_ms", kind: "number", value: 120 }, { name: "gap_ms", kind: "number", value: 80 }],
    run: (i) => file(`dtmf-${String(i.digits ?? "").replace(/[^0-9A-D*#]/gi, "").replace(/\*/g, "star").replace(/#/g, "hash")}.wav`, writeWav(gen([dtmf(String(i.digits ?? ""), Number(i.tone_ms ?? 120), Number(i.gap_ms ?? 80))], 8000)), "audio/wav"),
    tests: [
      [{ digits: "1#", tone_ms: 100, gap_ms: 50 }, (o) => {
        const c = dec(o).ch[0], goertzel = (s: Float32Array, f: number) => { const w = (2 * Math.PI * f) / 8000; let a = 0, b = 0; for (const x of s) { const t = x + 2 * Math.cos(w) * a - b; b = a; a = t; } return Math.sqrt(a * a + b * b - 2 * Math.cos(w) * a * b); };
        const one = c.subarray(0, 800), hash = c.subarray(1200, 2000);
        return c.length === 2400 && goertzel(one, 697) > 10 * goertzel(one, 941) && goertzel(one, 1209) > 10 * goertzel(one, 1477) && goertzel(hash, 941) > 10 * goertzel(hash, 697) && goertzel(hash, 1477) > 10 * goertzel(hash, 1209);
      }],
      [{ digits: "1,1" }, (o) => { const c = dec(o).ch[0]; return c.length === 3 * 1600 && rms(c, 1600, 3200) === 0 && rms(c, 3200, 4160) > 0.2; }],
    ],
  }),
  tool({
    id: "metronome", name: "Metronome", summary: "A click track at a tempo, accenting the first beat of each bar.", group: "audio",
    in: [{ name: "bpm", kind: "number", value: 100 }, { name: "beats", kind: "number", value: 4, hint: "per bar" }, { name: "bars", kind: "number", value: 16 }],
    run: (i) => {
      const bpm = Number(i.bpm ?? 100), beats = Math.max(1, Math.round(Number(i.beats ?? 4))), bars = Math.max(1, Math.round(Number(i.bars ?? 16)));
      if (!(bpm >= 20 && bpm <= 400)) throw new UserError("BPM must be 20-400");
      return file(`metronome-${bpm}bpm-${beats}-4.wav`, writeWav(gen([metronome(bpm, beats, bars)], 44100)), "audio/wav");
    },
    tests: [[{ bpm: 120, beats: 3, bars: 2 }, (o) => { const c = dec(o).ch[0], at = (k: number) => peak({ rate: 44100, bits: 16, ch: [c.subarray(k * 22050, k * 22050 + 1000)] }); return c.length === 6 * 22050 && at(0) > 0.5 && at(1) > 0.5 && rms(c, 3000, 22000) === 0 && pitchOf(c.subarray(0, 1300), 44100) > pitchOf(c.subarray(22050, 23350), 44100); }],
      [{ bpm: 60, beats: 4, bars: 1 }, (o) => (o as Bytes).name === "metronome-60bpm-4-4.wav" && dec(o).ch[0].length === 4 * 44100]],
  }),
  tool({
    id: "organize-tag-recordings-in-a-local-library", name: "Organize Music by Tags", summary: "File tracks into Artist/Album folders named from their tags, as a zip with an index.csv.", group: "audio",
    in: [{ name: "files", kind: "files", label: "Tracks", accept: "audio/*" }, { name: "pattern", value: "{artist}/{album}/{track} {title}", hint: "fields: artist album title track year genre disc" }],
    run: async (i) => {
      const fs = (i.files ?? []) as Bytes[];
      if (!fs.length) throw new UserError("Pick some audio files");
      return file("library.zip", (await organize(fs, String(i.pattern || "{artist}/{album}/{track} {title}"))).zip, "application/zip");
    },
    tests: [
      [{ files: [file("a.mp3", id3Fixture()), file("b.flac", flacPicFixture()), file("memo.wav", writeWav(gen([sine(100, 0.01)], RATE)))] }, (o) => {
        const es = readZip((o as Bytes).data), csv = str(es.find((e) => e.path === "index.csv")!.read()).split("\n");
        return es.map((e) => e.path).join("|") === "Ada-Lin/Blue/03 Rain.mp3|Ada/Unknown Album/Night Drive.flac|Unknown Artist/Unknown Album/memo.wav|index.csv" && csv[1] === "a.mp3,Ada-Lin/Blue/03 Rain.mp3,Ada/Lin,Blue,03,Rain";
      }],
      [{ files: [file("x.flac", flacPicFixture()), file("y.flac", flacPicFixture())], pattern: "{genre}/{title}" }, (o) => readZip((o as Bytes).data).map((e) => e.path).join("|") === "Unknown Genre/Night Drive.flac|Unknown Genre/Night Drive (2).flac|index.csv"],
    ],
  }),
];

function size(v: unknown, w: number, h: number): [number, number] {
  const m = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(String(v ?? "").trim());
  if (!m) return [w, h];
  const W = +m[1], H = +m[2];
  if (W < 16 || H < 16 || W > 8000 || H > 4000) throw new UserError("Size must be between 16x16 and 8000x4000");
  return [W, H];
}
function isPng(o: unknown, w: number, h: number) { const d = (o as Bytes).data, v = new DataView(d.buffer, d.byteOffset); return d[1] === 0x50 && v.getUint32(16) === w && v.getUint32(20) === h; }

// ID3v2.3 tag with title/artist/album/track and an 8-byte PNG-signature "cover", followed by an MPEG frame header.
function id3Fixture() {
  const frame = (id: string, body: number[]) => [...utf8(id), 0, 0, 0, body.length, 0, 0, ...body];
  const text = (s: string) => [0, ...utf8(s)];
  const body = [...frame("TIT2", text("Rain")), ...frame("TPE1", text("Ada/Lin")), ...frame("TALB", text("Blue")), ...frame("TRCK", text("3/9")), ...frame("APIC", [0, ...utf8("image/png"), 0, 3, 0, 0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])];
  return Uint8Array.from([...utf8("ID3"), 3, 0, 0, 0, 0, body.length >> 7, body.length & 127, ...body, 0xff, 0xfb, 0x90, 0x64]);
}
// FLAC (800 samples) tagged TITLE/ARTIST with a 4-byte JPEG-signature front cover.
function flacPicFixture() {
  const f = setFlacTags(writeFlac(gen([sine(500, 0.05)], RATE)), { TITLE: "Night Drive", ARTIST: "Ada" }), { blocks, audio } = flacBlocks(f);
  const mime = utf8("image/jpeg"), img = [0xff, 0xd8, 0xff, 0xe0], pic = new Uint8Array(32 + mime.length + img.length), v = new DataView(pic.buffer);
  v.setUint32(0, 3); v.setUint32(4, mime.length); pic.set(mime, 8); v.setUint32(28 + mime.length, img.length); pic.set(img, 32 + mime.length);
  const last = blocks[blocks.length - 1], out = new Uint8Array(f.length + 4 + pic.length);
  out.set(f.subarray(0, audio)); out[last[1] - 4] &= 0x7f;
  out.set([0x86, 0, pic.length >> 8, pic.length & 255], audio); out.set(pic, audio + 4); out.set(f.subarray(audio), audio + 4 + pic.length);
  return out;
}
