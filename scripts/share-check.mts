// Live app sharing among four people in real browsers: tsx scripts/share-check.mts [--browser chromium,webkit,firefox] [--url http://localhost:8094] [--relay http://localhost:8787]
// WebKit is not run on macOS (its Playwright build prompts for a keychain item): it is skipped with that reason printed, and CI runs it on Linux. Chromium and Firefox run locally.
// The owner shares Group Expenses on the local relay. B and C join by pasting the link into the one box, D through Settings → Storage → More.
// The owner approves B and C as editors and D as a viewer (the short codes must match), all four converge, the viewer is refused, two people edit one field offline (nothing is lost, ADR 0022),
// the owner removes C (new code; C keeps its copy and stops receiving), D leaves, the owner stops sharing, and sharing one app exposes no other app's data.
import { mkdirSync } from "node:fs";
import type { Browser, Page } from "playwright";
import { allowIfAsked, body, eachBrowser, flags, person, summary, textHas, type T } from "./lib/browsers.mts";

const APP = "group-expenses", { url, relay } = flags;
mkdirSync("review/share", { recursive: true });
const t0 = Date.now();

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
  await p.getByRole("button", { name: "+ Expense" }).waitFor();
};

const expenses = (p: Page) => p.evaluate(() => { try { return (JSON.parse(localStorage.getItem("utopia:data:group-expenses") ?? "{}").expenses ?? []).map((e: { what: string }) => e.what) as string[]; } catch { return [] as string[]; } });
const has = async (p: Page, ...names: string[]) => { const w = await expenses(p); return names.every((n) => w.includes(n)); };
const poll = async (f: () => Promise<boolean>, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await new Promise((r) => setTimeout(r, 250)); } return f(); };

/** Sync now from the sheet, and wait for the round to finish. */
const syncNow = async (p: Page) => {
  await openShare(p);
  const now = p.getByRole("button", { name: "Sync now" }); // gone once the share has closed or this device was removed
  if (await now.count()) { await now.click(); await textHas(p, /Synced|isn't shared/, 10000); }
  await closeShare(p);
};
/** Everyone syncs, in turn, until `done` holds (a round trip through the relay moves one hop). */
const converge = async (people: Page[], done: () => Promise<boolean>, rounds = 6) => {
  for (let i = 0; i < rounds; i++) {
    for (const p of people) await syncNow(p);
    if (await done()) return true;
  }
  return done();
};
const addExpense = async (p: Page, what: string, amount = "10") => {
  await p.getByRole("button", { name: "+ Expense" }).click();
  await p.getByLabel("What").fill(what);
  await p.getByLabel("Amount", { exact: true }).fill(amount);
  await p.getByRole("button", { name: "Save", exact: true }).click();
  await poll(() => has(p, what), 8000);
};
const rename = async (p: Page, to: string) => {
  await p.getByText("Expenses", { exact: true }).first().click();
  await p.getByRole("button", { name: /^Edit\b/ }).last().click(); // the oldest expense, Cabin rental
  const f = p.getByLabel("What");
  await f.fill(to);
  await p.getByRole("button", { name: "Save", exact: true }).click();
  await poll(() => has(p, to), 8000);
};
const sheetText = async (p: Page) => { await openShare(p); const x = await body(p); await closeShare(p); return x; };
const codeOf = async (p: Page) => (await sheetText(p)).match(/Waiting for the owner to add this device \(([^)]+)\)/)?.[1] ?? "";
const joinByBox = async (p: Page, link: string) => {
  await p.goto(url, { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "Search your apps, get one, ask Utopia, or make an app" }).first().click();
  await p.getByLabel("Search your apps", { exact: true }).fill(link);
  await p.getByRole("button", { name: /^Join this shared app/ }).waitFor();
  await p.keyboard.press("Enter");
  await p.waitForURL(new RegExp(`/app/${APP}`));
  await allowIfAsked(p, 3000);
  await p.getByRole("heading", { name: "Group Expenses", level: 1 }).waitFor();
};
const joinBySettings = async (p: Page, link: string) => {
  await p.goto(`${url}/settings/storage`, { waitUntil: "networkidle" });
  await p.getByText("All your devices", { exact: true }).click();
  await p.getByLabel("More", { exact: true }).click();
  await p.getByLabel("Shared app link").fill(link);
  await p.getByRole("button", { name: "Join", exact: true }).click();
  await p.waitForFunction((id) => !!document.body.innerText && true, APP);
};
/** The row of a device asking to join (or a member), then its button. */
const rowButton = (p: Page, title: string, button: string) => p.getByText(title).first().locator(`xpath=ancestor::*[.//*[@role="button" and normalize-space()="${button}"]][1]`).getByRole("button", { name: button, exact: true });
const allKeys = (p: Page) => p.evaluate(() => { const o: Record<string, string> = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; o[k] = localStorage.getItem(k)!; } return o; });
/** Every other app's saved data, less its computed cache and screen state (view, ui, draft, stats) and empty lists, which change whenever a screen is looked at. */
const otherApps = async (p: Page) => Object.fromEntries(Object.entries(await allKeys(p)).filter(([k]) => k.startsWith("utopia:data:") && k !== `utopia:data:${APP}`).map(([k, v]) => [k, JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(v)).filter(([x, y]) => !["view", "ui", "draft", "stats"].includes(x) && !(Array.isArray(y) && !y.length))))]));

