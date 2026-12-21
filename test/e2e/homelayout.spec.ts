// Home never draws two pieces of text on top of each other, and the Apps grid keeps its columns (a stacked Row's weighted columns must not shrink below their content).
import { check, test, url } from "./fixtures";

for (const [w, h] of [[360, 800], [390, 844], [1440, 900]]) {
  test(`home layout ${w}x${h}: no overlapping text, grid cells share column x`, async ({ person }) => {
    const { page } = await person();
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`${url}/`, { waitUntil: "networkidle" });
    await page.getByText("Apps", { exact: true }).first().waitFor();
    const r = await page.evaluate(() => {
      const floats = (e: Element | null): boolean => { for (; e; e = e.parentElement) if (["fixed", "sticky"].includes(getComputedStyle(e).position)) return true; return false; }; // the tab bar and header ride over the page on purpose
      const leaves = [...document.querySelectorAll<HTMLElement>("body *")].filter((e) => e.childElementCount === 0 && /[\p{L}\p{N}]/u.test(e.textContent ?? "") && e.getClientRects().length && !floats(e)).map((e) => ({ t: e.textContent!.trim(), r: e.getBoundingClientRect() })).filter((l) => l.r.width > 0 && l.r.height > 0);
      const hits: string[] = [];
      for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
        const a = leaves[i].r, b = leaves[j].r, ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 2 && oy > 2) hits.push(`${leaves[i].t} / ${leaves[j].t}`);
      }
      const apps = leaves.find((l) => l.t === "Apps")!.r, games = leaves.find((l) => l.t === "Games" && l.r.top > apps.bottom);
      const below = leaves.filter((l) => l.r.top > apps.bottom && l.r.left >= apps.left - 1 && l.r.left < apps.right);
      const firstRow = below.filter((l) => l.r.top < below[0].r.top + 40).map((l) => Math.round(l.r.left));
      return { hits, gamesX: games ? Math.round(games.r.left) : null, firstRow };
    });
    check(`no overlapping text (${r.hits.join(", ")})`, r.hits.length === 0);
    check(`Games sits in a column of the Apps grid (x ${r.gamesX} in ${r.firstRow})`, r.gamesX !== null && r.firstRow.includes(r.gamesX));
  });
}
