// ADR 0101: model2vec static-embedding pack (potion-base-8M). Loaded ONLY through a dynamic import() from memory.ts after the user's tap.
// Algorithm: BERT-uncased WordPiece over vocab.txt -> row lookup in the safetensors matrix -> mean -> unit length -> int8 (Embedder shape of ADR 0066).
import type { Embedder } from "@utopia/search/embed";
import { parseJson } from "@utopia/util/json";

export type PackBytes = { vectors: ArrayBuffer; vocab: string };

const WORD = /[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu;

/** safetensors: u64 LE header length, JSON header, raw tensor data. Only a 2-D F32 matrix is read. */
function matrix(buf: ArrayBuffer) {
  const hl = Number(new DataView(buf).getBigUint64(0, true));
  const head = parseJson<Record<string, { dtype: string; shape: number[]; data_offsets: [number, number] }>>(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const name = Object.keys(head).find((k) => k !== "__metadata__");
  const t = name && head[name];
  if (!t || t.dtype !== "F32" || t.shape.length !== 2) throw new Error("pack: expected one 2-D F32 tensor"); // error-ok: a corrupt bundled pack is a programmer/build error, not something a person fixes
  const start = 8 + hl + t.data_offsets[0];
  return { rows: t.shape[0], dim: t.shape[1], data: new Float32Array(buf.slice(start, 8 + hl + t.data_offsets[1])) };
}

export function packEmbedder(id: string, pack: PackBytes): Embedder {
  const { rows, dim, data } = matrix(pack.vectors);
  const ids = new Map<string, number>();
  pack.vocab.split("\n").forEach((w, i) => { if (w && i < rows) ids.set(w.replace(/\r$/, ""), i); });
  const wordpiece = (w: string): number[] => {
    const out: number[] = [];
    for (let s = 0; s < w.length;) {
      let e = w.length, hit = -1;
      for (; e > s; e--) { const j = ids.get((s ? "##" : "") + w.slice(s, e)); if (j !== undefined) { hit = j; break; } }
      if (hit < 0) return []; // unknown word contributes nothing
      out.push(hit); s = e;
    }
    return out;
  };
  return {
    id, dim,
    embed(text) {
      const acc = new Float32Array(dim);
      let n = 0;
      for (const w of text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().match(WORD) ?? [])
        for (const t of wordpiece(w)) { n++; for (let d = 0; d < dim; d++) acc[d] += data[t * dim + d]; }
      const norm = Math.hypot(...acc) || 1;
      return Int8Array.from(acc, (x) => Math.round((x / norm) * 127));
    },
  };
}
