// Live app sharing among four people in real browsers (Chromium and WebKit; WebKit is not run on macOS: its Playwright build prompts for a keychain item, CI runs it on Linux).
// The owner shares Group Expenses on the local relay. B and C join by pasting the link into the one box, D through Settings → Storage → More.
// The owner approves B and C as editors and D as a viewer (the short codes must match), all four converge, the viewer is refused, two people edit one field offline (nothing is lost, ADR 0022),
// the owner removes C (new code; C keeps its copy and stops receiving), D leaves, the owner stops sharing, and sharing one app exposes no other app's data.
import type { Page } from "@playwright/test";
import { allowIfAsked, body, check, expect, poll, relay, sample, step, test, textHas, url } from "./fixtures";

test.use({ actionTimeout: 15_000 }); // a missing button fails in 15 s with its name, not at the end of the 10 minutes

const APP = "group-expenses";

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
  await p.getByRole("checkbox").first().click(); // who shared it: the form asks (the sample's members came with the share)
  await p.getByRole("button", { name: "Save", exact: true }).click();
  await poll(() => has(p, what), 8000);
};
const rename = async (p: Page, to: string) => {
  await p.getByText("Expenses", { exact: true }).first().click();
  await p.getByRole("button", { name: /^Edit\b/ }).last().click(); // the oldest expense, Cabin rental
  const f = p.getByLabel("What");
  await expect(f, "the form has loaded the record: typing earlier is overwritten by it").toHaveValue("Cabin rental");
  await f.fill(to);
  await expect(f, "the form holds what was typed").toHaveValue(to);
  await p.getByRole("button", { name: "Save", exact: true }).click();
  expect(await poll(() => has(p, to), 8000), `Save stored the typed name ${to}`).toBe(true);
};
/** What can't be undone asks first (60c652136): the question is up, then its yes. */
const yes = (p: Page, button: string) => p.getByRole("dialog").filter({ hasText: "This can't be undone here." }).getByRole("button", { name: button, exact: true }).click();
const sheetText = async (p: Page) => { await openShare(p); const x = await body(p); await closeShare(p); return x; };
const codeOf = async (p: Page) => (await sheetText(p)).match(/Waiting for the owner to add this device \(([^)]+)\)/)?.[1] ?? "";
/** The app is open: answer the consent screen if it comes. Its heading is no proof, the consent screen carries the same one. */
const opened = async (p: Page) => {
  const allow = p.getByRole("button", { name: "Allow & open" }), add = p.getByRole("button", { name: "+ Expense" });
  await allow.or(add).waitFor();
  if (await allow.isVisible()) await allow.click();
  await add.waitFor();
};
const joinByBox = async (p: Page, link: string) => {
  await p.goto(url, { waitUntil: "networkidle" });
  await p.getByRole("button", { name: /^(Search, ask or make|Search)$/ }).first().click();
  await p.getByLabel("Search your apps", { exact: true }).fill(link);
  await p.getByRole("button", { name: /^Join this shared app/ }).waitFor();
  await p.keyboard.press("Enter");
  await p.waitForURL(new RegExp(`/app/${APP}`));
  await opened(p);
};
const joinBySettings = async (p: Page, link: string) => {
  await p.goto(`${url}/settings/storage`, { waitUntil: "networkidle" });
  await p.getByText("All your devices", { exact: true }).click();
  await p.getByLabel("More", { exact: true }).click();
  await p.getByLabel("Shared app link").fill(link);
  await p.getByRole("button", { name: "Join", exact: true }).click();
  await p.waitForURL(new RegExp(`/app/${APP}`)); // joining ends by opening the app: a page load before that (the step's next line) cuts it off
};
/** The row of a device asking to join (or a member), then its button. */
const rowButton = (p: Page, title: string, button: string) => p.getByText(title).first().locator(`xpath=ancestor::*[.//*[@role="button" and normalize-space()="${button}"]][1]`).getByRole("button", { name: new RegExp(`^${button}(:|$)`) });
const allKeys = (p: Page) => p.evaluate(() => { const o: Record<string, string> = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; o[k] = localStorage.getItem(k)!; } return o; });
/** Every other app's saved data, less its computed cache and screen state (view, ui, draft, stats) and empty lists, which change whenever a screen is looked at. */
const otherApps = async (p: Page) => Object.fromEntries(Object.entries(await allKeys(p)).filter(([k]) => k.startsWith("utopia:data:") && k !== `utopia:data:${APP}`).map(([k, v]) => [k, JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(v)).filter(([x, y]) => !x.startsWith("$") /* ADR 0077 bookkeeping marker, set when an app opens */ && !["view", "ui", "draft", "stats"].includes(x) && !(Array.isArray(y) && !y.length))))]));

