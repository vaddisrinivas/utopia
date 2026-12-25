// Browser end-to-end tests (docs/contributor/testing.md): one project per suite, each in test/e2e/<name>.spec.ts.
//   npm run e2e                         the core suites          npx playwright test --project=xr    one suite
//   npx tsx scripts/crawl-bundle.mts    the click-everything crawler (project crawl): a review bundle, never part of the default run
//   E2E_FIREFOX=1 adds a Firefox run of share, onebox and apps; WebKit runs everywhere but macOS (its Playwright build asks the keychain for an item).
// The built app (dist/), the debug build (review/web-debug) and a sync relay are started here unless they are already up (mirror.sh and CI start nothing themselves).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { defineConfig, type Project } from "@playwright/test";

execFileSync(process.execPath, ["scripts/games-build.mjs", "--if-needed"], { stdio: "inherit" }); // the engines' pages are build output; specs read them when listed

const url = process.env.E2E_URL ?? "http://localhost:8094";
const debugUrl = process.env.E2E_DEBUG_URL ?? "http://localhost:8095";
const GL = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"]; // headless Chromium with a WebGL2 context (xr, engines, tap, live)
const suite = (name: string, use: Project["use"] = {}): Project => ({ name, testMatch: `${name}.spec.ts`, use });
/** A suite that runs in every supported engine: `name` in Chromium, `name:webkit` and `name:firefox` beside it. */
const engines = (name: string): Project[] => [
  suite(name),
  ...(process.platform === "darwin" ? [] : [{ ...suite(`${name}:webkit`, { browserName: "webkit" }), testMatch: `${name}.spec.ts` }]),
  ...(process.env.E2E_FIREFOX ? [{ ...suite(`${name}:firefox`, { browserName: "firefox" }), testMatch: `${name}.spec.ts` }] : []),
];

/** The matrix's web columns (test/e2e/journeys.spec.ts): the viewport classes, each in Chromium and (not on macOS, as `engines`) WebKit. Run with `npm run matrix:web`. */
const matrixWeb = (["web-phone", "web-tablet", "web-desktop"] as const).flatMap((device) =>
  [["chromium", "chromium"], ...(process.platform === "darwin" ? [] : [["webkit", "webkit"] as const])].map(([name, browserName]) => ({ ...suite(`matrix:${device}:${name}`, { browserName: browserName as "chromium", device }), testMatch: "journeys.spec.ts" })),
);

export default defineConfig({
  testDir: "test/e2e",
  outputDir: "review/e2e",
  timeout: 180_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL: url, channel: process.env.PW_CHANNEL || undefined, screenshot: "only-on-failure", trace: "retain-on-failure" }, // PW_CHANNEL=msedge: Edge (the Windows job in .github/workflows/devices.yml)
  webServer: [
    { command: `node scripts/serve.mjs dist ${new URL(url).port}`, port: +new URL(url).port, reuseExistingServer: true }, // E2E_URL=http://localhost:8194 serves this tree's dist on another port (another lane may hold 8094)
    { command: `node scripts/serve.mjs review/web-debug ${new URL(debugUrl).port}`, port: +new URL(debugUrl).port, reuseExistingServer: true }, // E2E_DEBUG_URL likewise: a tree whose 8095 another lane holds would replay that lane's stale debug build
    { command: "npx tsx scripts/relay.mts 8787", port: 8787, reuseExistingServer: true, env: { RELAY_RATE: "6000", RELAY_DIR: mkdtempSync(join(tmpdir(), "utopia-e2e-relay-")) } },
  ],
  projects: [
    suite("crawl"), suite("limits"), suite("echo"), suite("csp"), suite("embed"), suite("gallery"), suite("gate"), suite("os"), suite("offline"), suite("device"), suite("shell"), suite("settle"), suite("tabs"), suite("parity"), suite("screens"), suite("langqa"), suite("popup"),
    ...matrixWeb, ...engines("share"), ...engines("onebox"), ...engines("apps"),
    suite("appsettings"), suite("askfirst"), suite("settingsia"), suite("assistant"), suite("livehub"), suite("demo"), suite("demotracks"), suite("automations"), suite("describe"), suite("firstrun"), suite("workspace"), suite("sharejourney"), suite("sc1"), suite("homelayout"), suite("create-layout"),suite("homefinder", { launchOptions: { args: GL } }), suite("agents"), suite("notes"), suite("use"), suite("scan"), suite("board", { channel: "chromium" }), suite("live", { launchOptions: { args: ["--disable-features=WebRtcHideLocalIpsWithMdns", ...GL] } }), suite("party", { launchOptions: { args: ["--disable-features=WebRtcHideLocalIpsWithMdns", ...GL] } }),
    suite("notes-props"),
    suite("care"), suite("field"), suite("paste-install"), suite("recipient"), suite("rooms"), suite("shop"), suite("studio"), suite("world"),
    suite("tap", { launchOptions: { args: GL } }), suite("engines", { launchOptions: { args: GL } }), suite("xr", { launchOptions: { args: GL } }),
    ...["chromium", "webkit", "firefox"].map((b) => ({ ...suite(`games:${b}`, { browserName: b as "chromium" }), testMatch: "games.spec.ts" })), // needs the games catalog in the build (see the top of games.spec.ts)
  ],
});
