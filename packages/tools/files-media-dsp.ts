// Audio signal processing on planar Float32 channels: FFT, resampling, filters, reverb, time-stretch, loudness,
// silence detection, noise reduction, generators and pictures (waveform, spectrogram).
import { png, type Audio } from "./files-media-pcm";

/** In-place radix-2 complex FFT (n a power of two); `inv` for the inverse (unscaled). */
export function fft(re: Float64Array, im: Float64Array, inv = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inv ? 2 : -2) * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
const hann = (n: number) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));

const map = (a: Audio, f: (c: Float32Array, k: number) => Float32Array): Audio => ({ ...a, ch: a.ch.map(f) });
export const gain = (a: Audio, g: number) => map(a, (c) => c.map((x) => x * g));
export const peak = (a: Audio) => a.ch.reduce((m, c) => c.reduce((mm, x) => Math.max(mm, Math.abs(x)), m), 0);
export const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));

/** Band-limited (windowed-sinc, Blackman) resampling to a new rate, from a 512-phase kernel table. */
export function resample(a: Audio, rate: number, taps = 32): Audio {
  if (rate === a.rate) return a;
  const ratio = rate / a.rate, cut = Math.min(1, ratio), half = Math.ceil(taps / cut), W = 2 * half, P = 512;
  const table = new Float32Array((P + 1) * W); // table[p][j]: weight of sample c0 - half + 1 + j at fraction p / P
  for (let p = 0; p <= P; p++) {
    let w = 0;
    for (let j = 0; j < W; j++) {
      const x = p / P + half - 1 - j, px = Math.PI * x * cut;
      const v = Math.abs(x) >= half ? 0 : (x === 0 ? 1 : Math.sin(px) / px) * (0.42 + 0.5 * Math.cos((Math.PI * x) / half) + 0.08 * Math.cos((2 * Math.PI * x) / half));
      table[p * W + j] = v; w += v;
    }
    for (let j = 0; j < W; j++) table[p * W + j] /= w;
  }
  return { ...a, rate, ch: a.ch.map((c) => {
    const n = Math.floor(c.length * ratio), out = new Float32Array(n), len = c.length;
    for (let i = 0; i < n; i++) {
      const t = i / ratio, c0 = Math.floor(t), f = (t - c0) * P, p = Math.floor(f), mix = f - p, base = c0 - half + 1;
      let s0 = 0, s1 = 0;
      for (let j = 0, r0 = p * W, r1 = r0 + W; j < W; j++) { const k = base + j; if (k < 0 || k >= len) continue; s0 += c[k] * table[r0 + j]; s1 += c[k] * table[r1 + j]; }
      out[i] = s0 + (s1 - s0) * mix;
    }
    return out;
  }) };
}

/** RBJ cookbook biquad. */
export function biquad(type: "lowshelf" | "highshelf" | "peak" | "highpass" | "lowpass", f0: number, rate: number, gainDb = 0, q = Math.SQRT1_2) {
  const A = 10 ** (gainDb / 40), w = (2 * Math.PI * f0) / rate, cw = Math.cos(w), sw = Math.sin(w), al = sw / (2 * q), sa = 2 * Math.sqrt(A) * al;
  let b: number[], a: number[];
  if (type === "lowshelf") { b = [A * (A + 1 - (A - 1) * cw + sa), 2 * A * (A - 1 - (A + 1) * cw), A * (A + 1 - (A - 1) * cw - sa)]; a = [A + 1 + (A - 1) * cw + sa, -2 * (A - 1 + (A + 1) * cw), A + 1 + (A - 1) * cw - sa]; }
  else if (type === "highshelf") { b = [A * (A + 1 + (A - 1) * cw + sa), -2 * A * (A - 1 + (A + 1) * cw), A * (A + 1 + (A - 1) * cw - sa)]; a = [A + 1 - (A - 1) * cw + sa, 2 * (A - 1 - (A + 1) * cw), A + 1 - (A - 1) * cw - sa]; }
  else if (type === "peak") { b = [1 + al * A, -2 * cw, 1 - al * A]; a = [1 + al / A, -2 * cw, 1 - al / A]; }
  else if (type === "highpass") { b = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2]; a = [1 + al, -2 * cw, 1 - al]; }
  else { b = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2]; a = [1 + al, -2 * cw, 1 - al]; }
  return { b: b.map((x) => x / a[0]), a: [1, a[1] / a[0], a[2] / a[0]] };
}
export function filter(c: Float32Array, f: { b: number[]; a: number[] }) {
  const out = new Float32Array(c.length), [b0, b1, b2] = f.b, [, a1, a2] = f.a;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < c.length; i++) { const x = c[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; out[i] = y; }
  return out;
}

