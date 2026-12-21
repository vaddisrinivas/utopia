// ADR 0101: assistant memory search. Keyword search is the default and the fallback; the semantic pack is opt-in, fetched only after the user's tap.
import type { Embedder } from "@utopia/search/embed";
import { cosine } from "@utopia/search/embed";
import { UserError } from "@utopia/util/say";

export type Note = { id: string; text: string };
export type Hit = { id: string; score: number };

export const PACK = {
  id: "potion-base-8M",
  base: "https://huggingface.co/minishlab/potion-base-8M/resolve/main/",
  files: { vectors: "model.safetensors", vocab: "vocab.txt" },
  // sizes as listed on the model card file page (30.2 MB + 220 kB)
  sizeLine: "Semantic memory pack: potion-base-8M, about 30.4 MB, MIT licence. Download now?",
} as const;

export interface PackStore { get(key: string): Promise<ArrayBuffer | string | undefined>; set(key: string, v: ArrayBuffer | string): Promise<void> }

const tokens = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Default and fallback: term-overlap score over folded words, prefix matches count half. */
export function keywordSearch(notes: Note[], query: string, k = 5): Hit[] {
  const q = tokens(query);
  if (!q.length) return [];
  return notes.map((n) => {
    const words = tokens(n.text);
    let s = 0;
    for (const t of q) s += words.includes(t) ? 1 : words.some((w) => w.startsWith(t)) ? 0.5 : 0;
    return { id: n.id, score: s / q.length };
  }).filter((h) => h.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
}

/** Cached pack only: never touches the network. */
export async function cachedEmbedder(store: PackStore): Promise<Embedder | undefined> {
  const vectors = await store.get(PACK.files.vectors), vocab = await store.get(PACK.files.vocab);
  if (!(vectors instanceof ArrayBuffer) || typeof vocab !== "string") return undefined;
  const { packEmbedder } = await import("./semanticPack");
  return packEmbedder(PACK.id, { vectors, vocab });
}

/** Downloads the pack. `tapped` must be true (the user pressed the download button after seeing PACK.sizeLine); otherwise no request is made. */
export async function downloadPack(store: PackStore, tapped: boolean, fetchFn: typeof fetch = fetch): Promise<Embedder | undefined> {
  const have = await cachedEmbedder(store);
  if (have || !tapped) return have;
  const get = async (f: string) => { const r = await fetchFn(PACK.base + f); if (!r.ok) throw new UserError("Could not download the search pack ({file}): HTTP {status}. Try again later.", { file: f, status: r.status }); return r; };
  await store.set(PACK.files.vectors, await (await get(PACK.files.vectors)).arrayBuffer());
  await store.set(PACK.files.vocab, await (await get(PACK.files.vocab)).text());
  return cachedEmbedder(store);
}

/** Semantic ranking when an embedder is given, keyword search otherwise (or when the embedder yields nothing). */
export async function searchMemory(notes: Note[], query: string, k = 5, emb?: Embedder): Promise<Hit[]> {
  if (!emb) return keywordSearch(notes, query, k);
  const q = await emb.embed(query);
  const hits = await Promise.all(notes.map(async (n) => ({ id: n.id, score: cosine(q, await emb.embed(n.text)) })));
  const top = hits.filter((h) => h.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
  return top.length ? top : keywordSearch(notes, query, k);
}
