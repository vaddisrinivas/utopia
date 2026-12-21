// bzip2: Burrows–Wheeler block sorting, move-to-front, run-length and multi-table Huffman coding, both directions.
import { UserError } from "@utopia/util/say";
import { BitRM, BitWM, Buf, Huff, canonCodes, crc32b, huffLengths } from "./files-media-codec";

const BLOCK = 0x314159265359, EOS = 0x177245385090;

/** Decodes .bz2 (concatenated streams too), checking every block CRC. */
export function bunzip2(d: Uint8Array) {
  const out = new Buf(d.length * 5), br = new BitRM(d);
  while (br.pos >> 3 < d.length - 4) {
    if (br.bits(24) !== 0x425a68) throw new UserError("Not a bzip2 file");
    const level = br.bits(8) - 48;
    if (level < 1 || level > 9) throw new UserError("Not a bzip2 file");
    const tt = new Uint32Array(level * 100000), ll = new Uint8Array(level * 100000);
    let combined = 0;
    for (;;) {
      const magic = br.bits(48), crc = br.bits(32);
      if (magic === EOS) {
        if (crc !== combined) throw new UserError("bzip2 stream CRC mismatch");
        br.pos = (br.pos + 7) & ~7;
        break;
      }
      if (magic !== BLOCK) throw new UserError("Corrupt bzip2 data");
      if (br.bit()) throw new UserError("Randomised bzip2 blocks are not supported");
      const origPtr = br.bits(24), seq: number[] = [], used = br.bits(16);
      for (let i = 0; i < 16; i++) if (used & (0x8000 >> i)) { const m = br.bits(16); for (let j = 0; j < 16; j++) if (m & (0x8000 >> j)) seq.push(i * 16 + j); }
      const alpha = seq.length + 2, nGroups = br.bits(3), nSel = br.bits(15), sel = new Uint8Array(nSel), mtfG = [0, 1, 2, 3, 4, 5];
      for (let i = 0; i < nSel; i++) { let j = 0; while (br.bit()) if (++j >= nGroups) throw new UserError("Corrupt bzip2 data"); const v = mtfG[j]; mtfG.splice(j, 1); mtfG.unshift(v); sel[i] = v; }
      const trees: Huff[] = [];
      for (let t = 0; t < nGroups; t++) {
        const len = new Uint8Array(alpha);
        let c = br.bits(5);
        for (let s = 0; s < alpha; s++) { while (br.bit()) c += br.bit() ? -1 : 1; if (c < 1 || c > 20) throw new UserError("Corrupt bzip2 data"); len[s] = c; }
        trees.push(new Huff(len));
      }
      const yy = seq.map((_, i) => i), bit = () => br.bit(), EOB = alpha - 1;
      let n = 0, g = 0, left = 0, tree = trees[0], run = 0, N = 1;
      for (;;) {
        if (!left--) { if (g >= nSel) throw new UserError("Corrupt bzip2 data"); tree = trees[sel[g++]]; left = 49; }
        const s = tree.read(bit);
        if (s <= 1) { run += N << s; N <<= 1; continue; }
        if (run) { if (n + run > ll.length) throw new UserError("Corrupt bzip2 data"); ll.fill(seq[yy[0]], n, n + run); n += run; run = 0; N = 1; }
        if (s === EOB) break;
        const v = yy[s - 1];
        yy.copyWithin(1, 0, s - 1); yy[0] = v;
        if (n >= ll.length) throw new UserError("Corrupt bzip2 data");
        ll[n++] = seq[v];
      }
      if (origPtr >= n) throw new UserError("Corrupt bzip2 data");
      const cft = new Uint32Array(256);
      for (let i = 0; i < n; i++) cft[ll[i]]++;
      for (let i = 0, s = 0; i < 256; i++) { const c = cft[i]; cft[i] = s; s += c; }
      for (let i = 0; i < n; i++) tt[cft[ll[i]]++] = i;
      const start = out.n;
      let p = tt[origPtr], last = -1, same = 0;
      for (let k = 0; k < n; k++) {
        const ch = ll[p];
        p = tt[p];
        if (same === 4) { for (let r = 0; r < ch; r++) out.byte(last); same = 0; last = -1; continue; }
        out.byte(ch);
        same = ch === last ? same + 1 : 1;
        last = ch;
      }
      const got = crc32b(out.a, start, out.n);
      if (got !== crc) throw new UserError("bzip2 block CRC mismatch");
      combined = (((combined << 1) | (combined >>> 31)) ^ got) >>> 0;
    }
  }
  return out.done();
}

