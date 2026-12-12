# Platform audit, 2026-12-12 (branch `platform`)

Method: web build served statically, Chromium headless via Playwright (390x844 and 1440x900), local relay, axe-core on 59 screens (30 routes x 2 widths), 12 Tab presses per screen, console and network errors per screen. Scripts: `review/platform/measure.mts`, `axe.mts`, `sync-rtt.mts`, `bundle-size.mts`, `ms.mts`.

Caveat: the machine ran at load average 100 to 200 (other lanes building), so wall-clock numbers are only comparable as relative. CPU-time and byte counts are load-independent and are the numbers to trust. Android emulator was not measured: no headless emulator could run at that load.

## Baseline numbers
| Measure | Value |
|---|---|
| Cold start, input visible (1x / 4x CPU) | 679 ms / 2332 ms; FCP 572 / 2220 ms |
| Long tasks on cold start (1x / 4x) | 243 ms / 1679 ms (a 759 ms task at 4x) |
| Warm reload to input | 320 ms |
| App open to usable | 365 ms; click app to idle 160 to 230 ms |
| JS heap | 25 MB |
| Startup JS | 2452 KB gzipped (entry 8.3 MB raw) |
| Sync round trip, local relay (protocol only) | push 143 ms, pull 16 ms, edit A to relay to B 14 to 112 ms, idle pull 5 ms |
| One box app search, CPU per key (1054 apps) | 113 ms index build + 0.2 to 4 ms search |
| axe, 59 screens | serious: 50 label mismatch, 6 aria-prohibited, 2 scrollable, 2 nested-interactive; critical: 2 aria-allowed-attr (19 nodes); moderate: 90 region, 46 no main landmark |
| Console | expo-notifications warning on 90 of 90 screens |
| Keyboard | Tab reaches every control, visible focus ring everywhere, no traps |

## Top 20, ranked by owner impact
| # | Finding | Status |
|---|---|---|
| 1 | A device only pulled when Home focused, an app opened or it had its own edit: a tab or phone left on an app never saw the other device's change | FIXED `syncWake.ts`: pulls on return to front, on `online`, every 60 s in front; one at a time, 5 s apart. Idle pull costs 5 ms, so cheap |
| 2 | One box rebuilt a MiniSearch index over the whole catalog on every keystroke (113 ms CPU desktop, several times that on a phone) | FIXED cached per list: per key about 113 ms to about 2 ms CPU (test: built once for 7 keys) |
| 3 | AI SDK (about 960 KB raw) in the first load through `shell/voice.ts`, undoing an earlier win | FIXED startup 2452 to 2235 KB gz (-8.8%), entry 8.3 to 7.3 MB raw; budget ratcheted to 2260 |
| 4 | Any bad link shows the router's developer "Unmatched Route / Sitemap" page | FIXED `+not-found.tsx`: plain page, "your data is untouched", Go to Home |
| 5 | Raw errors ("Failed to fetch", "Load failed", 401 bodies) in one box, scanner, shared links, assistant | FIXED `shell/failure.ts` says no connection / key refused / busy, and what to do |
| 6 | Cold start on a mid-range phone (4x): 2.3 s, 1.7 s of long tasks. Biggest entry parts: reanimated 652 KB, zod 528 KB, expo-router 485 KB, vector-icons 455 KB, strings 357 KB, tools list 352 KB, sanscript 202 KB, date-fns 198 KB (raw) | OPEN: next win is lazy sanscript, yaml, tools list; zod to a smaller build |
| 7 | Sidebar Search button's label differs from its visible text (50 serious axe hits, every wide screen) | FIXED label is "Search" plus the shortcut |
| 8 | `aria-expanded` on plain text (critical, 19 nodes in Discover) | FIXED. Open: tap-to-expand long text is not keyboard reachable |
| 9 | Icons labelled on a div without a role (6) | FIXED `role="img"` |
| 10 | Modes rows put a button inside a button | FIXED `Row side`: the control sits beside the pressable part |
| 11 | No main or navigation landmark on any screen (136 moderate) | FIXED `role="main"` and `role="navigation"` |
| 12 | `shell-check` axe covered 4 screens | FIXED now also Data, Sync, Modes |
| 13 | expo-notifications warning on every web load, plus about 45 KB of dead code on web | OPEN: needs a Metro web stub; `packages/native/device.ts` imports it statically |
| 14 | Discover pack buttons: label differs from visible text | OPEN: lives in `apps/system/discover.utopia.json` (off limits for this lane) |
| 15 | Fuzzy one-box matches are noisy: "calculator" lists Lift Log and HIIT Circuits; Enter opens the first | OPEN: design call (put Ask first when only fuzzy hits) |
| 16 | Argon2id key derivation (250 ms desktop) runs on the main thread when sync is on | OPEN: move to a worker or idle time |
| 17 | Settings › Sync says "Pending changes: 8 / 1 waiting" while sync is off | OPEN: copy |
| 18 | `/publish` empty state: scrollable region with nothing focusable (serious) | OPEN |
| 19 | Aborted `fetch` of `/` on every page load (net::ERR_ABORTED), source not found (possibly the service worker) | OPEN |
| 20 | Android emulator, iOS and Mac not measured (machine load) | OPEN |

## After (relative, same method)
| Measure | Before | After |
|---|---|---|
| Startup JS gzipped | 2452 KB | 2235 KB |
| Largest chunk gzipped | 2095 KB | 1871 KB |
| One box CPU per key | about 113 ms | about 2 ms |
| axe on the 6 screens re-checked | serious/critical as above | only Discover pack labels and /publish scroll remain (Search label fix confirmed in code, not re-run after the last edit) |
| Sync propagation to an idle device | never until navigation | within 60 s, at once on focus |

Wall-clock cold start was not re-measured cleanly: the run was started and the load average never fell. Byte and CPU figures above are the reliable ones.
