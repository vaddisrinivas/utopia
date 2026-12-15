# Files and media pipeline (N9)

A media pipeline any app can use: pick or record something, make a thumbnail, pull text out of a photo, and
search across it — all on the device, nothing leaving it. It is built **on** the device ops that already
exist rather than beside them: `pickImage`, `pickFile`, `pickVideo`, `record` and `dictate`
(`packages/device/device.ts`) still do the capturing and keep the file; the new pieces only process what they
return.

## The pure module — `packages/native/media.ts`

No React Native imports, so apps, tests and both platforms share one implementation:

- `tokens(s)` — folded (case- and accent-blind) words of two or more letters/digits.
- `searchText(item)` — an item's searchable text: its `text` field when it has one, else all its string
  values joined (so an app can pass its rows as they are — a row with `name`, `caption`, `ocr` all count).
- `search(query, items, limit?)` — an on-device ranking. TF·IDF: a word rare across the set counts for more
  than a common one, scaled by how much of the query an item covers. Returns `[{id, score}]` best first,
  dropping items that match nothing. No model, no network — "semantic-lite" over the text the app already has
  (OCR output, captions, transcripts, file names). Richer than the home/`search.ts` prefix match, which is
  tuned for live list search across apps; this one is for free text like OCR.
- `thumbnail(src, size?)` — a small JPEG data URL from an image, longest side ≤ `size` (256 by default), made
  with a browser canvas. Throws where there is no canvas, so the native arm can keep the phone's own file.
- `ocrImage(src)` — text read with the browser's Shape Detection (`TextDetector`, Chromium today); the lines
  joined, `""` when it reads none, `null` when the browser has no detector.

## The app-facing surface — new native ops (no permission)

Declarative like every other native; each processes data the app already holds, so none needs a permission
(same class as `tool`, `print`, `paste`). Added to `NATIVE` in `packages/runtime/package.ts` with `null`, to the
`SYSTEM` prompt (`packages/ai/prompt.ts`) and the README table. None needs the screen, so all three also run in
schedules and from action links (they are not in `SCREEN`).

- `{"native": "thumbnail", "args": {"uri", "size"?}, "into"}` — web makes a small image with a canvas; a
  phone keeps the full-res file it already saved and returns its uri, which the `Image`/`Media` kit renders
  downscaled. So a thumbnail is always something an app can show, however the platform gets there.
- `{"native": "ocr", "args": {"uri"}, "into"}` — text from a photo. Gated by platform and **says plainly where
  it is unavailable**: web reads it where the browser has a text detector (else "This browser can't read text
  from images"); a phone build reports it is not available on this device. See below.
- `{"native": "mediaSearch", "args": {"query", "items", "limit"?}, "into"}` — `search()` over the app's items.

Speech-to-text is the existing `{"native": "dictate"}` (live microphone, `expo-speech-recognition`, already
platform-gated by `STT.isRecognitionAvailable()`); this task does not duplicate it. `record` captures a voice
note as an audio file; an app transcribes it with `dictate` while recording.

## Where each capability runs, and where it does not

| Capability | Web | iPhone / iPad | Android | Mac / Windows |
| --- | --- | --- | --- | --- |
| Thumbnails | canvas | full-res file reused | full-res file reused | full-res file reused |
| OCR from photos | `TextDetector` where present | **not yet** | **not yet** | **not yet** |
| Speech-to-text (`dictate`) | Web Speech where present | yes | yes | — |
| On-device media search | yes | yes | yes | yes |

**OCR on phones is the known gap.** On-device OCR in React Native needs a vision module (iOS Vision,
Android ML Kit) that this build does not bundle, so the native arm reports it is unavailable rather than
throwing an opaque error. Adding a text-recognition native module (via `npx expo install`, a config plugin,
and a rebuild) is the follow-up that lights up the "not yet" cells; the app-facing `ocr` op and its result
shape stay the same when it lands. Web already covers the capability where the browser offers it.

## Tests

- `test/media.test.ts` — the pure module: tokenizing, `searchText` extraction, ranking (relevance order,
  query coverage, rarer-word weight, limit, empty query/set), `ocrImage` with and without a stubbed
  `TextDetector`, `thumbnail` failing without a canvas, and the gate allowing all three ops with no
  permission declared.
- `test/media-native.test.ts` — the `device.ts` bridge (real `native()` with Expo mocked, the `nfc.test.ts`
  pattern): `mediaSearch` ranks on every platform, `thumbnail` returns the source uri on a phone, and `ocr`
  says plainly where it is unavailable (phone build, browser without a detector).

## To run after landing (device checks an emulator/simulator can't fake)

- iOS Simulator / Android emulator: `pickImage` then `thumbnail` shows an image; `record` then `play`.
- Web (headless is fine): `thumbnail` produces a small data URL; `mediaSearch` ranks a list of photo captions.
- A phone build with a text-recognition module added: `ocr` returns text (manual, needs a real camera photo).
