// Odd Pack, the live party game (SC2, docs/decisions/0032-play-together-live.md): one host page (the web app, the game in its sealed frame) and two phones, each its own browser context,
// joined by real WebRTC through the local relay. They pick, the round reveals, six rounds play out, the host shows the winner and the phones say the game is over. Shots go to ~/.cache/utopia-shots/SC2/.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Frame, Page } from "@playwright/test";
import { gameId } from "@utopia/spec/gameEntry";
import { check, confirmSync, relay, sample, test, url } from "./fixtures";

const SHOTS = join(homedir(), ".cache/utopia-shots/SC2");
const game = (p: Page): Frame => p.frames().find((f) => f.parentFrame()?.parentFrame())!;
const entry = JSON.parse(readFileSync("games/party/entry.json", "utf8")) as { files: { path: string }[] };
const files = new Map(entry.files.map((f) => [f.path, readFileSync(`games/party/files/${f.path}`)]));
const id = gameId(entry as never);
const serve = (p: Page) => p.route("https://games.test/**", (r) => {
  const rest = r.request().url().replace("https://games.test/party/", ""), f = rest.startsWith("files/") ? files.get(rest.slice(6)) : undefined, cors = { "access-control-allow-origin": "*" };
  return rest === "entry.json" ? r.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(entry) }) : f ? r.fulfill({ status: 200, headers: cors, body: f }) : r.fulfill({ status: 404 });
});

test("Odd Pack: two phones play six rounds against the TV", async ({ person }) => {
  test.setTimeout(240_000);
  const mk = async (w: number, h: number) => (await person({ viewport: { width: w, height: h }, colorScheme: "dark" })).page;
  const host = await mk(1440, 900);
  await serve(host);
  await host.goto(`${url}/find`, { waitUntil: "load" });
  await host.getByLabel("Search your apps", { exact: true }).fill(`utopia-sync:${JSON.stringify({ relay, code: "0123-4567-89ab-cdef-0123-4567" })}`);
  await host.keyboard.press("Enter");
  await confirmSync(host);
  const pads = await Promise.all([1, 2].map(() => mk(375, 812)));
  const names = ["Ana", "Bo"];

  await host.goto(`${url}/game/${id}?url=${encodeURIComponent("https://games.test/party/entry.json")}`, { waitUntil: "load" });
  await host.getByRole("button", { name: /Add and play|^Play$/ }).click();
  await host.locator("iframe[title=Game]").waitFor();
  const t = host.getByLabel("Code", { exact: true });
  await t.waitFor();
  const code = ((await t.textContent()) ?? "").trim();
  check(`the host shows a code and a QR to join`, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){2}$/.test(code) && (await host.locator('[role="img"] svg').count()) === 1, code);
  await game(host).getByRole("heading", { name: "Odd Pack" }).waitFor();
  check(`Start waits for two players`, await game(host).getByRole("button", { name: /^Start/ }).isDisabled());
  await host.screenshot({ path: join(SHOTS, "host-lobby-desktop.png") });

  await Promise.all(pads.map((p) => p.goto(`${url}/play/${code}?relay=${encodeURIComponent(relay)}`, { waitUntil: "load" })));
  for (const [i, p] of pads.entries()) {
    await p.getByLabel("Your name").fill(names[i]);
    await p.getByRole("button", { name: "Join" }).click();
    const letIn = host.getByRole("button", { name: "Let in" }).first();
    await letIn.waitFor();
    await letIn.click();
    await host.waitForTimeout(150);
  }
  await Promise.all(pads.map((p) => p.locator("header b").waitFor({ timeout: 20000 })));
  check(`both names show in the lobby`, (await Promise.all(names.map((n) => game(host).locator(".who").getByText(n).count()))).every((c) => c === 1));
  await pads[0].screenshot({ path: join(SHOTS, "phone-lobby-mobile.png") });
  await game(host).getByRole("button", { name: /^Start/ }).click();

  const rounds = 6;
  for (let r = 0; r < rounds; r++) {
    await game(host).getByText(`Round ${r + 1} of ${rounds}`).waitFor({ timeout: 20000 });
    await game(host).locator(".clock").waitFor();
    const q = ((await game(host).locator("h2").textContent()) ?? "").slice(0, 60);
    await Promise.all(pads.map((p) => p.getByRole("heading", { name: q }).waitFor({ timeout: 20000 })));
    check(`round ${r + 1}: the host shows the question and four answers`, (await game(host).locator(".opt").count()) === 4 && (await game(host).locator(".round").textContent())?.includes(`Round ${r + 1} of ${rounds}`) === true);
    if (r === 0) { await host.screenshot({ path: join(SHOTS, "host-round-desktop.png") }); await pads[0].screenshot({ path: join(SHOTS, "phone-pick-mobile.png") }); }
    // Ana always takes the first tile; Bo takes the first on even rounds (a herd, 0 points) and the second on odd ones (a split, 1 each)
    const tiles = (p: Page) => p.locator("button:not([disabled])[aria-label]");
    await tiles(pads[0]).first().click();
    await tiles(pads[1]).nth(r % 2).click();
    await Promise.all(pads.map((p) => p.getByRole("heading", { name: /^You scored \+\d/ }).waitFor({ timeout: 20000 })));
    const want = r % 2 ? "+1" : "+0";
    check(`round ${r + 1}: the phones say what they scored (${want})`, (await Promise.all(pads.map((p) => p.getByRole("heading", { name: new RegExp(`You scored \\${want}$`) }).count()))).every((c) => c === 1));
    if (r === 1) { await host.screenshot({ path: join(SHOTS, "host-reveal-desktop.png") }); await pads[1].screenshot({ path: join(SHOTS, "phone-reveal-mobile.png") }); }
  }
  await game(host).getByRole("heading", { name: "Ana & Bo win", exact: true }).waitFor({ timeout: 20000 });
  const rows = await game(host).locator("table tr").allTextContents();
  check(`the host ranks both players, Ana and Bo on 3 points each (three split rounds), Ana first`, rows.length === 2 && /^1\. Ana3$/.test(rows[0]) && /^2\. Bo3$/.test(rows[1]), rows.join(" | "));
  await host.screenshot({ path: join(SHOTS, "host-end-desktop.png") });
  await Promise.all(pads.map((p) => p.getByText("Game over").first().waitFor({ timeout: 10000 })));
  await pads[0].screenshot({ path: join(SHOTS, "phone-end-mobile.png") });
});

