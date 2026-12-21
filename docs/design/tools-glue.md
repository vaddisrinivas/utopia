# Tools as glue

Goal: `packages/tools` becomes thin glue over third-party libraries. Every tool id, input and output stays; our own code shrinks to the tool table, argument mapping and the few engines nobody publishes.

## Engine

Proven in the spike (`docs/spikes/dom-tools.md`, commit 47d96c0): tools run inside a hidden Expo DOM component on phones, directly on the web and the Mac.

| File | What |
|---|---|
| `packages/tools/host.dom.tsx` | `'use dom'`: jobs in through an imperative handle, results and file reads/writes out through async props (JSON; bytes as base64). Loads `./index` lazily. `$selftest` runs every tool's tests in the WebView. |
| `packages/tools/host.native.tsx` | Phones: mounts the 1×1 WebView on the first job (or `warm()`), queues jobs, re-sends unfinished jobs if the WebView reloads. Hermes never imports the tools. |
| `packages/tools/host.tsx` | Web and Mac: a Worker (`host.worker.ts`) runs the tool (WebAssembly included); a stopped run terminates it. Without Worker (tests) the tool runs in place. |
| `packages/tools/register.ts` | Registers apps, groups, `run` and the host `view` with the core. |

Contract with the core (`packages/runtime/toolhost.ts`): `registerTools({ apps, group, run(id, form, io) → Shown, view? })` plus `packages/tools/list.json`. The only additions are the optional `view` (rendered once at the root via `ToolsView`).

`src/` lines changed (for core-2k to carry over):
- `packages/runtime/toolhost.ts`: `import { createElement, type ComponentType } from "react";`; `view?: ComponentType;` in `ToolHost`; `export const ToolsView = () => (host?.view ? createElement(host.view) : null);`
- `src/app/_layout.tsx`: import `ToolsView` from `../utopia/toolhost`; render `<ToolsView />` next to `<ScanSheet />`.

