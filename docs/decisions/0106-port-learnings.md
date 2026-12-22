# ADR 0106: What porting a real web page taught us: eighty-five generic gaps and improvements

- Status: Accepted
- Accepted by: owner (chat, 2026-12-20)
- Date: 2026-12-20
- Evidence: porting `staticversion/index.html` (Vishnu Sahasranamam study page, 171 verses, 6 sections) to one JSON app, utopia-next master f7eb081 → 41a6c14, 2026-12-20. Behaviour reached parity (13 `test:app` cases); the look and phone layout did not. Every item below is a place the package had to bend, guess, or give up. Each is generic: no app id or product name enters runtime code.

Evidence labels: **verified** = read in source or seen in the browser this session; **observed** = seen as behaviour, root cause not traced; **inference** = extrapolated.

## Context

A good test of a "JSON apps" platform is: can an existing, ordinary, well-designed page be expressed without loss? This one has no exotic needs — section tabs, a number index, one card at a time, collapsible meanings, an audio player, done marks, progress bars. The port needed 7 rounds of visual fixes and still differs from the source in colours, type, density and phone layout. The gaps fall into five groups.

## Decision

### A. Look and type
1. **App-scoped look** (verified gap). An app has `color` only (nudged to 3:1, `appColor`); palettes, corners, density and font come from the person's theme or a global theme pack. Add `utopia.look`: exactly a theme pack (one schema, reused), applied only inside the app's surface, with `scheme: light|dark|auto`. The theme pack's 4.5:1 refusal applies; high contrast, e-ink and a per-app "Use my theme" switch override it.
2. **Heading line height** (verified bug). `HEADS` in `packages/core/basicCatalog.tsx` raises `fontSize` for h1–h3 but keeps body `lineHeight` (`lh(22)`): multi-line Telugu headings overlap. Scale line height from font size through `lh()`.
3. **A large regular reading size** (verified gap). Every size above body is a bold heading; a verse, quote or pull text cannot be large and regular. Add `Text variant: "lead"` from the theme scale.
4. **Package fonts** (verified gap). Scripts with poor system coverage (Telugu, Tamil, Kannada…) look different per device. Let `look.font` name a font file the package carries (OFL/Apache only, size-capped, subset), loaded like other package assets.

### B. Components
5. **Disclosure** (verified gap). No `<details>`: apps fake it with a borderless Button and a hidden Column, no `aria-expanded`. Add `Disclosure {title, child, open?}`: native `<details>` on web, `accessibilityState.expanded` on phones.
6. **Compact, pill and outlined buttons** (verified gap). Button min size is `theme.minTarget` (~44 pt), so a dense index or chip grid cannot exist. Add `size: "compact"` (24 pt floor, WCAG 2.2 SC 2.5.8, with a 44 pt hit area where neighbours allow), `shape: "pill"`, `variant: "outlined"`.
7. **ChoicePicker runs an action** (verified gap). It only writes `[value]` to its path; an app that must reset other state on a pick (switch section → verse 1) has to rebuild its state as computed values. Add `action` (runs after the write, with `$event.value`).

### C. Layout
8. **Per-window-class visibility and direction** (verified gap). `Row.stackBelow` and `columns` exist, but nothing can be shown or hidden, or switch List direction, by window class. The source page's index is a sidebar on desktop and a swipe strip on phones; the port had to pick one for both. Add `visibleOn: ["compact"|"medium"|"expanded"]` on any component and `direction: {compact: "horizontal", expanded: "vertical"}` on List.
9. **A first-class horizontal scroller** (verified gap). The only sideways scroller is a horizontal List falling through to a ScrollView; it can't keep the selected item in view and needs a Column-wrapped Button to avoid the tab-bar branch. Add `List scroll: "x"` with `follow` (a bound id kept in view) and document it.
10. **Sticky** (observed gap). The page's section bar and index are sticky; Utopia has no sticky. Add `pin: "top"` inside a scrolling page.