/** Freeverb: 8 damped combs and 4 allpasses per channel, the right channel's delays spread by 23 samples. */
export function reverb(a: Audio, amount: number): Audio {
  const s = a.rate / 44100, room = 0.7 + 0.28 * amount, damp = 0.2 + 0.3 * (1 - amount), wet = 0.15 + 0.35 * amount, dry = 1 - 0.4 * amount;
  const COMB = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617], AP = [556, 441, 341, 225], tail = Math.round(a.rate * (0.5 + 2.5 * amount));
  const chs = a.ch.length === 1 ? [a.ch[0], a.ch[0]] : a.ch;
  return { ...a, ch: chs.map((c, k) => {
    const n = c.length + tail, out = new Float32Array(n), spread = k % 2 ? 23 : 0;
    const combs = COMB.map((l) => ({ buf: new Float32Array(Math.round((l + spread) * s)), i: 0, f: 0 })), aps = AP.map((l) => ({ buf: new Float32Array(Math.round((l + spread) * s)), i: 0 }));
    for (let i = 0; i < n; i++) {
      const x = (i < c.length ? c[i] : 0) * 0.015;
      let y = 0;
      for (const cb of combs) { const o = cb.buf[cb.i]; cb.f = o * (1 - damp) + cb.f * damp; cb.buf[cb.i] = x + cb.f * room; if (++cb.i >= cb.buf.length) cb.i = 0; y += o; }
      for (const ap of aps) { const o = ap.buf[ap.i]; ap.buf[ap.i] = y + o * 0.5; if (++ap.i >= ap.buf.length) ap.i = 0; y = o - y; }
      out[i] = (i < c.length ? c[i] * dry : 0) + y * wet * 3;
    }
    return out;
  }) };
}

/** WSOLA time-stretch: output lasts 1/factor as long, pitch unchanged. */
export function tempo(a: Audio, factor: number): Audio {
  const W = Math.round(a.rate * 0.03) & ~1, H = W / 2, tol = Math.round(a.rate * 0.01), win = hann(W), mono = a.ch.length === 1 ? a.ch[0] : a.ch[0].map((_, i) => a.ch.reduce((s, c) => s + c[i], 0) / a.ch.length);
  const n = a.ch[0].length, outN = Math.floor(n / factor), outs = a.ch.map(() => new Float32Array(outN + W)), norm = new Float32Array(outN + W);
  let prev = 0;
  for (let o = 0; o < outN; o += H) {
    const nominal = Math.round(o * factor);
    let best = Math.min(Math.max(0, nominal), Math.max(0, n - W)), bestScore = -Infinity;
    if (o > 0) { // align with the natural continuation of the previous segment
      const target = prev + H, score = (p: number, step: number) => { let s = 0; for (let i = 0; i < H; i += step) s += mono[p + i] * mono[target + i] || 0; return s; };
      const look = (from: number, to: number, by: number, step: number) => { for (let p = from; p <= to; p += by) if (p >= 0 && p + W <= n) { const v = score(p, step); if (v > bestScore) { bestScore = v; best = p; } } };
      look(nominal - tol, nominal + tol, 4, 4); // coarse, then refine around the winner
      const c = best; bestScore = -Infinity; look(c - 3, c + 3, 1, 2);
    }
    for (let i = 0; i < W && o + i < outN + W; i++) {
      const w = win[i];
      for (let c = 0; c < outs.length; c++) outs[c][o + i] += (a.ch[c][best + i] ?? 0) * w;
      norm[o + i] += w;
    }
    prev = best;
  }
  return { ...a, ch: outs.map((c) => c.subarray(0, outN).map((x, i) => (norm[i] > 1e-3 ? x / norm[i] : x))) };
}