Config outside `packages/tools`: `metro.config.js` and `vitest.config.mts` resolve `cyberchef/src/*` (single CyberChef op modules, past the package's `exports` map); vitest inlines `cyberchef`/`crypto-api` and resolves `.mjs`.

## Rules for the glue

- Library first; our code only maps inputs to library arguments and shapes the output the tests pin.
- Licences: MIT, BSD, Apache-2.0, ISC (and similar). No LGPL/GPL/AGPL/MPL in the bundle: `npx tsx scripts/tools-licences.mts` bundles `packages/tools/index.ts` with esbuild and fails on anything else.
- WebAssembly is allowed (the WebView and Node both have it). Wasm must be inlined or bundled, never fetched from a CDN.
- No Node built-ins in tools (they run in a browser engine).
- Tests are the contract: each tool keeps its `tests`; a changed expected value is listed below with the reason.

## Families

LOC before = current files (35.2k total). After = estimate.

| Family | Files | LOC before | Libraries | LOC after (est.) |
|---|---|---:|---|---:|
| CyberChef A–F | `chef-a-f-*` | 3,941 | CyberChef 11.7.0 ops (Apache-2.0) via `cc.ts`, `@noble/*` | 1,500 |
| CyberChef G–P | `chef-g-p-*` | 5,592 | CyberChef ops, jq-wasm (MIT, jq 1.8.2), jsonata, jsonpath-plus, acorn | 2,500 |
| CyberChef Q–Z | `chef-q-z*` | 2,623 | CyberChef ops, `@scure/base`, `@noble/*` | 1,000 |
| Crypto/hash/encodings in devutil | `devutil-crypto/encode/pki` | ~1,100 | `@noble/*`, `@scure/base`, hash-wasm (MIT), `@peculiar/x509` / pkijs / asn1js (MIT/BSD) | 600 |
| Devutils | other `devutil-*` | ~2,100 | culori (MIT), cron-parser (MIT), fontkit (MIT), js-beautify, csso, terser, sql-formatter (MIT/BSD) | 1,500 |
| Data formats | `data*` | 3,406 | sql.js (MIT, SQLite as wasm/asm.js), papaparse (MIT), `@xmldom/xmldom` + xpath (MIT), xmllint-wasm (MIT, libxml2 XSD), yaml, smol-toml, ajv, json5 | 1,500 |
| PDF | `pdf*`, `image-pdf`, `text-business-pdf` | 3,899 | pdf-lib 1.17.1 (MIT) to make/edit, pdfjs-dist 6.5 (Apache-2.0) to read/text/render | 1,800 |
| Image + QR/barcodes | `image*`, `devutil-scan/codes/svg/media` | 4,848 | jpeg-js (BSD-3), fast-png (MIT), omggif/gifenc (MIT), @jsquash/webp (Apache-2.0), zxing-wasm (MIT), bwip-js (MIT), qrcode, svgo (MIT) | 2,800 |
| Files, archives, media, audio | `files-media-*` | 5,173 | fflate, brotli-wasm (Apache-2.0), fzstd / zstd-wasm (MIT), lz4js (ISC), seek-bzip (MIT), xz-decompress (MIT), mp4box (BSD-3), music-metadata (MIT), @wasm-audio-decoders/flac (MIT), sql.js | 3,000 |
| Text/business | `text*` | 2,261 | markdown-it, turndown (MIT), diff, htmlparser2, `TextDecoder` | 1,700 |
| Core | `kit`, `run`, `app`, `index`, `register`, host | 230 | expo/dom | 300 |
| **Total** | | **35,213** | | **~18,000** |

Why not under 5k: there are 1,115 tools. Their ids, names, summaries, inputs, run bodies and tests are code we must keep (about 2.6k lines for metadata and tests alone; each run body is at least a line of argument mapping). The honest floor with every engine replaced is roughly 9–10k; the families above stay above that where no library exists.

## Rejected or flagged

- openpgp (LGPL-3.0): not used; the PGP tools keep our code on `@noble/*`.
- libheif-js (LGPL-3.0), @resvg/resvg-wasm (MPL-2.0): not used; SVG rasterizing stays ours.
- CyberChef ops that import openpgp, ua-parser-js (AGPL-3.0), es6-polyfills (LGPL), ntlm (custom): not used. The checker enforces this per bundle.
- SheetJS on npm (`xlsx` 0.18.5) is stale with known advisories: not used.
- ffmpeg.wasm: tens of MB and its core is LGPL/GPL builds: not used.
- Installing `cyberchef` puts its whole dependency tree (incl. the LGPL/AGPL packages above) in `node_modules`; only imported ops are bundled, and the checker covers what ships.

## Result

| Family | Before | After | Δ |
|---|---:|---:|---:|
| CyberChef G–P | 5,592 | 3,734 | −1,858 |
| PDF | 3,814 | 2,560 | −1,254 |
| CyberChef Q–Z | 2,623 | 1,549 | −1,074 |
| Data | 3,406 | 2,412 | −994 |
| Files/media | 5,166 | 4,241 | −925 |
| Image (+ devutil scan/codes/svg/media) | 4,862 | 3,969 | −893 |
| CyberChef A–F | 3,941 | 3,139 | −802 |
| Devutil | 3,240 | 2,924 | −316 |
| Text/business | 2,332 | 2,235 | −97 |
| **packages/tools total** | **35,211** | **27,168** | **−8,043 (−23%)** |

Under 5k was not reached. What is left is mostly per-tool code: 1,115 tool records (id, name, summary, inputs, tests) and their run bodies, plus formats with no permissive library.

Libraries: 174 bundled packages, all permissive (`npx tsx scripts/tools-licences.mts --sizes`). Largest (raw, pre-minify): sql.js 1.17.0 MIT 8.4 MB, codepage Apache-2.0 3.9 MB, pdfjs-dist 6.5 Apache-2.0 3.4 MB, highlight.js BSD-3 1.7 MB, bwip-js MIT 1.6 MB, crypto-gost-js MIT 1.4 MB, cyberchef 11.7.0 Apache-2.0 1.4 MB, jq-wasm MIT 1.35 MB, libyara-wasm ISC 1.2 MB, jimp MIT 1.1 MB, @zxing/library Apache-2.0 1.0 MB, svgo MIT 0.96 MB, terser BSD-2 0.86 MB. node-forge is `(BSD-3-Clause OR GPL-2.0)`, taken as BSD.

## Stays our code

Largest kept pieces, no permissive library with the same coverage:

- `pdf-edit` (729): redaction, grayscale, dedupe.
- `text-business-doc` (677): office/ebook readers.
- `chef-g-p-jsrun` (667): sandboxed JS run and inspect.
- `chef-g-p-pgp` (588): openpgp is LGPL.
- `chef-a-f-disasm` (388): ARM; x86 is CyberChef.
- `chef-g-p-net` (386): packet parsers.
- `chef-g-p-asn1` (362).
- `chef-g-p-json` (297): beautify, CSV, PHP, mock.
- `dataSheet` (218): XLS BIFF; SheetJS rejected.
- `pdf-kit` (175), `pdf-linear` (166), `pdf-crypt` (160).
- `chef-a-f-fuzzy` (160): CTPH, BIP39.
- AMF, Avro, CBOR, MessagePack, Ascon, Fernet, Flask session, ECDSA conversion, CSS selector.
- `image-pdf` (42): sync writer.

## Changed outputs

Tool ids and input names are unchanged. Kept for old forms: legacy option labels (syntax-highlighter languages, CRC-32C, "Nanoseconds (÷100)", BCD Hex).

Changed defaults and inputs:

- `translate-date-time-format`: Moment tokens replace date-fns tokens. Defaults are `YYYY-MM-DD HH:mm:ss` and `dddd D MMMM YYYY, HH:mm:ss Z`.
- `xpresshuffman-decompress`: new `size` input.
- `syntax-highlighter`: default is now `javascript` (highlight.js names).

Changed expectations (before → after), each checked to decode, parse or render to the same content:

- **Text:**
  - `markdown-preview` #1–2: markdown-it HTML (`<s>`, thead, code newline).
  - `html-to-markdown` #1–2: turndown list, br and table spacing.
- **Data:**
  - `sqlite-dump` #1: `x'cafe'` → `X'CAFE'`.
  - `sqlite-integrity` #2: "database disk image is malformed".
- **Files:**
  - `flac-tags` #1: "front cover" → "Cover (front)".
- **Devutil:**
  - `colorblind` #1: culori filters.
  - `x509-info`, `csr-info`: no version key, "ECDSA SHA-256", lowercase `dns:`/`ip:`.
  - `self-signed-cert`: SAN lowercase.
- **Image:**
  - SVG tools: svgo output, 6-digit hex, `xmlns:rdf` kept.
  - `image.info` #2: chroma 4:2:0 → 4:4:4.
  - `preflight` #1.
- **Q–Z:**
  - `scan-for-embedded-files`: wording.
  - FILETIME: leading zero dropped.
  - `view-bit-plane`: Jimp.
  - `scatter-chart`, `series-chart`: d3 SVG.
  - `syntax-highlighter`: hljs classes.
- **A–F:**
  - `disassemble-x86` #1–5: CyberChef format.
  - `analyse-hash` #1–2.
  - `bsondeserialise` #3: `$oid` → hex.
  - `analyse-uuid`: text report.
  - `from-braille`: uppercase.
  - `escape-string` #1–2.
  - `color-tools`: hsl 30.12.
  - `enigma` Gamma: corrected to FSOKANUERHMBTIYCWLQPZXVGJD.
  - `bombe`: no stecker self-pairs.
- **G–P:**
  - `generate-all-checksums`: every catalogued CRC.
  - GOST wrap/unwrap/sign: rebuilt vectors.
  - `js-minify`: terser.
  - x509 bundles/CRL: CyberChef text.
  - `tlsrecord` #1–2.
  - TCP/UDP objects.
  - IPv6 parse/transition.
  - `iprange`.
  - `power-set`.
  - `lorenz` #3: `3O` → `4O`.
  - `ls47` ciphertexts.
  - `index-of-coincidence`, `luhn`: text.
  - heatmap/hex-density: d3 colours.
  - `morse`: no spaces around `/`.
  - `numberwang`: wording.
  - `objectid`: ISO timestamp.
  - `unix-permissions`: text.
- **PDF:**
  - Resource names (`Image-N`, `Helvetica-N`).
  - `decompress`: hex Tj.
  - `grayscale` #2: DeviceGray.
  - `flatten`: UtFl prefix.
  - forms via pdf-lib.
  - `redact` #1, #3.
  - `text-layout`: font sans-serif.
  - `page-to-svg`: png.

Behaviour lost: none. Every item flagged in the first pass was restored, on the library where it covers the case, otherwise with the old code ported back:

- **Files:** `unlz4` reads legacy, skippable and concatenated frames and checks the header and content checksums (lz4js blocks and xxh32); the zip writer stores an entry when deflate doesn't shrink it; custom tag keys (Vorbis, TXXX, MP4 `----`, RIFF INFO, `common.customTags`) are kept.
- **Image:** `impose` and `zine` honour /Rotate; `barcode-scan` returns every code (ZXing's multiple-barcode search, plus a halves pass for several QR codes).
- **G–P:** LS47 key-grid mode (CyberChef's LS47 lib); De Bruijn beyond k 2–9 (old algorithm); heatmap and hex-density honour columns, delimiters and showCounts; protobuf int64 kept exact (BigInt readers, safe values as numbers, larger as strings); GOST CTR is a real counter mode, gamma stays as "CNT (28147 gamma)".
- **PDF:** fax images saved as TIFF; page FileAttachment annotations listed and extractable; validate checks restored, including the xref offset warnings; `redact` and `remove-blank` follow Form XObjects; `to-html` bold/italic; SVG clipping for paths and text; linearize keeps the source header version.
- **Devutil:** `crypto.subtle` is present in the WebView on both phones (self-test below); Ed25519 uses noble.
- **Data (pre-existing):** `json-validate` gives line and column on every engine. When the engine's message has no position (JavaScriptCore), our own scanner finds the error offset.

Changed outputs from the restore pass:

- `cipher.ls47-encrypt` with a key grid: `"4i)l"` → `"wkis"`. Before, the grid was wrongly treated as a password. CyberChef pads with `---`, and the first letter matches the old hand-written output.
- `data.json-validate`: messages V8 gives without a position ("Unexpected end of JSON input", `[1,]`) now also end with "at line X, column Y".
- `files.tags` on FLAC also shows raw Vorbis keys such as `tracknumber`, as the old reader did.

## Size

The web export splits the tools into one lazy chunk: 4.1 MB → 22.7 MB raw (1.4 → 6.5 MB gzip). The first-load `__common` grew 3.84 → 4.10 MB.

Per-group lazy chunks were tried and dropped: Metro hoists libraries shared by two or more chunks into the eager `__common` (it grew to 18 MB).

Phones carry the tools in the DOM component's www.bundle: 26 MB on disk in the iOS app. The Hermes bundle does not import the tools.

## Device runs

Builds are Release with `EXPO_PUBLIC_TOOLS_SELFTEST=1`, run headless.

On start, `host.native.tsx` times a WebView cold start, then a first and a warm `text.uppercase` call. It then runs every tool's tests in the DOM host and writes `Documents/tools-selftest.json` (also logged as `tools-selftest`). This replaces tool replay in scripts/devices, which never had any.

| | WebView ready | First call (loads tools) | Warm call | Self-test |
|---|---:|---:|---:|---|
| iOS 26.5 sim | 893 ms | 2,248 ms | 0.9 ms | 2,703/2,704 in 16.9 s |
| iOS 26.5 sim, after restore pass | 1,028 ms | 2,542 ms | 1.0 ms | **2,734/2,734** in 21.1 s |
| Chrome (www.bundle, faked bridge) | — | 842 ms | ~0 ms | 2,704/2,704 in 16.4 s |
| Android 14 AVD (WebView 133) | 284 ms | 1,899 ms | 16.6 ms | 2,704/2,704 in 23.2 s |
| Android 14 AVD, after restore pass (cold boot) | 2,151 ms | 6,453 ms | 22.7 ms | **2,734/2,734** in 26.8 s |

- First pass: the one iOS failure was `data.json-validate#1` (JavaScriptCore errors carry no position). Fixed in the restore pass; iOS is now 2,734/2,734.
- `javascript-playground#2` (a 50 ms timer) failed once on Android while the iOS build ran alongside, and passed on rerun.
- Bugs found only in the DOM bundle, now fixed:
  - pdf-lib's tslib 1 lost its exports. Metro now resolves `tslib` to tslib 2's ES build on web.
  - CyberChef writes `window.app.options` and calls `app.alert`. cc.ts gives it a stub.
  - codepage and CyberChef's SM2 need Node's `Buffer`. `buffer-global.ts` installs the `buffer` package (MIT).
  - ssdeep.js needs `Buffer`. The `ssdeep` tool uses our CTPH instead.
  - Android WebView 133 has no Ed25519 in WebCrypto. Certificate checks verify Ed25519 with noble.

Size on phones:

- Android APK (arm64, Release): 74.5 MB.
- www.bundle in the APK: 26.7 MB raw, 7.9 MB compressed.
- iOS www.bundle: 26 MB.
- iOS Hermes `main.jsbundle`: 17.7 MB, with no tools in it.