### D. Data and media
11. **Content vs state** (verified behaviour). "Replace" keeps saved data, so changes to shipped content lists (text, URLs, labels) never reach existing installs; the port needed a data-version migration to deliver 10 audio links and a separate list to add verse labels. Let a list be declared `content` (in `data.lists`): shipped rows are replaced on update, user fields (done marks) live in a keyed overlay. Migrations stay for real reshaping.
12. **Media from services** (verified). `AudioPlayer`/`Media` decide the kind from the URL's extension (`kindOf` in `packages/core/kit.tsx`), so share links need a `#.wav` hack: add `kind`. Connectors return JSON or bytes, never a playable URL; the relay refuses bytes (`packages/runtime/connector.ts`); Drime sends no CORS headers. Add a connector op `as: "url"` that returns a redirect's `Location` (a signed URL) through the relay too. The Embed page CSP (`packages/runtime/bridge.ts`) blocks every network source: allow `media-src`/`font-src` from the app's declared `hosts`.

### E. Tooling and docs (cheap, do first)
- **Unknown props are silent** (verified). `checks` instead of `@checks` was ignored without a warning. `lint()` should warn on unknown component props with the nearest name.
- **Docs disagree with code** (verified by the worker, not re-read by me): components.md says a horizontal ChoicePicker swipes on a phone; the renderer always wraps. Fix the doc or the code.
- **Local install** (verified). `/open?url=` is not parsed (only `/open#z<deflate>` and paste); the prebuilt `dist/` went stale and installed the app with empty data. Accept `?url=` for localhost files and make `npm run dev <file>` open the web build with the app installed.
- **Device-free visual check** (inference). Planned: a headless screenshot script (`<file> --size 390x844,1280x800`, not yet written) that renders an app headless and saves screenshots, so a port can be compared to its source without a person.

### F. Authoring, packaging, runtime, verification (second pass)
13. **Component templates with parameters** (verified need). The port needed a Python generator to emit 97 components; JSON cannot define a "labelled box" once and reuse it with different arguments (List templates only repeat over data). Add `templates: {name: {params, component}}` expanded at load; one definition, linted like any component.
14. **Readable expressions** (verified pain). Computeds like `{"if": {"gt": {"count": …}}}` nest deeply and are hard to review. Adopt a standard (JSONata or JSON Logic), or a compact string form compiled to today's tree; keep one evaluator.
15. **Hot reload** (verified pain). `npm run dev <app.json>` watches the file and reloads the installed app; every change this session needed regenerate → link → Replace → Allow.
16. **App vs content split** (verified). 507 KB package, all 171 verses loaded at once, 146k-character install link. Let a package reference content files loaded lazily and updated independently of the app (pairs with item 11).
17. **Short install links** (verified need). Content hash + local/relay fetch instead of the whole app deflated into the URL fragment.
18. **Embed frames size to content** (verified gap). The inner page reports its height (`utopia.resize` or a ResizeObserver over the bridge) instead of a fixed `height`.
19. **Embed frames react to data** (verified gap). The bridge has no change event; the port forces a reload by putting `<!-- ${/view/key} -->` at the top of a bound `html`, and the frame writes its own height to a bound path. Add `utopia.on(path, cb)` so a frame updates without reloading.
20. **App state in the URL** (inference). `/app/x?verse=45` style deep links for bookmarking and sharing; Back steps through in-app state.
21. **Keyboard shortcuts on actions** (inference). `keys: ["ArrowRight"]` on an action, listed in the shortcuts sheet.
22. **Bilingual content pattern** (observed). The same field in two languages (Telugu/English) with a person-level "show both / one" setting, instead of per-app UI.
23. **Playlist audio** (inference). Auto-advance to the next item's recording, remembered position, lock-screen/media-session controls on phones.
24. **Compare a port to its source** (verified need). a planned `compare <app> <reference-url>` script screenshots both at phone and desktop sizes and diffs them; would have caught every "not 1:1" round before the owner did.
25. **Strict mode for unused bindings** (verified). Unused computeds and actions (`/view/hasAudio`, `setAudio`) are warnings only; a `--strict` gate for ports fails on them.

