// Live Hub, two people on the local relay (SC7, ADR 0069): the owner shares the app, B joins and is let in as an editor, B sends a chat message and a party play, the owner receives both.
// No real people or services: both contexts are Playwright browsers on the lane's relay. Shots go to ~/.cache/utopia-shots/SC7/.
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import type { Page } from "@playwright/test";
import { allowIfAsked, body, check, poll, relay, sample, step, test, textHas, url } from "./fixtures";

test.use({ actionTimeout: 15_000 });
const SHOTS = `${homedir()}/.cache/utopia-shots/SC7`;
mkdirSync(SHOTS, { recursive: true });
const APP = "live-hub";

// --- the one place that knows how to reach the share sheet (it moves when sharing moves into the app's own settings page) ---
// It goes by the app's menu and the page's back link, not by URL: a reload in the middle of a share would re-read the app from storage.
const openShare = async (p: Page) => {
  if (!new URL(p.url()).pathname.startsWith(`/app/${APP}`)) { await p.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" }); await allowIfAsked(p, 1500); }
  if (!new URL(p.url()).pathname.endsWith("/settings")) {
    await p.getByRole("button", { name: "App menu" }).click();
    await p.getByRole("dialog").getByRole("button", { name: "Settings", exact: true }).click();
  }
  await p.getByRole("button", { name: "Sync now" }).or(p.getByRole("button", { name: "Start sharing" })).waitFor();
};
const closeShare = async (p: Page) => {
  await p.getByRole("link", { name: /, back$/ }).click();
  await p.getByRole("tab", { name: "Party" }).waitFor(); // back on the tab it was on: a shared round keeps this device's screen (1cda463ad)
};

const texts = (p: Page) => p.evaluate(() => { try { return (JSON.parse(localStorage.getItem("utopia:data:live-hub") ?? "{}").messages ?? []).map((e: { text: string }) => e.text) as string[]; } catch { return [] as string[]; } });
const has = async (p: Page, ...names: string[]) => { const w = await texts(p); return names.every((n) => w.includes(n)); };

/** Sync now from the sheet, and wait for the round to finish. */
const syncNow = async (p: Page) => {
  await openShare(p);
  const now = p.getByRole("button", { name: "Sync now" }); // gone once the share has closed or this device was removed
  if (await now.count()) { await now.click(); await textHas(p, /Synced|isn't shared/, 10000); }
  await closeShare(p);
};
/** The row of a device asking to join (or a member), then its button. */
const rowButton = (p: Page, title: string, button: string) => p.getByText(title).first().locator(`xpath=ancestor::*[.//*[@role="button" and normalize-space()="${button}"]][1]`).getByRole("button", { name: new RegExp(`^${button}(:|$)`) });
const sheetText = async (p: Page) => { await openShare(p); const x = await body(p); await closeShare(p); return x; };
const codeOf = async (p: Page) => (await sheetText(p)).match(/Waiting for the owner to add this device \(([^)]+)\)/)?.[1] ?? "";
const joinByBox = async (p: Page, link: string) => {
  await p.goto(url, { waitUntil: "networkidle" });
  await p.getByRole("button", { name: /^(Search, ask or make|Search)$/ }).first().click();
  await p.getByLabel("Search your apps", { exact: true }).fill(link);
  await p.getByRole("button", { name: /^Join this shared app/ }).waitFor();
  await p.keyboard.press("Enter");
  await p.waitForURL(new RegExp(`/app/${APP}`));
  await allowIfAsked(p, 3000);
  await p.getByRole("button", { name: "Open the family chat" }).waitFor();
};

const data = (p: Page, k: string) => p.evaluate((key) => (JSON.parse(localStorage.getItem("utopia:data:live-hub") ?? "{}") as Record<string, unknown[]>)[key] ?? [], k);
const sync2 = async (a: Page, b: Page, done: () => Promise<boolean>) => { for (let i = 0; i < 6; i++) { await syncNow(a); await syncNow(b); if (await done()) return true; } return done(); };

for (const [name, vp] of [["phone", { width: 390, height: 844 }], ["desktop", { width: 1280, height: 860 }]] as const)
test(`two people chat and watch together (${name})`, async ({ person }) => {
  test.setTimeout(300_000);
  const mk = (label: string) => person({ label, clip: true, console: true, viewport: vp });
  const [o, B] = [await mk("owner"), await mk("B")], [po, pb] = [o.page, B.page];
  await po.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" });
  await allowIfAsked(po);
  await sample(po);
  await po.screenshot({ path: `${SHOTS}/${name}-owner-home.png` });
  await openShare(po);
  await po.getByLabel("Relay URL").fill(relay);
  await po.getByRole("button", { name: "Start sharing" }).click();
  await po.getByRole("button", { name: "Copy link" }).click();
  const link = await po.evaluate(() => (window as unknown as { __clip: string }).__clip);
  check("the owner has an invite link", typeof link === "string" && link.includes("utopia-invite:"));
  await closeShare(po);
  await step("B joins from the one box", () => joinByBox(pb, link));
  const code = await codeOf(pb);
  await openShare(po);
  await po.getByRole("button", { name: "Sync now" }).click();
  await po.getByText(`Device ${code} asks to join`).first().waitFor({ timeout: 15000 });
  await rowButton(po, `Device ${code} asks to join`, "Editor").click();
  await po.getByText(`Device ${code} asks to join`).waitFor({ state: "hidden" });
  await closeShare(po);
  await syncNow(pb);
  check("B is an editor", await poll(async () => /Your role: editor/.test(await sheetText(pb)), 15000));

  // B writes in the family chat
  await sample(pb);
  await pb.getByRole("button", { name: "Open the family chat" }).click();
  await pb.getByLabel("Message", { exact: true }).fill("Hello from B");
  await pb.getByRole("button", { name: "Send", exact: true }).click();
  await textHas(pb, "Hello from B");
  await pb.screenshot({ path: `${SHOTS}/${name}-b-chat.png` });
  await pb.getByRole("button", { name: "Back", exact: true }).click();
  check("the owner receives B's message", await sync2(po, pb, async () => (await texts(po)).includes("Hello from B")), JSON.stringify(await texts(po)));

  // the owner starts the party; B sees it play
  await po.getByRole("tab", { name: "Party" }).click();
  await po.getByRole("button", { name: "Play / Pause" }).click();
  await po.screenshot({ path: `${SHOTS}/${name}-owner-party.png` });
  check("B sees the party playing", await sync2(po, pb, async () => ((await data(pb, "party")) as { playing: boolean }[])[0]?.playing === true));
  await pb.getByRole("tab", { name: "Party" }).click();
  await pb.screenshot({ path: `${SHOTS}/${name}-b-party.png` });
  await po.getByRole("tab", { name: "Car" }).click();
  check("B's message is not labelled Me on the owner's Car tab", /Latest: Guest \d+: Hello from B/.test(await body(po)));
  check("no blocked media card", !/blocked: not in this app/.test(await body(po)) && !/blocked: not in this app/.test(await body(pb)));
  await po.screenshot({ path: `${SHOTS}/${name}-owner-car.png` });
  await po.getByRole("tab", { name: "People" }).click();
  await po.screenshot({ path: `${SHOTS}/${name}-owner-people.png` });
});