/** EBU R128 integrated loudness (LUFS) with K-weighting and the two gates. */
export function loudness(a: Audio) {
  const r = a.rate;
  // K-weighting for any rate (the BS.1770 stage-1 shelf and stage-2 high-pass, by bilinear transform).
  let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196, k = Math.tan((Math.PI * f0) / r);
  const Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416, a0 = 1 + k / Q + k * k;
  const pre = { b: [(Vh + (Vb * k) / Q + k * k) / a0, (2 * (k * k - Vh)) / a0, (Vh - (Vb * k) / Q + k * k) / a0], a: [1, (2 * (k * k - 1)) / a0, (1 - k / Q + k * k) / a0] };
  f0 = 38.13547087602444; Q = 0.5003270373238773; k = Math.tan((Math.PI * f0) / r);
  const rlb = { b: [1, -2, 1], a: [1, (2 * (k * k - 1)) / (1 + k / Q + k * k), (1 - k / Q + k * k) / (1 + k / Q + k * k)] };
  const w = a.ch.map((c) => filter(filter(c, pre), rlb)), block = Math.round(0.4 * r), step = Math.round(0.1 * r), weights = a.ch.length === 6 ? [1, 1, 1, 0, 1.41, 1.41] : a.ch.map(() => 1); // 5.1: LFE ignored, surrounds +1.5 dB
  const ms: number[] = [];
  for (let s = 0; s + block <= w[0].length; s += step) {
    let sum = 0;
    w.forEach((c, i) => { let e = 0; for (let j = s; j < s + block; j++) e += c[j] * c[j]; sum += (weights[i] * e) / block; });
    ms.push(sum);
  }
  const L = (m: number) => -0.691 + 10 * Math.log10(m), mean = (xs: number[]) => xs.reduce((x, y) => x + y, 0) / xs.length;
  const abs = ms.filter((m) => L(m) > -70);
  if (!abs.length) return -Infinity;
  const rel = L(mean(abs)) - 10, gated = abs.filter((m) => L(m) > rel);
  return L(mean(gated));
}

/** Sample ranges louder than `thresholdDb` (20 ms RMS frames), with short gaps bridged. */
export function voiced(a: Audio, thresholdDb: number, minGap = 0.3): [number, number][] {
  const fr = Math.max(1, Math.round(a.rate * 0.02)), n = a.ch[0].length, on: boolean[] = [];
  for (let s = 0; s < n; s += fr) {
    let e = 0, m = 0;
    for (const c of a.ch) for (let i = s; i < Math.min(n, s + fr); i++) { e += c[i] * c[i]; m++; }
    on.push(db(Math.sqrt(e / m)) > thresholdDb);
  }
  const out: [number, number][] = [];
  on.forEach((v, i) => { if (!v) return; const s = i * fr, e = Math.min(n, s + fr), last = out[out.length - 1]; if (last && s - last[1] <= minGap * a.rate) last[1] = e; else out.push([s, e]); });
  return out;
}
export const slice = (a: Audio, s: number, e: number): Audio => ({ ...a, ch: a.ch.map((c) => c.slice(Math.max(0, s), Math.max(0, e))) });
export function concat(parts: Audio[]): Audio {
  const n = parts.reduce((s, p) => s + p.ch[0].length, 0), ch = parts[0].ch.map(() => new Float32Array(n));
  let o = 0;
  for (const p of parts) { ch.forEach((c, k) => c.set(p.ch[k] ?? p.ch[0], o)); o += p.ch[0].length; }
  return { ...parts[0], ch };
}
/** Same rate and channel count as `like` (upmix by copying, downmix by averaging). */
export function conform(a: Audio, like: Audio): Audio {
  const r = resample(a, like.rate), n = like.ch.length;
  if (r.ch.length === n) return r;
  const mono = r.ch[0].map((_, i) => r.ch.reduce((s, c) => s + c[i], 0) / r.ch.length);
  return { ...r, ch: Array.from({ length: n }, () => mono.slice()) };
}