### G. Seeing, hidden magic, dev loop, product UX
26. **Inspector overlay** (verified need). Click any element: its JSON component id, resolved props, bound paths and live values, plus a log of every action and data write. Most rounds were spent reading `basicCatalog.tsx` to learn why something rendered as it did.
27. **Component ids in the rendered page** (verified). Selecting an element gave React Native classes (`css-view-g5y9jx`), not `idxCard`. Dev mode stamps `data-component="<id>"` on every node.
28. **Text dump of the rendered screen** (inference). a planned `render:text <app> --size 390x844` script, which prints the laid-out tree with sizes; agents check layout without screenshots.
29. **Tests at a window size** (verified gap). `test:app` checks logic only; add `{"window": "compact"}` steps that assert visibility, size and stacking.
30. **Visible layout heuristics** (verified). Implicit rules (chips rows, wrapping button rows, tile grids, title+caption pairs, tab bar when a Button is `borderless`) each surprised the port; name each rule, show it in the inspector, allow opting out.
31. **Component reference generated from the renderer** (verified). A JSON Schema per component from code → editor autocomplete, lint and docs from one source; the hand-written ChoicePicker doc was wrong.
32. **Prop gallery** (inference). For each component, a live grid of every prop × window class.
33. **Trusted local sources** (verified). Every reinstall was install page → Replace → Allow & open; dev mode trusts localhost once and updates silently.
34. **Say what an update changes** (verified). Replace did not say saved data is kept (it hid the empty-audio bug): "UI updated · your data kept · 1 migration ran".
35. **Reset app data in dev** (verified need), plus a test runner for migrations over old data.
36. **`utopia doctor`** (verified). Catches a stale `dist/`, lists which port serves which build and whether it matches HEAD.
37. **Reserve ADR numbers** (verified). This draft's first version was lost when another lane took 0099; a `new-adr` script claims a number, or drafts are numbered at merge.
38. **Focus/reading mode** (inference). Hide the shell sidebar and the duplicate header for reading apps; at 1211 px the sidebar took ~25% and the title showed twice.
39. **Language tags on text** (inference). `lang: "te"` per text/field for screen readers, TTS and script-correct fonts.
40. **Resume where you left off** (inference). Reopen at the last screen and scroll position per app (the HTML keeps it in localStorage).
41. **In-app feedback** (inference). Circle a spot and send it to the author with the component id attached.

### H. Importing, AI authoring, devices, data and trust, process
42. **Import from HTML** (inference). `utopia import page.html` maps semantic HTML (nav, details, section, audio, button) to a draft app plus a list of what could not be expressed.
43. **Import a look** (inference). Extract palette, corners and fonts from source CSS into an app look (item 1).
44. **Port gap report** (verified need). `check-app --port` lists per screen what JSON could not express.
45. **JSON Patch editing** (inference). Agents send RFC 6902 patches to a running app with live preview instead of regenerating and reinstalling a 500 KB file.
46. **Agent dev tools over MCP** (inference). Install/update an app, read the rendered tree, dispatch an action, read data — as tools.
47. **Readable app version diffs** (inference). "Component `idxCard` removed, `strip` added, 2 actions changed".
48. **Open on a real phone in one step** (verified gap). QR code for the install link over LAN/Tailscale; every phone check here was an emulated 390×844.
49. **Accessibility audit per screen** (inference). a planned `a11y <app>` script: contrast, target size, missing labels, reading order.
50. **Performance overlay** (inference). Parse time, render time, computed re-evaluations per write; the 507 KB app was never measured.
51. **Undo for data writes** (inference), generic for every app.
52. **Previous app versions in app info** (inference), one-tap rollback after a bad Replace.
53. **A place for the person's own key** (owner-provided need). Per-app "Add your key" slot with its scope shown, stored in the secret store, never in the JSON.
54. **Plain-words permission prompt** (verified). "Allow & open" should say what `web` + `app.drime.cloud` allows.
55. **Credits** (inference). A standard `credits` field (text source, reciter, licence) shown in app info.
56. **Offline media cache** (inference). Recordings from declared hosts cached up to a size cap.
57. **Regenerate generated files on merge** (verified: master HEAD 41a6c14 is "commit regenerated files left stale by the merge"). Merge hook or CI check.
58. **Starter templates** (inference). A reader/study template: sections → items → detail, progress, done marks, audio.

