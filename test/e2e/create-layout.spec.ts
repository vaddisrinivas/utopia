// /create: the template chips wrap inside the column, the column starts at the title's left edge, and the empty "Start blank" state shows a composer whose controls share one width.
import { check, test, url } from "./fixtures";

for (const [w, h] of [[1440, 900], [360, 800]]) {
  test(`create layout ${w}x${h}`, async ({ person }) => {
    const { page } = await person();
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`${url}/create`, { waitUntil: "networkidle" });
    const head = page.getByText("Start from a template", { exact: true });
    await head.waitFor();
    await page.getByText("Play, stories and quests", { exact: true }).waitFor(); // the families come after the heading
    const r = await page.evaluate(() => {
      const leaf = (t: string) => [...document.querySelectorAll<HTMLElement>("body *")].find((e) => e.childElementCount === 0 && e.textContent?.trim() === t && e.getClientRects().length);
      const title = [...document.querySelectorAll<HTMLElement>("body *")].find((e) => e.childElementCount === 0 && e.textContent?.trim() === "Create" && e.getBoundingClientRect().top < 80 && e.getClientRects().length);
      const chips = [...document.querySelectorAll<HTMLElement>("button,[role=button]")].filter((b) => /(Play|Tasks|Notes|Money|Health)/.test(b.textContent ?? "") && b.getBoundingClientRect().top > leaf("Start from a template")!.getBoundingClientRect().top);
      return { vw: document.documentElement.clientWidth, titleX: title?.getBoundingClientRect().left ?? -1, colX: leaf("Start from a template")!.getBoundingClientRect().left, chipRights: chips.map((b) => Math.round(b.getBoundingClientRect().right)), chipRows: new Set(chips.map((b) => Math.round(b.getBoundingClientRect().top))).size };
    });
    check(`chips stay inside the viewport (right edges ${r.chipRights} of ${r.vw})`, r.chipRights.length > 0 && r.chipRights.every((x) => x <= r.vw));
    if (w < 800) check(`chips wrap onto more than one row on a phone (${r.chipRows})`, r.chipRows > 1);
    if (w >= 800) check(`column left edge ${r.colX} == title left edge ${r.titleX}`, r.titleX >= 0 && Math.abs(r.colX - r.titleX) <= 2);

    const inset = await page.evaluate(() => { const x = (t: string) => [...document.querySelectorAll<HTMLElement>("body *")].find((e) => e.childElementCount === 0 && e.textContent?.trim() === t && e.getClientRects().length)!; let card = x("Play, stories and quests"); while (getComputedStyle(card).borderTopWidth === "0px") card = card.parentElement!; return card.getBoundingClientRect().left - x("Start from a template").getBoundingClientRect().left; });
    check(`template cards start where the text above them does (${Math.round(inset)}px in)`, Math.abs(inset) <= 2);

    const first = (await page.getByPlaceholder("Describe the app").boundingBox())!.width; // W0001-025: with no key the first screen leads with the box
    check(`the first screen's description box is a full line (${Math.round(first)})`, first >= Math.min(320, w - 40) && first <= 640);

    await page.getByText("Start blank", { exact: true }).click();
    const box = page.getByPlaceholder("Describe the app");
    await box.waitFor(); // the empty state shows the composer, not a blank page
    const widths = await page.evaluate(() => ["Describe the app", "Paste the chatbot's reply here"].map((p) => document.querySelector<HTMLElement>(`textarea[placeholder="${p}"]`)!.getBoundingClientRect().width).concat(["Copy prompt", "Check reply"].map((t) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === t)!.getBoundingClientRect().width)));
    check(`every control in the column is one width (${widths.map(Math.round)})`, widths.every((x) => Math.abs(x - widths[0]) <= 2) && widths[0] <= 640);
  });
}
