// A built-in app's update asks for more (row 427): at start the app is updated and runs on, the new thing stays off, and its first use asks
// (src/app/_layout.tsx holds it, src/app/app/[id]/index.tsx draws AskFirst). The update is made by ageing the stored copy: the same app as it was
// before it asked to share. The next start puts the shipped one back over it, as after a new release.
import type { Page } from "@playwright/test";
import { expect, sample, test, url } from "./fixtures";

const ID = "business-card";
const stored = (p: Page, key: string) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null"), `utopia:${key}:${ID}`);
/** The web keeps saved data in IndexedDB behind `localStorage`, put in its place once loaded (sync/storage/kv.ts). */
const loaded = (p: Page) => p.waitForFunction(() => !(localStorage instanceof Storage));
const copied = (p: Page) => p.evaluate(() => (window as unknown as { __clip?: string }).__clip ?? "");
const question = (p: Page) => p.getByText("This update would also like:");
const share = (p: Page) => p.getByRole("button", { name: "Share card" });
const open = async (p: Page) => { await p.goto(`${url}/app/${ID}`); await expect(share(p)).toBeVisible(); };

/** An app allowed in its older version, then updated by a start of Utopia; the question is on screen. */
async function updatedAndAsked(p: Page) {
  await p.goto(`${url}/app/${ID}`); // it ships, but a first run no longer puts it on Home: opening it gets it, and whoever has it still gets each release's copy
  await p.getByRole("button", { name: "Allow & open" }).click();
  await sample(p);
  await p.getByRole("button", { name: "Add your details" }).click();
  await p.getByLabel("Name", { exact: true }).fill("Ada Example");
  await p.getByRole("button", { name: "Done" }).click();
  await expect(share(p)).toBeVisible();
  await p.goto(`${url}/settings`, { waitUntil: "networkidle" }); // not the app: only a start can update it; idle, so this start is done with the old copy
  await loaded(p);
  await p.evaluate((k) => {
    const pkg = JSON.parse(localStorage.getItem(k)!);
    pkg.utopia.permissions = pkg.utopia.permissions.filter((x: string) => x !== "share");
    pkg.utopia.rev = "before-share";
    localStorage.setItem(k, JSON.stringify(pkg));
    localStorage.removeItem(`utopia:signer:${pkg.utopia.id}`); // the start-up copy is the unsigned one; one pinned to its publisher (now and then here) updates when opened instead
    // the older release noted its own copy as the one it brought (runtime/startersKept.ts); without this the copy counts as the person's own and stays
    const id = pkg.utopia.id, brought = JSON.parse(localStorage.getItem("utopia:shipped") ?? "{}");
    localStorage.setItem("utopia:shipped", JSON.stringify({ ...brought, [id]: ["before-share"] }));
  }, `utopia:pkg:${ID}`);
  await p.waitForTimeout(1500); // the write reaches IndexedDB a moment later
  await p.goto(`${url}/`);
  await expect.poll(async () => (await stored(p, "pkg"))?.utopia.permissions ?? []).toContain("share"); // updated
  await expect.poll(() => stored(p, "had")).not.toBeNull();
  expect((await stored(p, "had")).permissions, "share waits for a yes").not.toContain("share");
  expect(await stored(p, "grant"), "the app itself stays allowed").toBe(true);
  await open(p);
  await expect(question(p), "no question until the new thing is used").toBeHidden();
  await share(p).click();
  await expect(question(p)).toBeVisible();
  await expect(p.getByRole("button", { name: "Allow the new things & open" })).toBeVisible();
  expect(await copied(p), "off until yes").toBe("");
  await p.waitForTimeout(600); // the sheet fades in: the picture is of it, not of the fade
  await p.screenshot({ path: test.info().outputPath("question.png") });
}

test("an update that asks for more: after No the app still works, without the new thing", async ({ person }) => {
  const { page } = await person({ clip: true });
  await updatedAndAsked(page);
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(question(page)).toBeHidden();
  await expect(page.getByText(/may not use .*turn it on in Settings/)).toBeVisible();
  await expect(share(page), "the app is not shut").toBeVisible();
  await page.screenshot({ path: test.info().outputPath("after-no.png") });
  expect(await copied(page)).toBe("");
  await open(page); // after a reload: still off, not asked again, still usable
  await share(page).click();
  await expect(page.getByText(/may not use .*turn it on in Settings/)).toBeVisible();
  await expect(question(page)).toBeHidden();
  expect(await copied(page)).toBe("");
  expect((await stored(page, "had")).permissions).not.toContain("share");
});

test("an update that asks for more: after Yes it is on, also after a reload", async ({ person }) => {
  const { page } = await person({ clip: true });
  await updatedAndAsked(page);
  await page.getByRole("button", { name: "Allow the new things & open" }).click();
  await expect(question(page)).toBeHidden();
  await expect.poll(() => copied(page), { message: "the tap that asked goes on" }).not.toBe("");
  await page.screenshot({ path: test.info().outputPath("after-yes.png") });
  await open(page);
  expect(await copied(page)).toBe("");
  await share(page).click();
  await expect.poll(() => copied(page)).not.toBe("");
  await expect(question(page)).toBeHidden();
  expect(await stored(page, "had"), "nothing left open").toBeNull();
});
