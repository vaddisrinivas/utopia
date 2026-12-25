// Home never draws two pieces of text on top of each other, and the Apps grid keeps its columns (a stacked Row's weighted columns must not shrink below their content).
import { check, test, url } from "./fixtures";

for (const [w, h] of [[360, 800], [390, 844], [1440, 900]]) {
  test(`home layout ${w}x${h}: no overlapping text, grid cells share column x`, async ({ person }) => {
    const { page } = await person();
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`${url}/`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Games", exact: true }).waitFor(); // where Home lists each app once, a wide window has no "Apps" heading
    const r = await page.evaluate(() => {
      const floats = (e: Element | null): boolean => { for (; e; e = e.parentElement) if (["fixed", "sticky"].includes(getComputedStyle(e).position)) return true; return false; }; // the header rides over the page on purpose
      const bar = [...document.querySelectorAll("[role=tablist]")].find((t) => t.querySelector('[aria-label="Discover"],[role=tab]') && /Discover/.test(t.textContent ?? "")); // so does the floating tab bar, over content that scrolls under it
      const read = () => [...document.querySelectorAll<HTMLElement>("body *")].filter((e) => e.childElementCount === 0 && /[\p{L}\p{N}]/u.test(e.textContent ?? "") && e.getClientRects().length && !floats(e)).map((e) => ({ t: e.textContent!.trim(), r: e.getBoundingClientRect(), bar: !!bar?.contains(e) })).filter((l) => l.r.width > 0 && l.r.height > 0);
      const leaves = read(), hits: string[] = [];
      for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
        const a = leaves[i].r, b = leaves[j].r, ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 2 && oy > 2 && leaves[i].bar === leaves[j].bar) hits.push(`${leaves[i].t} / ${leaves[j].t}`);
      }
      const boxes = [...document.querySelectorAll('[role=main] [role=button], main [role=button]')].map((e) => ({ t: (e as HTMLElement).innerText.trim(), r: e.getBoundingClientRect() }));
      const games = boxes.find((b) => /(^|\n)Games$/.test(b.t)), cards = boxes.filter((b) => b.r.width > 100 && b.r.height > 120); // first-action cards; an app with nothing to offer is a smaller tile, as Games is
      for (const e of document.querySelectorAll("*")) if (/(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight) e.scrollTop = e.scrollHeight;
      scrollTo(0, document.documentElement.scrollHeight);
      const limit = bar && bar.getBoundingClientRect().top > innerHeight / 2 ? bar.getBoundingClientRect().top : innerHeight;
      const under = read().filter((l) => !l.bar && l.r.bottom > limit + 2 && l.r.top < innerHeight).map((l) => l.t);
      return { hits, under, widths: [...new Set(cards.map((c) => Math.round(c.r.width)))], columns: [...new Set(cards.map((c) => Math.round(c.r.left)))], gamesX: games ? Math.round(games.r.left) : null };
    });
    check(`no overlapping text (${r.hits.join(", ")})`, r.hits.length === 0);
    check(`scrolled to the end, the last row is above the tab bar (${r.under.join(", ")})`, r.under.length === 0);
    check(`the cards are one width (${r.widths.join(", ")})`, r.widths.length === 1);
    check(`Games sits in a column of the cards (x ${r.gamesX} in ${r.columns})`, r.gamesX !== null && r.columns.includes(r.gamesX));
  });
}