for (const [label, viewport] of [["mobile", { width: 375, height: 812 }], ["desktop", { width: 1440, height: 900 }]] as const)
  test(`Party Game app: host, pick, reveal, TV board and leaderboard (${label})`, async ({ person }) => {
    test.setTimeout(120_000);
    const { page: p } = await person({ viewport, colorScheme: "dark" });
    await p.goto(`${url}/discover`, { waitUntil: "load" }); // a person pastes the app's JSON into Discover's link box
    await p.getByRole("button", { name: "Paste link" }).click();
    await p.locator("input,textarea").last().fill(readFileSync("apps/party-game.utopia.json", "utf8"));
    await p.getByRole("button", { name: "Install", exact: true }).click();
    await p.getByRole("button", { name: "Allow & open" }).click({ timeout: 8000 }).catch(() => undefined);
    await sample(p); // a fresh app opens empty (ADR 0077)
    await p.getByRole("button", { name: "Host a party" }).waitFor();
    await p.screenshot({ path: join(SHOTS, `app-home-${label}.png`) });
    await p.getByLabel("Name this party").fill("E2E night");
    await p.getByRole("button", { name: "Host a party" }).click();
    await p.getByLabel("Your name").fill("Ann");
    await p.getByRole("button", { name: /^A:/ }).click();
    check(`a pick is counted`, await p.getByText("Round 0 · 1 picked").isVisible());
    await p.getByRole("button", { name: "Reveal" }).click();
    check(`reveal shows how many picked each answer`, await p.getByText(/1 picked · \+0/).first().isVisible());
    await p.screenshot({ path: join(SHOTS, `app-room-${label}.png`) });
    await p.getByRole("button", { name: "Back" }).first().click();
    await p.getByRole("button", { name: "TV board" }).click();
    await p.getByText(/^Join code: g/).waitFor();
    check(`the TV board shows the question`, (await p.getByText(/^A: \S/).count()) > 0);
    await p.waitForTimeout(800);
    await p.screenshot({ path: join(SHOTS, `app-tv-${label}.png`) });
    await p.getByRole("button", { name: "Back" }).first().click();
    await p.getByRole("button", { name: "Leaderboard" }).click();
    await p.getByText(/\d+ pts/).first().waitFor();
    await p.waitForTimeout(800);
    check(`the leaderboard names each player with points`, (await p.getByText(/^Ana$/).count()) > 0 && (await p.getByText(/^\d+ pts$/).count()) > 0);
    await p.screenshot({ path: join(SHOTS, `app-scores-${label}.png`) });
  });
