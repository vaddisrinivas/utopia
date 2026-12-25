// Settings and Add journeys (docs/contributor/settings.md), at phone 390x844 and desktop 1440x900: the one box lands on a setting from a plain word,
// Add (find / paste a link / scan) is one place in the box, Home switches between workspaces, and every old Settings route still opens.
import type { Page } from "@playwright/test";
import { body, check, step, test, textHas, url } from "./fixtures";

const VIEWPORTS = [{ name: "phone 390", width: 390, height: 844 }, { name: "desktop 1440", width: 1440, height: 900 }];
const BOX = 'input[aria-label="Search your apps"]';
const typed = async (p: Page, q: string) => { await p.goto(`${url}/find`, { waitUntil: "networkidle" }); await p.locator(BOX).last().fill(q); };
const OLD = ["", "/g/you", "/g/look", "/g/access", "/g/privacy", "/g/sync", "/g/apps", "/g/assistant", "/g/about", "/g/workspaces", "/storage", "/you", "/workspaces", "/devices", "/sync", "/backup", "/connections", "/import", "/notion", "/ai", "/apps", "/sources", "/home", "/solo", "/modes", "/features", "/quick", "/accessibility", "/shortcuts", "/privacy", "/requests", "/lock", "/appearance", "/language", "/help", "/whatsnew", "/diagnostics"];

for (const vp of VIEWPORTS) test(`settings and add journeys at ${vp.name}`, async ({ person }) => {
  test.setTimeout(300_000);
  const { page: p } = await person({ viewport: vp, label: vp.name, console: true });
  for (const [word, label, to] of [["sharing", "Workspaces", "/settings/workspaces"], ["limits", "Storage", "/settings/storage"], ["language", "Language", "/settings/language"]] as const) // apps can match the word too, so the Settings row is clicked, not Enter
    await step(`typing "${word}" lands on ${to} (${vp.name})`, async () => { await typed(p, word); await p.getByText(label, { exact: true }).first().click(); await p.waitForURL(new RegExp(`${to}$`)); });
  await step(`Add: find, paste a link and scan sit together in the box (${vp.name})`, async () => {
    await typed(p, "add");
    for (const label of ["Find or get an app", "Paste or open a link", "Scan a QR code"]) check(label, await textHas(p, label));
  });
  await step(`Scan a QR code opens the scanner (${vp.name})`, async () => { await typed(p, "scan"); await p.getByText("Scan a QR code").first().click(); await p.waitForURL(/\/scan$/); });
  await step(`Home shows a workspace switcher only once there is a second workspace (${vp.name})`, async () => {
    const sw = (name: string) => p.getByRole("main").getByRole("button", { name, exact: true });
    await p.goto(url, { waitUntil: "networkidle" });
    await p.getByRole("main").getByRole("button").first().waitFor();
    check("one workspace: no switcher", (await sw("Personal").count()) === 0);
    await p.goto(`${url}/settings/workspaces`, { waitUntil: "networkidle" });
    await p.getByPlaceholder("New workspace").fill("Club");
    await p.getByPlaceholder("New workspace").press("Enter");
    await p.getByText("Club").first().waitFor();
    await p.goto(url, { waitUntil: "networkidle" });
    await sw("Club").waitFor();
    await sw("Personal").click();
    await sw("Personal").waitFor();
  });
  for (const r of OLD) await step(`/settings${r} still opens (${vp.name})`, async () => {
    await p.goto(`${url}/settings${r}`, { waitUntil: "networkidle" });
    check(`/settings${r} is not the no-match page`, !/No settings match/.test(await body(p)));
  });
});