async function suite(browser: Browser, t: T) {
  const o = await person(browser, t, { label: "owner" }), B = await person(browser, t, { label: "B" }), C = await person(browser, t, { label: "C" }), D = await person(browser, t, { label: "D" });
  const [po, pb, pc, pd] = [o.page, B.page, C.page, D.page];

  // B has its own apps and data before anything is shared: it must come out of the share exactly as it went in.
  await pb.goto(`${url}/app/habits`, { waitUntil: "networkidle" });
  await allowIfAsked(pb);
  await pb.getByRole("button", { name: "New habit" }).click();
  await pb.getByLabel("Habit", { exact: true }).fill("B private habit");
  await pb.getByRole("button", { name: "Add habit" }).click();
  await poll(async () => JSON.stringify(await otherApps(pb)).includes("B private habit"), 8000);
  const bBefore = await otherApps(pb);
  // the owner has data in another app that must never reach the others
  await po.goto(`${url}/app/habits`, { waitUntil: "networkidle" });
  await allowIfAsked(po);
  await po.getByRole("button", { name: "New habit" }).click();
  await po.getByLabel("Habit", { exact: true }).fill("OWNER-ONLY-HABIT");
  await po.getByRole("button", { name: "Add habit" }).click();
  await poll(async () => JSON.stringify(await otherApps(po)).includes("OWNER-ONLY-HABIT"), 8000);

  // 1. the owner starts sharing on the local relay
  await po.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" });
  await allowIfAsked(po);
  await openShare(po);
  await po.getByLabel("Relay URL").fill(relay);
  await po.getByRole("button", { name: "Start sharing" }).click();
  await po.getByRole("button", { name: "Copy link" }).click();
  const link = await po.evaluate(() => (window as unknown as { __clip: string }).__clip);
  t.check("the owner starts sharing: a utopia-share: link with the relay", typeof link === "string" && link.startsWith("utopia-share:") && link.includes(relay.replace(/\/$/, "")), JSON.stringify(link)?.slice(0, 200));
  await po.screenshot({ path: `review/share/${t.browser}-1-owner.png` });
  await closeShare(po);
  const code1 = JSON.parse(link.slice(13)).code as string;

  // 2. B and C paste the link into the one box; D uses Settings → Storage → All your devices → More
  await t.step("B joins from the one box", () => joinByBox(pb, link));
  await t.step("C joins from the one box", () => joinByBox(pc, link));
  await t.step("D joins from Settings → Storage → More", async () => { await joinBySettings(pd, link); await pd.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" }); await allowIfAsked(pd); await pd.getByRole("heading", { name: "Group Expenses", level: 1 }).waitFor(); });
  const codes = { B: await codeOf(pb), C: await codeOf(pc), D: await codeOf(pd) };
  t.check("each joined device shows 'waiting for the owner' with a short code", Object.values(codes).every((c) => /^[0-9A-F]{4}·[0-9A-F]{4}$/.test(c)) && new Set(Object.values(codes)).size === 3, JSON.stringify(codes));
  await pb.screenshot({ path: `review/share/${t.browser}-2-b-waiting.png` });

  // 3. the owner sees all three asks with the same codes, and adds B and C as editors, D as a viewer
  await openShare(po);
  await po.getByRole("button", { name: "Sync now" }).click();
  const asked = await Promise.all(Object.values(codes).map((c) => po.getByText(`Device ${c} asks to join`).first().waitFor({ timeout: 15000 }).then(() => true, () => false)));
  t.check("the owner sees B, C and D asking, with matching codes", asked.every(Boolean), JSON.stringify(asked));
  await po.screenshot({ path: `review/share/${t.browser}-3-asks.png` });
  await rowButton(po, `Device ${codes.B} asks to join`, "Editor").click();
  await po.getByText(`Device ${codes.B} asks to join`).waitFor({ state: "hidden" });
  await rowButton(po, `Device ${codes.C} asks to join`, "Editor").click();
  await po.getByText(`Device ${codes.C} asks to join`).waitFor({ state: "hidden" });
  await rowButton(po, `Device ${codes.D} asks to join`, "Viewer").click();
  await po.getByText(`Device ${codes.D} asks to join`).waitFor({ state: "hidden" });
  await closeShare(po);
  for (const [who, p, role] of [["B", pb, "editor"], ["C", pc, "editor"], ["D", pd, "viewer"]] as const) {
    await syncNow(p);
    t.check(`${who} is now a${role === "editor" ? "n" : ""} ${role}`, await poll(async () => new RegExp(`Your role: ${role}`).test(await sheetText(p)), 15000));
  }

  // 4. each editor adds an expense: all four converge
  await addExpense(pb, "B dinner"); await addExpense(pc, "C taxi");
  await addExpense(po, "Owner coffee");
  const all = [po, pb, pc, pd], names = ["B dinner", "C taxi", "Owner coffee"];
  t.check("owner, B, C and D all have all three expenses", await converge(all, async () => (await Promise.all(all.map((p) => has(p, ...names)))).every(Boolean)), JSON.stringify(await Promise.all(all.map(expenses))));
  await pd.screenshot({ path: `review/share/${t.browser}-4-viewer.png` });

  // 5. the viewer's edit is refused
  await addExpense(pd, "Viewer sneaky").catch(() => undefined);
  await converge(all, async () => false, 3);
  t.check("the viewer's edit never reaches the others", !(await has(po, "Viewer sneaky")) && !(await has(pb, "Viewer sneaky")) && !(await has(pc, "Viewer sneaky")), JSON.stringify(await expenses(po)));

  // 6. the same field edited offline by two people: both versions are kept (ADR 0022)
  await po.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" }); await pb.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" });
  await o.ctx.setOffline(true); await B.ctx.setOffline(true);
  await rename(po, "Cabin by owner"); await rename(pb, "Cabin by B");
  await o.ctx.setOffline(false); await B.ctx.setOffline(false);
  await converge([po, pb], async () => (await has(po, "Cabin by owner")) === (await has(pb, "Cabin by owner")), 4);
  const winner = (await has(po, "Cabin by owner")) ? "Cabin by owner" : "Cabin by B", loser = winner === "Cabin by B" ? "Cabin by owner" : "Cabin by B";
  t.check("offline edits to one field converge on one version", (await has(pb, winner)) && !(await has(pb, loser)) && !(await has(po, loser)), `${winner} vs ${await expenses(po)}`);
  await po.goto(`${url}/conflicts`, { waitUntil: "networkidle" }); await pb.goto(`${url}/conflicts`, { waitUntil: "networkidle" });
  const card = (p: Page) => p.getByText("Group Expenses · expenses › x1 › what").first().locator('xpath=ancestor::*[.//*[@role="button" and contains(normalize-space(), "Compare and choose")]][1]').getByRole("button", { name: /Compare and choose/ });
  const shown = await Promise.all([po, pb].map((p) => card(p).waitFor({ timeout: 8000 }).then(() => true, () => false)));
  t.check("the clash on the edited field is listed as a conflict on the people who made the edits", shown.some(Boolean), (await body(po)).slice(0, 300));
  if (process.env.DEBUG_CONFLICTS) console.log([...(await body(po)).matchAll(/Group Expenses · ([^›]+› [^›]+)/g)].map((m) => m[1]).reduce((a: Record<string, number>, k) => ({ ...a, [k]: (a[k] ?? 0) + 1 }), {}));
  const who = shown[0] ? po : pb;
  if (shown.some(Boolean)) {
    await card(who).click();
    t.check("the conflict shows the overwritten version, so nothing is lost (ADR 0022)", await textHas(who, loser, 6000), (await body(who)).slice(0, 300));
  }
  await po.screenshot({ path: `review/share/${t.browser}-6-conflict.png` });
  await po.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" }); await pb.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" });

  // 7. the owner removes C: a new code; B and D keep working; C keeps its copy and stops receiving
  await openShare(po);
  await rowButton(po, `Device ${codes.C}`, "Remove").click();
  await textHas(po, "Removed", 8000);
  await po.getByRole("button", { name: "Copy link" }).click();
  const code2 = JSON.parse((await po.evaluate(() => (window as unknown as { __clip: string }).__clip)).slice(13)).code as string;
  t.check("removing C moves the share to a new code", !!code2 && code2 !== code1);
  await closeShare(po);
  await addExpense(pb, "After removal B");
  t.check("B and D keep working on the new code", await converge([po, pb, pd], async () => (await Promise.all([po, pd].map((p) => has(p, "After removal B")))).every(Boolean)));
  await addExpense(pc, "C after removed");
  await syncNow(pc).catch(() => undefined); await converge([po, pb, pd], async () => false, 2);
  t.check("C keeps its copy", await has(pc, "B dinner", "C taxi", "Owner coffee"));
  t.check("C stops receiving, and C's later edit reaches nobody", !(await has(pc, "After removal B")) && !(await has(po, "C after removed")) && !(await has(pb, "C after removed")));

  // 8. D leaves; the owner stops sharing; everyone keeps a copy
  await openShare(pd);
  await pd.getByRole("button", { name: "Leave", exact: true }).click();
  await textHas(pd, "isn't shared now", 8000);
  t.check("D leaves and keeps its copy", (await has(pd, "B dinner", "Owner coffee")) && /Share data live|Start sharing/.test(await body(pd)));
  await converge([po], async () => !/Device [0-9A-F]{4}·[0-9A-F]{4}\s*viewer/.test(await sheetText(po)), 2);
  await openShare(po);
  await po.getByRole("button", { name: "Stop sharing" }).click();
  await textHas(po, "isn't shared now", 8000);
  await closeShare(po).catch(() => undefined);
  await pb.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" });
  await syncNow(pb).catch((e) => console.log("   B sync after stop:", e.message.split("\n").slice(0, 8).join(" ")));
  t.check("the owner stops sharing: B is told and keeps a copy", (await has(pb, "B dinner", "Owner coffee")) && (await poll(() => body(pb).then((x) => !x.includes("Shared live")), 15000)), (await body(pb)).slice(0, 400));

  // 9. sharing one app exposes no other app's data
  const bAfter = await otherApps(pb), blob = JSON.stringify(await allKeys(pb)) + JSON.stringify(await allKeys(pc)) + JSON.stringify(await allKeys(pd));
  t.check("B's other apps are untouched", JSON.stringify(bAfter) === JSON.stringify(bBefore), Object.keys(bAfter).filter((k) => bAfter[k] !== bBefore[k]).map((k) => `${k}: ${bBefore[k]?.slice(0, 200)} -> ${bAfter[k]?.slice(0, 200)}`).join(" ; "));
  t.check("the owner's other app data reached nobody", !blob.includes("OWNER-ONLY-HABIT"));
  await pb.goto(`${url}/app/habits`, { waitUntil: "networkidle" });
  t.check("B's habits show only B's own", (await body(pb)).includes("B private habit") && !(await body(pb)).includes("OWNER-ONLY-HABIT"));
  const errs = t.errors.filter((e) => !/status of 409/.test(e)); // the relay answers 409 to a write that lost a race: the sync retries by design
  t.check("no page errors", !errs.length, errs.slice(0, 3).join(" | "));
  await Promise.all([o, B, C, D].map((x) => x.ctx.close()));
}

await eachBrowser(suite);
const code = summary("share-check");
console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`);
process.exit(code);