test("four people share one app", async ({ person }) => {
  test.setTimeout(600_000);
  const mk = (label: string) => person({ label, clip: true, console: true, viewport: { width: 1200, height: 900 } });
  const o = await mk("owner"), B = await mk("B"), C = await mk("C"), D = await mk("D");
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
  await sample(po); // a fresh app opens empty (ADR 0077): the owner loads the sample rows (members, Cabin rental) before sharing
  await openShare(po);
  const field = po.getByLabel("Relay URL");
  await expect(async () => { await field.fill(relay); await po.waitForTimeout(300); await expect(field).toHaveValue(relay, { timeout: 1 }); }, "the relay typed stays: WebKit on Linux wiped it while the page settled, and a blank one means the public relays").toPass({ timeout: 15_000 });
  const local = po.waitForRequest((r) => r.url().startsWith(relay));
  await po.getByRole("button", { name: "Start sharing" }).click();
  await local; // the share goes over the local relay, never the public ones
  await po.getByRole("button", { name: "Copy link" }).click();
  const link = await po.evaluate(() => (window as unknown as { __clip: string }).__clip);
  check("the owner starts sharing: one signed, sealed invite link (ADR 0044; the relay is inside the seal, not readable)", typeof link === "string" && /^(https:\/\/[^#]+\/open#)?utopia-invite:[0-9A-Za-z-]{12,14}~[0-9a-f]+$/.test(link), JSON.stringify(link)?.slice(0, 200));
  await closeShare(po);
  const code1 = link.slice(link.indexOf("utopia-invite:") + "utopia-invite:".length); // the whole sealed invite: a new key after a removal changes it

  // 2. B and C paste the link into the one box; D uses Settings → Storage → All your devices → More
  await step("B joins from the one box", () => joinByBox(pb, link));
  await step("C joins from the one box", () => joinByBox(pc, link));
  await step("D joins from Settings → Storage → More", async () => { await joinBySettings(pd, link); await opened(pd); await pd.waitForLoadState("networkidle"); await pd.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" }); await opened(pd); });
  const codes = { B: await codeOf(pb), C: await codeOf(pc), D: await codeOf(pd) };
  check("each joined device shows 'waiting for the owner' with a short code", Object.values(codes).every((c) => /^[0-9A-F]{4}·[0-9A-F]{4}$/.test(c)) && new Set(Object.values(codes)).size === 3, JSON.stringify(codes));

  // 3. the owner sees all three asks with the same codes, and adds B and C as editors, D as a viewer
  await openShare(po);
  await po.getByRole("button", { name: "Sync now" }).click();
  const asked = await Promise.all(Object.values(codes).map((c) => po.getByText(`Device ${c} asks to join`).first().waitFor({ timeout: 15000 }).then(() => true, () => false)));
  check("the owner sees B, C and D asking, with matching codes", asked.every(Boolean), JSON.stringify(asked));
  await rowButton(po, `Device ${codes.B} asks to join`, "Editor").click();
  await po.getByText(`Device ${codes.B} asks to join`).waitFor({ state: "hidden" });
  await rowButton(po, `Device ${codes.C} asks to join`, "Editor").click();
  await po.getByText(`Device ${codes.C} asks to join`).waitFor({ state: "hidden" });
  await rowButton(po, `Device ${codes.D} asks to join`, "Reader").click();
  await po.getByText(`Device ${codes.D} asks to join`).waitFor({ state: "hidden" });
  await closeShare(po);
  for (const [who, p, role] of [["B", pb, "editor"], ["C", pc, "editor"], ["D", pd, "reader"]] as const) {
    await syncNow(p);
    // a viewer is called a reader (b9a8156b0)
    check(`${who} is now a${role === "editor" ? "n" : ""} ${role}`, await poll(async () => new RegExp(`Your role: ${role}`).test(await sheetText(p)), 15000));
  }

  // 4. each editor adds an expense: all four converge
  await addExpense(pb, "B dinner"); await addExpense(pc, "C taxi");
  await addExpense(po, "Owner coffee");
  const all = [po, pb, pc, pd], names = ["B dinner", "C taxi", "Owner coffee"];
  check("owner, B, C and D all have all three expenses", await converge(all, async () => (await Promise.all(all.map((p) => has(p, ...names)))).every(Boolean)), JSON.stringify(await Promise.all(all.map(expenses))));

  // 5. the viewer's edit is refused
  await addExpense(pd, "Viewer sneaky").catch(() => undefined);
  await converge(all, async () => false, 3);
  check("the viewer's edit never reaches the others", !(await has(po, "Viewer sneaky")) && !(await has(pb, "Viewer sneaky")) && !(await has(pc, "Viewer sneaky")), JSON.stringify(await expenses(po)));

  // 6. the same field edited offline by two people: both versions are kept (ADR 0022)
  await po.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" }); await pb.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" });
  await o.ctx.setOffline(true); await B.ctx.setOffline(true);
  await rename(po, "Cabin by owner"); await rename(pb, "Cabin by B");
  await o.ctx.setOffline(false); await B.ctx.setOffline(false);
  await converge([po, pb], async () => (await has(po, "Cabin by owner")) === (await has(pb, "Cabin by owner")), 4);
  const winner = (await has(po, "Cabin by owner")) ? "Cabin by owner" : "Cabin by B", loser = winner === "Cabin by B" ? "Cabin by owner" : "Cabin by B";
  check("offline edits to one field converge on one version", (await has(pb, winner)) && !(await has(pb, loser)) && !(await has(po, loser)), `${winner} vs ${await expenses(po)}`);
  await po.goto(`${url}/conflicts`, { waitUntil: "networkidle" }); await pb.goto(`${url}/conflicts`, { waitUntil: "networkidle" });
  const card = (p: Page) => p.getByText("Group Expenses · expenses › x1").first().locator('xpath=ancestor::*[.//*[@role="button" and starts-with(@aria-label, "Compare and choose")]][1]').getByRole("button", { name: /^Compare and choose/ }).first(); // the row's chevron (its label names the app and the record, one row per record: 086e9ac99)
  const shown = await Promise.all([po, pb].map((p) => card(p).waitFor({ timeout: 8000 }).then(() => true, () => false)));
  check("the clash on the edited field is listed as a conflict on the people who made the edits", shown.some(Boolean), (await body(po)).slice(0, 300));
  const who = shown[0] ? po : pb;
  if (shown.some(Boolean)) {
    await card(who).click();
    check("the conflict shows the overwritten version, so nothing is lost (ADR 0022)", await textHas(who, loser, 6000), (await body(who)).slice(0, 300));
  }
  await po.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" }); await pb.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" });

  // 7. the owner removes C: a new code; B and D keep working; C keeps its copy and stops receiving
  await openShare(po);
  await rowButton(po, `Device ${codes.C}`, "Remove").click();
  await yes(po, "Remove");
  await textHas(po, "Removed", 8000);
  // the new key is made after "Removed" shows: copy again until the link is the new one (a copy made mid-rekey copies nothing or the old link)
  const clipNow = () => po.evaluate(() => (window as unknown as { __clip?: string }).__clip);
  const rekeyed = await poll(async () => { await po.getByRole("button", { name: "Copy link" }).click(); const c = await clipNow(); return typeof c === "string" && c !== link; }, 15000);
  const code2 = ((await clipNow()) ?? "").replace(/^.*utopia-invite:/, "");
  check("removing C moves the share to a new code", rekeyed && !!code2 && code2 !== code1);
  await closeShare(po);
  await addExpense(pb, "After removal B");
  check("B and D keep working on the new code", await converge([po, pb, pd], async () => (await Promise.all([po, pd].map((p) => has(p, "After removal B")))).every(Boolean)));
  await addExpense(pc, "C after removed");
  await syncNow(pc).catch(() => undefined); await converge([po, pb, pd], async () => false, 2);
  check("C keeps its copy", await has(pc, "B dinner", "C taxi", "Owner coffee"));
  check("C stops receiving, and C's later edit reaches nobody", !(await has(pc, "After removal B")) && !(await has(po, "C after removed")) && !(await has(pb, "C after removed")));

  // 8. D leaves; the owner stops sharing; everyone keeps a copy
  await openShare(pd);
  await pd.getByRole("button", { name: "Leave", exact: true }).click();
  await yes(pd, "Leave");
  await textHas(pd, "isn't shared now", 8000);
  check("D leaves and keeps its copy", (await has(pd, "B dinner", "Owner coffee")) && /Share data live|Start sharing/.test(await body(pd)));
  await converge([po], async () => !/Device [0-9A-F]{4}·[0-9A-F]{4}\s*reader/.test(await sheetText(po)), 2);
  await openShare(po);
  await po.getByRole("button", { name: "Stop sharing" }).click();
  await yes(po, "Stop sharing");
  await textHas(po, "isn't shared now", 8000);
  await closeShare(po).catch(() => undefined);
  await pb.goto(`${url}/app/${APP}`, { waitUntil: "networkidle" });
  await syncNow(pb).catch((e) => console.log("   B sync after stop:", e.message.split("\n").slice(0, 8).join(" ")));
  check("the owner stops sharing: B is told and keeps a copy", (await has(pb, "B dinner", "Owner coffee")) && (await poll(() => body(pb).then((x) => !x.includes("Shared live")), 15000)), (await body(pb)).slice(0, 400));

  // 9. sharing one app exposes no other app's data
  const bAfter = await otherApps(pb), blob = JSON.stringify(await allKeys(pb)) + JSON.stringify(await allKeys(pc)) + JSON.stringify(await allKeys(pd));
  check("B's other apps are untouched", JSON.stringify(bAfter) === JSON.stringify(bBefore), Object.keys(bAfter).filter((k) => bAfter[k] !== bBefore[k]).map((k) => `${k}: ${bBefore[k]?.slice(0, 200)} -> ${bAfter[k]?.slice(0, 200)}`).join(" ; "));
  check("the owner's other app data reached nobody", !blob.includes("OWNER-ONLY-HABIT"));
  await pb.goto(`${url}/app/habits`, { waitUntil: "networkidle" });
  check("B's habits show only B's own", (await body(pb)).includes("B private habit") && !(await body(pb)).includes("OWNER-ONLY-HABIT"));
});
