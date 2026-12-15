// Parity on the web (docs/design/parity.md, step 2). The debug build (EXPO_PUBLIC_UTOPIA_DEBUG=1) replays test/parity's recordings on its hidden /debug screen in Chromium,
// once per recorded time zone; every hash must equal the Node one in test/parity/recordings.json. The Pages build must have no such screen: its /debug goes home.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { check, debugUrl, test, url } from "./fixtures";

const { zones, recordings } = JSON.parse(readFileSync("test/parity/recordings.json", "utf8")) as { zones: string[]; recordings: { app: string; hash: Record<string, string> }[] };
/** The parity screen's result, read off the page: no script evaluated in it (its Content-Security-Policy refuses eval). */
const result = async (p: Page) => JSON.parse((await p.getByTestId("parity-result").textContent()) || "{}");
const device = { viewport: { width: 390, height: 844 }, locale: "en-US", colorScheme: "light", intro: false, serviceWorkers: "allow" } as const;

for (const zone of zones) {
  test(`the debug build replays every recording in ${zone}`, async ({ person }) => {
    const { page: p } = await person({ ...device, timezoneId: zone });
    await p.goto(`${debugUrl}/debug`, { waitUntil: "networkidle" });
    const screen = await p.getByTestId("parity-result").waitFor({ timeout: 20000 }).then(() => true, () => false);
    check(`${zone}: ${debugUrl}/debug shows the parity screen (a build with EXPO_PUBLIC_UTOPIA_DEBUG=1)`, screen);
    if (!screen) return;
    await p.getByTestId("parity-result").filter({ hasText: /"done":\s*true/ }).waitFor({ timeout: 60000 });
    const got = (await result(p)) as { zone: string; recorded?: string; locale: string; hashes: Record<string, string> };
    check(`${zone}: the page runs in ${zone} (${got.zone}, ${got.locale})`, got.recorded === zone);
    const off = recordings.filter((r) => got.hashes[r.app] !== r.hash[zone]);
    check(`${zone}: ${recordings.length - off.length} of ${recordings.length} replays match Node${off.map((r) => `\n    ${r.app}: ${got.hashes[r.app]} (Node ${r.hash[zone]})`).join("")}`, !off.length);
  });
}

test("the Pages build has no parity screen: /debug goes home", async ({ person }) => {
  const { page: p } = await person({ ...device, timezoneId: "UTC" });
  await p.goto(`${url}/debug`, { waitUntil: "networkidle" });
  await p.waitForURL((u) => u.pathname === "/", { timeout: 10000 }).catch(() => undefined);
  check("the Pages build has no parity screen: /debug goes home", new URL(p.url()).pathname === "/" && !(await p.getByTestId("parity-result").count()));
});