### I. Study components, platform, AI, ops (all inference unless marked)
59. **Ruby text** (`<ruby>`): transliteration above/below the script.
60. **Parallel text**: script, roman and translation as aligned rows.
61. **Tap a word for its meaning**: word-by-word data as popovers on the text.
62. **Text synced to audio**: WebVTT cues highlight the chanted line, tap to seek.
63. **Cross-script search**: "vishnu" finds విష్ణు; transliteration-aware fuzzy match.
64. **Read aloud without a recording**: system TTS using the `lang` tag (161 of 171 verses have no audio — verified).
65. **Swipe for next/previous** on phones; haptic on done.
66. **Per-app text size and sepia/night mode**, kept for that app only.
67. **Progress map component**: done/not-done heatmap bound to a list.
68. **Flashcards / spaced repetition** generated from content lists (prompt field → answer field).
69. **Bookmarks, highlights, notes** on any list item, generic.
70. **Item of the day**: home-screen widget and reminder fed from a content list.
71. **Streaks and history**: "done on date" tracking with a calendar view.
72. **Share an item as an image card; print/export a sheet as PDF.**
73. **Declared required features**: `requires: ["Disclosure"]` with fallback; older Utopia says "update", not a broken render.
74. **Schemas for content lists**: validate all items at packaging (missing meanings/labels).
75. **App interface strings in the package**, so the app's own labels switch language.
76. **Signed community components**: vetted web components run in the frame with the bridge — between pure JSON and core edits.
77. **Cross-device sync of marks** via the relay, conflict-free (CRDT).
78. **Study groups**: shared progress in a room (reuses ADR 0105 rooms).
79. **Export the person's data** (marks, notes) as JSON/CSV in one tap.
80. **Split view**: two items or two apps side by side on desktop.
81. **"Ask about this item"**: LLM answer grounded only in the app's content, schema-wrapped, sources cited.
82. **Field provenance**: human / source / AI translation shown subtly.
83. **Porting benchmark**: "port this page" as a repeatable agent task measured in rounds to parity; this session is the first data point (7+ rounds — verified).
84. **"What's new" on update**, inside the app.
85. **Local crash reports**: on-device, exportable, no telemetry.

## Why

Each gap made a correct port look wrong or need a workaround that every similar app will repeat (fake disclosure, migration for content, URL hacks). They are table stakes in design systems (Material 3: dense components, expansion panels, theme scoping; Apple HIG: disclosure groups, per-app tint — inference, not re-checked). Fixing them generically keeps "apps are data" (ADR 0002) credible for real pages, not only new CRUD apps.

## Alternatives considered

- **Embed the original page** (`Embed` + `html`): pixel-identical today, but its CSP blocks fonts, media and network, it scrolls inside a fixed-height frame, and it opts out of native rendering, accessibility and theming. Keep it as an escape hatch.
- **A raw `style` prop**: rejected; breaks theming, high contrast and the contrast gate, against ADR 0002.
- **Global theme pack / global compact density**: the person's choice, not an app's; changes every app.
- **Do nothing**: ports stay "close", every app re-implements disclosure and content updates.

## Consequences

- Backward compatibility: kept. All additions are optional keys; old Utopias ignore them with a lint warning; stored data and exchanged formats are unchanged. Item 11 adds an optional list flag; apps without it behave as today.
- Order: E, 15, 24, 25 (tooling) → A2 (bug) → B5, B6 → C8, C9, 18, 19 → A1, A3, A4 → B7, C10 → D11, 16, 17, D12 → 13, 14 (authoring) → 20–23 → G (26–41: inspector, ids, doctor, trusted localhost first) → H (42–58) → I (59–85, as apps need them). Each item is its own lane with its own tests (goldens: an app without the new keys renders identically).
- Size (estimate, not measured): A2 ~5 lines; B5 ~80; B6 ~40; C8 ~60; C9 ~50; A1 ~120; D11 ~150; D12 ~80; E ~100. Needs core-allow entries (core frozen, ADR 0059).
- Rollback: per item, remove the key from the schema; apps fall back to today's rendering with a lint warning.
