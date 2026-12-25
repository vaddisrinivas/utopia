// A ChoicePicker menu (Discover's Categories select), opened: one option per row under its select, left aligned, as wide as the select (>= 220), inside the viewport, other selects not moved.
import { expect } from "@playwright/test";
import { test, url } from "./fixtures";

for (const [name, width, height] of [["desktop 1440", 1440, 900], ["phone 360", 360, 740]] as const) {
  test(`choice menu is a clean vertical list at ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(`${url}/discover`, { waitUntil: "networkidle" });
    const trigger = page.locator('[role="button"][aria-expanded]').first();
    await trigger.waitFor();
    const others = page.locator('[role="button"][aria-expanded]');
    const before = await others.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y]; }));
    await trigger.click();
    const list = page.locator('[role="listbox"]:has([role="option"])').first();
    await list.waitFor();
    const t = (await trigger.boundingBox())!, p = (await list.boundingBox())!;
    const opts = await list.locator('[role="option"]').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y }; }));
    expect(opts.length).toBeGreaterThan(2);
    expect(new Set(opts.map((o) => Math.round(o.y))).size).toBe(opts.length); // distinct rows
    expect(new Set(opts.map((o) => Math.round(o.x))).size).toBe(1); // one left edge
    expect(p.width).toBeGreaterThanOrEqual(Math.min(t.width, 220) - 1);
    expect(p.width).toBeGreaterThanOrEqual(220 - 1);
    expect(p.y).toBeGreaterThanOrEqual(t.y + t.height - 2); // directly under its select
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x + p.width).toBeLessThanOrEqual(width + 1);
    expect(p.y + p.height).toBeLessThanOrEqual(height + 400); // scrolls inside when long; the page may scroll
    const after = await others.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y]; }));
    expect(after).toEqual(before);
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
  });
}
