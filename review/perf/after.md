# Load speed (2026-12-15)

Production web build, headless Chromium, a throttled server (Fast 4G = 12 Mbps / 40 ms RTT; Slow 3G = 400 kbps / 400 ms RTT; both done by the server, so a service worker's own requests are slow too), no CPU throttle. Times in ms.

JS loaded at start (raw / gzip / brotli KB): 10306 / 2620 / 2064. All JS in the build: 21805 / 5337 / 4238. 3 startup scripts, 56 JS files.

| network | visit | first paint | Home interactive | first app screen | requests | KB sent by the server | ok |
|---|---|---:|---:|---:|---:|---:|---|
| none | cold | 16 | 1305 | 996 | 17 | 4133 | yes |
| none | warm | 16 | 1018 | 546 | 5 | 67 | yes |
| none | offline | 16 | 1003 | 529 | 1 | 5 | yes |
| fast4g | cold | 64 | 3075 | 990 | 17 | 4133 | yes |
| fast4g | warm | 16 | 1016 | 565 | 6 | 68 | yes |
| fast4g | offline | 16 | 997 | 521 | 1 | 5 | yes |
| slow3g | cold | 452 | 51364 | 708 | 12 | 4127 | yes |
| slow3g | warm | 16 | 1022 | 331 | 5 | 65 | yes |
| slow3g | offline | 16 | 1024 | 549 | 1 | 7 | yes |

Notes: before and after were measured at the same time on one machine (CPU shared), headless Chromium, no CPU throttle; a phone is several times slower to parse. "Before" first paint is blank (no value: nothing paints until the entry script runs, about Home time). Cold bytes before include the service worker's install racing the first load (19.8 MB); after it waits for Home and idle (4.1 MB). Warm and offline visits are made after the first visit on a fast link, then the link is slowed.
Startup JS (gzip): 2990 KB before, 2633 KB after (entry chunk 9.9 to 8.3 MB raw). Not met: cold Fast 4G 3.1 s (target 3 s), warm Home 1.0 s (target under 1 s): the rest is the entry script's parse and first React render (profile: about 0.6 s parse, 0.5 s render).