/** Spectral gating: learn a noise floor from the quietest 10% of frames, then attenuate bins near that floor. */
export function denoise(a: Audio, strength = 1): Audio {
  const N = 2048, H = N / 4, win = hann(N), floorGain = 0.1 ** strength;
  return { ...a, ch: a.ch.map((c) => {
    const starts: number[] = [], energy: number[] = [];
    for (let s = -N + H; s < c.length; s += H) { let e = 0; for (let i = Math.max(0, s); i < Math.min(c.length, s + N); i++) e += c[i] * c[i]; starts.push(s); energy.push(e); }
    const spectrum = (s: number) => { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = (c[s + i] ?? 0) * win[i]; fft(re, im); return { re, im }; };
    const all = starts.map((s, k) => [energy[k], s]), whole = all.filter(([, s]) => s >= 0 && s + N <= c.length), quiet = (whole.length ? whole : all).sort((x, y) => x[0] - y[0]).slice(0, Math.max(1, Math.ceil((whole.length || all.length) * 0.1))), floor = new Float64Array(N / 2 + 1);
    for (const [, s] of quiet) { const f = spectrum(s); for (let b = 0; b <= N / 2; b++) floor[b] += Math.hypot(f.re[b], f.im[b]) / quiet.length; }
    const out = new Float32Array(c.length), norm = new Float32Array(c.length), prev = new Float64Array(N / 2 + 1).fill(1);
    for (const s of starts) {
      const f = spectrum(s);
      for (let b = 0; b <= N / 2; b++) {
        const mag = Math.hypot(f.re[b], f.im[b]), t = floor[b] * (1.5 + strength);
        const g = 0.6 * (mag <= t ? floorGain : 1 - (t / mag) * (1 - floorGain) * 0.5) + 0.4 * prev[b]; // smoothed over time against musical noise
        prev[b] = g; f.re[b] *= g; f.im[b] *= g;
        if (b && b < N / 2) { f.re[N - b] = f.re[b]; f.im[N - b] = -f.im[b]; }
      }
      fft(f.re, f.im, true);
      for (let i = 0; i < N; i++) { const j = s + i; if (j >= 0 && j < c.length) { out[j] += (f.re[i] / N) * win[i]; norm[j] += win[i] * win[i]; } }
    }
    return out.map((x, i) => (norm[i] > 1e-6 ? x / norm[i] : 0));
  }) };
}

// ---------- generators ----------

export type Wave = "sine" | "square" | "triangle" | "sawtooth";
const polyblep = (t: number, dt: number) => (t < dt ? ((t /= dt), t + t - t * t - 1) : t > 1 - dt ? ((t = (t - 1) / dt), t * t + t + t + 1) : 0);
/** Band-limited oscillator: phase increments per sample from `freq(i)`. */
export function osc(wave: Wave, n: number, rate: number, freq: (i: number) => number, amp = 0.5) {
  const out = new Float32Array(n);
  let ph = 0, tri = 0;
  for (let i = 0; i < n; i++) {
    const dt = freq(i) / rate;
    let v: number;
    if (wave === "sine") v = Math.sin(2 * Math.PI * ph);
    else if (wave === "sawtooth") v = 2 * ph - 1 - polyblep(ph, dt);
    else {
      v = (ph < 0.5 ? 1 : -1) + polyblep(ph, dt) - polyblep((ph + 0.5) % 1, dt);
      if (wave === "triangle") { tri = dt * 4 * v + (1 - dt * 0.01) * tri; v = tri; }
    }
    out[i] = v * amp;
    ph += dt;
    ph -= Math.floor(ph);
  }
  return out;
}
export type Colour = "white" | "pink" | "brown" | "blue" | "violet";
/** Coloured noise from a seeded generator (so results repeat). */
export function noise(colour: Colour, n: number, seed = 1, amp = 0.5) {
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 2147483648 - 1; };
  const out = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0, prev = 0, prev2 = 0;
  for (let i = 0; i < n; i++) {
    const w = rnd();
    let v: number;
    if (colour === "white") v = w;
    else if (colour === "pink") { // Paul Kellet's refined filter
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      v = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
    } else if (colour === "brown") { br = (br + 0.02 * w) / 1.02; v = br * 3.5; }
    else if (colour === "blue") { v = (w - prev) * 0.5; prev = w; }
    else { v = (w - 2 * prev + prev2) * 0.25; prev2 = prev; prev = w; }
    out[i] = Math.max(-1, Math.min(1, v)) * amp * 2;
  }
  return out;
}

