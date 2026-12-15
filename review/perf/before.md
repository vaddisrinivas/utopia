# Load speed (2026-12-15)

Production web build, headless Chromium, a throttled server (Fast 4G = 12 Mbps / 40 ms RTT; Slow 3G = 400 kbps / 400 ms RTT; both done by the server, so a service worker's own requests are slow too), no CPU throttle. Times in ms.

JS loaded at start (raw / gzip / brotli KB): 11907 / 2990 / 2340. All JS in the build: 21800 / 5334 / 4245. 3 startup scripts, 53 JS files.

| network | visit | first paint | Home interactive | first app screen | requests | KB sent by the server | ok |
|---|---|---:|---:|---:|---:|---:|---|
| none | cold | - | 1383 | 1001 | 111 | 19782 | yes |
| none | warm | - | 1043 | 565 | 8 | 1344 | yes |
| none | offline | - | 1231 | 561 | 1 | 4 | yes |
| fast4g | cold | - | 3382 | 982 | 52 | 5942 | yes |
| fast4g | warm | - | 1097 | 514 | 8 | 1344 | yes |
| fast4g | offline | - | 1178 | 593 | 1 | 4 | yes |
| slow3g | cold | - | 57814 | 717 | 15 | 4251 | yes |
| slow3g | warm | - | 1478 | 282 | 7 | 1343 | yes |
| slow3g | offline | - | 1194 | 595 | 1 | 5 | yes |
