# ADR 0101: Semantic memory is ADR 0066's embedder interface; a tiny static-embedding pack plugs in behind a tap

- Status: Proposed (golden-alpha lane R27A; owner away)
- Date: 2026-12-20
- Not in 2.8.8: built, never wired to any screen, taken out. The code (`packages/ai/memory.ts`, `packages/ai/semanticPack.ts`, `test/semantic-memory.test.ts`) is in commit f6a7de931. Nothing below is in the product.

## Context

`packages/search` ranks by meaning behind `Embedder` (id, dim, embed -> int8 unit vector; `hashEmbedder` is the built-in, ~0 KB) with sharded storage, `follow` and `backfill` (ADR 0066). The item "semantic memory" asked for the same thing for the assistant's notes.

Owner constraints: no on-device chat model, no bundled speech/vision weights. A model2vec "potion" static-embedding model (a token lookup table, not a chat model) is allowed if lazy, optional and not in git.

## Options

1. A separate vector store for assistant memory.
2. Index the memory collection through the existing `ShardedSearch` with the same `Embedder`.
3. Wait for an on-device model.

## Decision

Option 2, with the embedder supplied by an optional downloadable pack.

Model (read from the Hugging Face model card and file page, 2026-12-20):
- `minishlab/potion-base-8M`, licence MIT ("License: mit"), 7.56M params.
- `model.safetensors` 30.2 MB, `vocab.txt` 220 kB, `tokenizer.json` 684 kB (not used). Download is `model.safetensors` + `vocab.txt`, about 30.4 MB.
- `config.json`: model2vec StaticModel, tokenizer baai/bge-base-en-v1.5, hidden dim 256, normalize true.
- Unverified: tensor name and dtype (the loader accepts one 2-D F32 tensor and throws otherwise), and whether the card's mean-pool matches `packEmbedder` exactly.

Runtime: model2vec (github.com/MinishLab/model2vec) is MIT, Python with a Rust port (model2vec-rs); no JS/TS library found on the repo page (unverified beyond that page). The algorithm is "a token lookup and a sum" (README), so `packages/ai/semanticPack.ts` (~40 LOC, no dependency) does WordPiece over `vocab.txt`, row lookup, sum, unit-normalise, int8.

Rules:
1. Not in the startup bundle or any route chunk: `packages/ai/memory.ts` reaches `semanticPack` only through `import("./semanticPack")` after the pack is cached.
2. Fetched on first use, only when the user taps download after seeing `PACK.sizeLine`; `downloadPack(store, tapped=false)` makes no request. Cached in a `PackStore` (device storage).
3. Keyword search (`keywordSearch`) is the default and the fallback when the pack is absent or yields no hit.
4. Startup-bundle budget unchanged. No weights in git.
5. Switching embedder id forces a re-embed (ADR 0066); R27C may replace the pack with transformers.js.

## Consequences

- One search stack; vectors stay on device and sync like the data they index.
- Without the pack, quality is keyword (and hashed 3-grams in `ShardedSearch`): stated, not hidden.
- English-centric vocabulary (bge base); other languages fall back to keyword.
- Backward compatible.