// ---------- pictures ----------

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** Waveform picture: min/max per pixel column, one lane per channel. */
export function waveform(a: Audio, w: number, h: number, fg = "#6d8bff", bg = "#0f1420") {
  const px = new Uint8Array(w * h * 4), [fr, fgc, fb] = hex(fg), [br, bgc, bb] = hex(bg), lane = h / a.ch.length, n = a.ch[0].length;
  for (let i = 0; i < w * h; i++) px.set([br, bgc, bb, 255], i * 4);
  a.ch.forEach((c, k) => {
    const mid = lane * k + lane / 2;
    for (let x = 0; x < w; x++) {
      const s = Math.floor((x * n) / w), e = Math.max(s + 1, Math.floor(((x + 1) * n) / w));
      let lo = 0, hi = 0;
      for (let i = s; i < Math.min(e, n); i++) { lo = Math.min(lo, c[i]); hi = Math.max(hi, c[i]); }
      const y0 = Math.max(Math.floor(lane * k), Math.round(mid - (hi * lane) / 2)), y1 = Math.min(Math.ceil(lane * (k + 1)) - 1, Math.round(mid - (lo * lane) / 2));
      for (let y = y0; y <= Math.max(y0, y1); y++) px.set([fr, fgc, fb, 255], (y * w + x) * 4);
    }
  });
  return png(w, h, px);
}

const MAGMA = ["#000004", "#1c1044", "#4f127b", "#812581", "#b5367a", "#e55064", "#fb8761", "#fec287", "#fcfdbf"].map(hex);
const magma = (t: number) => { const x = Math.max(0, Math.min(1, t)) * (MAGMA.length - 1), i = Math.min(MAGMA.length - 2, Math.floor(x)), f = x - i; return MAGMA[i].map((v, k) => Math.round(v + (MAGMA[i + 1][k] - v) * f)); };
/** Spectrogram picture: time across, frequency up (log scale), 90 dB of range. */
export function spectrogram(a: Audio, w: number, h: number) {
  const N = 2048, win = hann(N), mono = a.ch[0].map((_, i) => a.ch.reduce((s, c) => s + c[i], 0) / a.ch.length), n = mono.length, px = new Uint8Array(w * h * 4);
  const fMin = 20, fMax = a.rate / 2, binOf = (y: number) => ((fMin * (fMax / fMin) ** (1 - y / (h - 1))) / a.rate) * N;
  const cols: Float64Array[] = [];
  let top = -Infinity;
  for (let x = 0; x < w; x++) {
    const s = Math.floor((x * Math.max(0, n - N)) / Math.max(1, w - 1)), re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = (mono[s + i] ?? 0) * win[i];
    fft(re, im);
    const col = new Float64Array(h);
    for (let y = 0; y < h; y++) { const b = Math.min(N / 2, Math.round(binOf(y))); col[y] = db(Math.hypot(re[b], im[b]) / (N / 4)); top = Math.max(top, col[y]); }
    cols.push(col);
  }
  cols.forEach((col, x) => col.forEach((v, y) => px.set([...magma((v - top + 90) / 90), 255], (y * w + x) * 4)));
  return png(w, h, px);
}