/** Sorted rotations of a block (prefix doubling with counting sorts). */
function rotations(s: Uint8Array): Int32Array {
  const n = s.length, sa = new Int32Array(n), sa2 = new Int32Array(n);
  let rank = new Int32Array(n), tmp = new Int32Array(n), cnt = new Int32Array(Math.max(256, n) + 1);
  for (let i = 0; i < n; i++) cnt[s[i]]++;
  for (let i = 1; i < 256; i++) cnt[i] += cnt[i - 1];
  for (let i = n - 1; i >= 0; i--) sa[--cnt[s[i]]] = i;
  for (let i = 0; i < n; i++) rank[i] = s[i];
  let classes = 256;
  for (let k = 1; k < n; k <<= 1) {
    for (let j = 0; j < n; j++) { const v = sa[j] - k; sa2[j] = v < 0 ? v + n : v; }
    cnt.fill(0, 0, classes + 1);
    for (let j = 0; j < n; j++) cnt[rank[sa2[j]]]++;
    for (let i = 1; i < classes; i++) cnt[i] += cnt[i - 1];
    for (let j = n - 1; j >= 0; j--) sa[--cnt[rank[sa2[j]]]] = sa2[j];
    tmp[sa[0]] = 0;
    classes = 1;
    for (let j = 1; j < n; j++) {
      const a = sa[j], b = sa[j - 1], a2 = a + k < n ? a + k : a + k - n, b2 = b + k < n ? b + k : b + k - n;
      if (rank[a] !== rank[b] || rank[a2] !== rank[b2]) classes++;
      tmp[a] = classes - 1;
    }
    [rank, tmp] = [tmp, rank];
    if (classes === n) break;
  }
  return sa;
}

