// Limits in a real browser (QUIRK3). An ordinary app with realistic data, and with data near each default limit, comes in through the one box
// and opens without a limits error; a payload over the limit says plainly what the limit is, how big this was and what to do (no silent failure).
// The 4 MB file limit is LIMITS.fileKB (packages/spec/src/format.ts); a page-to-app message is bridgeKB (tested in test/bridge-limit.test.ts).
import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import type { Page } from "@playwright/test";
import { allowIfAsked, body, check, step, test, textHas, url } from "./fixtures";

const pkg = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));
const MAX = 4096 * 1024;
// `{"notes":"…"}` is 12 bytes around the text.
const withData = (bytes: number) => JSON.stringify({ pkg, data: { notes: "x".repeat(bytes - 12) } });
// A link is `/open#z<base64 of raw-deflated file>` (sharing.ts linkFor): repetitive data is a short link that inflates past the limit, so both edges are reachable by link.
const paste = async (p: Page, text: string) => { await p.goto("about:blank"); await p.goto(`${url}/open#z${deflateRawSync(text, { level: 9 }).toString("base64")}`); }

test("an app with realistic and near-limit data opens; one over the limit says what to do", async ({ person }) => {
  const { page: p } = await person({ label: "owner" });
  for (const [name, bytes] of [["a year of notes (200 KB)", 200 * 1024], ["1 MB of data", 2 ** 20], ["a whole file just under the 4 MB limit", MAX - JSON.stringify({ pkg }).length - 64]] as const) {
    await step(name, async () => {
      await paste(p, withData(bytes));
      await allowIfAsked(p, 3000);
      check(`${name}: the app is offered`, await textHas(p, /Habits/, 30000), (await body(p)).slice(0, 200));
      check(`${name}: no limits error`, !/too big|limit is|exceeds/i.test(await body(p)), (await body(p)).slice(0, 200));
    });
  }
  await step("one byte over the limit says the size, the limit and what to do", async () => {
    await paste(p, withData(MAX + 1));
    check("the plain error appears", await textHas(p, /too big to open: 4\.0 MB; the limit is 4 MB\. Split the app, or share it as a file or backup instead/, 30000), (await body(p)).slice(0, 300));
  });
});
