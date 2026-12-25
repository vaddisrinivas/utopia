// Share journeys (QUIRK1), at phone and desktop size: what an owner reports by hand is checked here. The link and the QR are one real https URL (a camera opens it),
// a QR is read back from its pixels, and a short code carries a share through the relay into the one box. share.spec.ts covers the live-share conversation between four
// people; it never asked what the link or the QR said, and the app's own "Share link" was only matched with /^https?:\/\/\S+\/open#/ (any host, so a localhost link passed).
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import jsQR from "jsqr";
import type { Page } from "@playwright/test";
import { allowIfAsked, check, confirmSync, relay, sample, step, test, url } from "./fixtures";
import { httpMail } from "../../packages/sync/live";
import { putShort, shortLink, shortMail } from "../../packages/sync/shortcode";

const { PNG } = createRequire(`${process.cwd()}/`)("pngjs") as { PNG: { sync: { read(b: Buffer): { data: Uint8Array; width: number; height: number } } } }; // comes with Playwright
const APP = "group-expenses", SIZES = [{ name: "phone 390x844", width: 390, height: 844 }, { name: "desktop 1280x800", width: 1280, height: 800 }];
const DOMAIN = (JSON.parse(readFileSync("brand.json", "utf8")) as { domain: string }).domain;
const clip = (p: Page) => p.evaluate(() => (window as unknown as { __clip?: string }).__clip ?? "");
const openApp = async (p: Page) => { await p.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" }); await allowIfAsked(p, 1500); await sample(p); };
const menu = async (p: Page, item: string) => { await p.getByRole("button", { name: "App menu" }).click(); await p.getByText(item, { exact: true }).click(); };
/** Shares an app live from its settings, as its owner would, and returns the invite its Copy link gives. */
const inviteOf = async (p: Page, app: string) => {
  await p.goto(`${url}/app/${app}`, { waitUntil: "networkidle" });
  await allowIfAsked(p, 3000);
  await p.goto(`${url}/app/${app}/settings?section=people`, { waitUntil: "networkidle" });
  await p.getByLabel("Relay URL").fill(relay);
  await p.getByRole("button", { name: "Start sharing" }).click();
  await p.getByRole("button", { name: "Copy link" }).click();
  return (await clip(p)).replace(/^https?:\/\/[^#]+#/, "");
};
/** Pairs a device with the relay (none is built in, so a code never guesses one), like a person would: a sync link in the one box. A code of its own: a shared one would sync another run's apps onto this "new" friend. */
const pair = async (p: Page) => {
  await p.goto(`${url}/find`, { waitUntil: "load" });
  await p.getByLabel("Search your apps", { exact: true }).fill(`utopia-sync:${JSON.stringify({ relay, code: `friend-${randomUUID()}` })}`);
  await p.keyboard.press("Enter");
  await confirmSync(p);
};
/** The text a QR on screen says, read from its pixels the way a camera would. Named by its size, so this waits for the QR: the start-up picture is a drawing too. */
const readQr = async (p: Page) => {
  const svg = await p.locator('svg[viewBox="0 0 180 180"]').last().evaluate((e) => e.outerHTML);
  // The sheet draws a ~1000-character link at ~1.3 px per module, which no decoder reads; a camera held close sees the same code large, so the code is redrawn big on a white page.
  const big = await p.context().newPage();
  await big.setContent(`<body style="margin:0;background:#fff;padding:60px"><div style="width:1200px;height:1200px">${svg.replace(/<svg /, '<svg style="width:100%;height:100%" ')}</div>`);
  const png = PNG.sync.read(await big.screenshot({ fullPage: true }));
  await big.close();
  return jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data ?? "";
};
/** The address the camera opens, on this test's own server instead of the public one. */
const local = (u: string) => u.replace(`https://${DOMAIN}`, url);

for (const size of SIZES) {
  test.describe(size.name, () => {
    test("share link: a real https address that opens the app on the other side", async ({ person }) => {
      const a = await person({ label: "owner", clip: true, viewport: size }), b = await person({ label: "friend", viewport: size });
      await openApp(a.page);
      await menu(a.page, "Share link");
      const link = await clip(a.page);
      check("the link is https on the public web base", link.startsWith(`https://${DOMAIN}/open#`), link.slice(0, 50));
      await step("the friend opens the link and lands on the app", async () => {
        await b.page.goto(local(link), { waitUntil: "networkidle" });
        await allowIfAsked(b.page, 3000);
        await b.page.getByRole("heading", { name: "Group Expenses", level: 1 }).or(b.page.getByText("Group Expenses").first()).first().waitFor({ timeout: 15000 });
      });
    });

    test("QR code: a camera reads a well-formed https address", async ({ person }) => {
      const a = await person({ label: "owner", clip: true, viewport: size });
      await openApp(a.page);
      await menu(a.page, "QR code");
      const text = await readQr(a.page);
      check("the QR says the app's https address on the public web base, without its data (86b1bef37)", text === `https://${DOMAIN}/app/${APP}`, text.slice(0, 60));
    });

    test("short code: typed into the one box, it joins the share it stands for", async ({ person }) => {
      const a = await person({ label: "owner", clip: true, viewport: size }), b = await person({ label: "friend", viewport: size });
      await openApp(a.page);
      await a.page.getByRole("button", { name: "App menu" }).click();
      await a.page.getByRole("dialog").getByRole("button", { name: "Settings", exact: true }).click();
      await a.page.getByLabel("Relay URL").fill(relay);
      await a.page.getByRole("button", { name: "Start sharing" }).click();
      await a.page.getByRole("button", { name: "Copy link" }).click();
      const invite = (await clip(a.page)).replace(/^https?:\/\/[^#]+#/, "");
      const code = await putShort(shortMail(relay), [invite]); // what the share sheet does for a code
      await pair(b.page);
      await b.page.goto(url, { waitUntil: "networkidle" });
      await b.page.getByRole("button", { name: /^(Search, ask or make|Search)$/ }).first().click();
      await b.page.getByLabel("Search your apps", { exact: true }).fill(`${code.slice(0, code.length / 2)}-${code.slice(code.length / 2)}`.toLowerCase());
      await b.page.getByRole("button", { name: /^Join with this share code/ }).waitFor();
      await b.page.keyboard.press("Enter");
      await b.page.waitForURL(new RegExp(`/app/${APP}`), { timeout: 20000 });
    });

    // Several apps under one code, which older versions could make (joinCode in packages/device/shareScope.ts, tested in test/quirk1-share.test.ts).
    // Only this receiving half can be reached by a person: no screen makes one, so the code is made here the way it makes one.
    test("a code for several apps: its link asks nothing, joins them all and opens Home with them on it", async ({ person }) => {
      const a = await person({ label: "owner", clip: true, viewport: size }), b = await person({ label: "friend", viewport: size });
      const invites = [await inviteOf(a.page, APP), await inviteOf(a.page, "club-dues")];
      const code = await putShort(shortMail(relay), invites);
      await pair(b.page);
      await b.page.goto(local(shortLink(DOMAIN, code)), { waitUntil: "networkidle" });
      await b.page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
      for (const name of ["Group Expenses", "Club Dues"]) await step(`${name} is on the friend's Home`, () => b.page.getByRole("button", { name: new RegExp(`^${name}`) }).filter({ visible: true }).first().waitFor());
      const ids = await b.page.evaluate(() => JSON.parse(localStorage.getItem("utopia:apps") ?? "[]") as string[]);
      check("both apps are installed", [APP, "club-dues"].every((id) => ids.includes(id)), ids.join());
    });
  });
}