function writeBlock(w: BitWM, block: Uint8Array, crc: number) {
  const n = block.length, sa = rotations(block);
  const inUse = new Uint8Array(256);
  for (let i = 0; i < n; i++) inUse[block[i]] = 1;
  const seq: number[] = [], toSeq = new Int32Array(256);
  for (let i = 0; i < 256; i++) if (inUse[i]) { toSeq[i] = seq.length; seq.push(i); }
  const alpha = seq.length + 2, EOB = alpha - 1, mtf = new Uint16Array(n + 1), yy = seq.map((_, i) => i), freq = new Uint32Array(alpha);
  let m = 0, zeros = 0, origPtr = 0;
  const flush = () => { if (!zeros) return; zeros--; for (;;) { const s = zeros & 1; mtf[m++] = s; freq[s]++; if (zeros < 2) break; zeros = (zeros - 2) >> 1; } zeros = 0; };
  for (let j = 0; j < n; j++) {
    if (sa[j] === 0) origPtr = j;
    const v = toSeq[block[sa[j] ? sa[j] - 1 : n - 1]];
    if (yy[0] === v) { zeros++; continue; }
    flush();
    const pos = yy.indexOf(v);
    yy.copyWithin(1, 0, pos); yy[0] = v;
    mtf[m++] = pos + 1; freq[pos + 1]++;
  }
  flush();
  mtf[m++] = EOB; freq[EOB]++;

  const nG = m < 200 ? 2 : m < 600 ? 3 : m < 1200 ? 4 : m < 2400 ? 5 : 6;
  let lens: Uint8Array[] = Array.from({ length: nG }, () => new Uint8Array(alpha));
  for (let part = nG, gs = 0, rem = m; part > 0; part--) { // initial tables: split the alphabet by frequency
    const target = rem / part;
    let ge = gs - 1, acc = 0;
    while (acc < target && ge < alpha - 1) acc += freq[++ge];
    if (ge > gs && part !== nG && part !== 1 && (nG - part) % 2 === 1) acc -= freq[ge--];
    for (let v = 0; v < alpha; v++) lens[part - 1][v] = v >= gs && v <= ge ? 0 : 15;
    gs = ge + 1; rem -= acc;
  }
  const nSel = Math.ceil(m / 50), sel = new Uint8Array(nSel);
  for (let iter = 0; iter < 4; iter++) { // refine: each group of 50 picks its cheapest table, tables are rebuilt from their groups
    const rf = Array.from({ length: nG }, () => new Uint32Array(alpha));
    for (let g = 0; g < nSel; g++) {
      const a = g * 50, b = Math.min(a + 50, m);
      let best = 0, bestCost = Infinity;
      for (let t = 0; t < nG; t++) { let c = 0; for (let i = a; i < b; i++) c += lens[t][mtf[i]]; if (c < bestCost) { bestCost = c; best = t; } }
      sel[g] = best;
      for (let i = a; i < b; i++) rf[best][mtf[i]]++;
    }
    lens = rf.map((f) => huffLengths(Array.from(f, (x) => x + 1), 17));
  }
  const codes = lens.map(canonCodes);

  w.put(BLOCK, 48); w.put(crc, 32); w.put(0, 1); w.put(origPtr, 24);
  let ranges = 0;
  for (let i = 0; i < 16; i++) if (inUse.subarray(i * 16, i * 16 + 16).some((x) => x)) ranges |= 0x8000 >> i;
  w.put(ranges, 16);
  for (let i = 0; i < 16; i++) if (ranges & (0x8000 >> i)) { let v = 0; for (let j = 0; j < 16; j++) if (inUse[i * 16 + j]) v |= 0x8000 >> j; w.put(v, 16); }
  w.put(nG, 3); w.put(nSel, 15);
  const order = Array.from({ length: nG }, (_, i) => i);
  for (const s of sel) { const p = order.indexOf(s); for (let k = 0; k < p; k++) w.put(1, 1); w.put(0, 1); order.splice(p, 1); order.unshift(s); }
  for (const len of lens) {
    let c = len[0];
    w.put(c, 5);
    for (let s = 0; s < alpha; s++) { while (c < len[s]) { w.put(2, 2); c++; } while (c > len[s]) { w.put(3, 2); c--; } w.put(0, 1); }
  }
  for (let i = 0; i < m; i++) { const t = sel[(i / 50) | 0]; w.put(codes[t][mtf[i]], lens[t][mtf[i]]); }
}

/** bzip2 with blocks of level × 100 kB. */
export function bzip2(src: Uint8Array, level = 9) {
  level = Math.max(1, Math.min(9, level | 0));
  const w = new BitWM(), max = level * 100000 - 19;
  w.put(0x425a68, 24); w.put(48 + level, 8);
  let combined = 0;
  for (let i = 0; i < src.length; ) {
    const blk = new Buf(max + 8), start = i;
    while (i < src.length && blk.n < max) {
      const ch = src[i];
      let run = 1;
      while (run < 255 && i + run < src.length && src[i + run] === ch) run++;
      if (run >= 4) { blk.byte(ch); blk.byte(ch); blk.byte(ch); blk.byte(ch); blk.byte(run - 4); }
      else for (let k = 0; k < run; k++) blk.byte(ch);
      i += run;
    }
    const crc = crc32b(src, start, i);
    combined = (((combined << 1) | (combined >>> 31)) ^ crc) >>> 0;
    writeBlock(w, blk.done(), crc);
  }
  w.put(EOS, 48); w.put(combined, 32);
  return w.done();
}
