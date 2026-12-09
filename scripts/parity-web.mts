// Parity on the web (docs/design/parity.md, step 2): tsx scripts/parity-web.mts [debug url=http://localhost:8095] [pages url=http://localhost:8094]
// The debug build (EXPO_PUBLIC_UTOPIA_DEBUG=1) replays test/parity's recordings on its hidden /debug screen in Chromium, once per recorded time zone;
// every hash must equal the Node one in test/parity/recordings.json. The Pages build must have no such screen: its /debug goes home.
import { readFileSync } from "node:fs";
import { chromium, type Page } from "playwright";

const [url = "http://localhost:8095", pages = "http://localhost:8094"] = process.argv.slice(2);
const { zones, recordings } = JSON.parse(readFileSync("test/parity/recordings.json", "utf8")) as { zones: string[]; recordings: { app: string; hash: Record<string, string> }[] };
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined }); // PW_CHANNEL=msedge: Edge (the Windows job in .github/workflows/devices.yml)
const errors: string[] = [];
const ok: string[] = [], bad: string[] = [];
const expect = (name: string, pass: boolean) => (pass ? ok : bad).push(name);
const open = async (zone: string) => {
  const p = await (await browser.newContext({ timezoneId: zone, locale: "en-US", viewport: { width: 390, height: 844 } })).newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  return p;
};
/** The parity screen's result, read off the page: no script evaluated in it (its Content-Security-Policy refuses eval). */
const result = async (p: Page) => JSON.parse((await p.getByTestId("parity-result").textContent()) || "{}");

for (const zone of zones) {
  const p = await open(zone);
  await p.goto(`${url}/debug`, { waitUntil: "networkidle" });
  const screen = await p.getByTestId("parity-result").waitFor({ timeout: 20000 }).then(() => true, () => false);
  expect(`${zone}: ${url}/debug shows the parity screen (a build with EXPO_PUBLIC_UTOPIA_DEBUG=1)`, screen);
  if (!screen) continue;
  await p.getByTestId("parity-result").filter({ hasText: /"done":\s*true/ }).waitFor({ timeout: 60000 });
  const got = (await result(p)) as { zone: string; recorded?: string; locale: string; hashes: Record<string, string> };
  expect(`${zone}: the page runs in ${zone} (${got.zone}, ${got.locale})`, got.recorded === zone);
  const off = recordings.filter((r) => got.hashes[r.app] !== r.hash[zone]);
  expect(`${zone}: ${recordings.length - off.length} of ${recordings.length} replays match Node${off.map((r) => `\n    ${r.app}: ${got.hashes[r.app]} (Node ${r.hash[zone]})`).join("")}`, !off.length);
  await p.context().close();
}

// The Pages build: no parity screen, /debug lands on home
const p = await open("UTC");
await p.goto(`${pages}/debug`, { waitUntil: "networkidle" });
await p.waitForURL((u) => u.pathname === "/", { timeout: 10000 }).catch(() => undefined);
expect("the Pages build has no parity screen: /debug goes home", new URL(p.url()).pathname === "/" && !(await p.getByTestId("parity-result").count()));

expect("no page errors", !errors.length);
await browser.close();
console.log(ok.map((n) => `✓ ${n}`).join("\n"));
console.log(bad.map((n) => `✗ ${n}`).join("\n"));
if (errors.length) console.log(errors.slice(0, 3).join("\n"));
process.exit(bad.length ? 1 : 0);
