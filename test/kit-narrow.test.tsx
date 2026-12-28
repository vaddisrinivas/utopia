// @vitest-environment jsdom
// What a kit part does where there is little room, or in a language that is not in Latin letters or reads from the right.
import { act } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setLang } from "../src/shell/strings";
import { w } from "../src/shell/strings/localize";
import { loadWords } from "../src/shell/strings/tables";
import { btn, mount, txt, type Part } from "./mountSurface";

/** Every box is as wide as the test says, so a part that measures itself has something to measure. */
let wide = 300;
class Sized { constructor(readonly tell: (e: { target: Element }[]) => void) {} observe(target: Element) { setTimeout(() => this.tell([{ target }])); } unobserve() {} disconnect() {} }
vi.stubGlobal("ResizeObserver", Sized);
Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => wide });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const leaf = (root: Element, text: string) => [...root.querySelectorAll<HTMLElement>("*")].find((x) => !x.childElementCount && x.textContent === text)!;
const css = (x: Element) => getComputedStyle(x) as unknown as Record<string, string>;
afterEach(() => { setLang("en"); document.documentElement.dir = "ltr"; });

it("a search box is drawn as one in a language that is not written in Latin letters too", async () => {
  const room = async (placeholder: string) => css((await mount([{ id: "root", component: "TextField", label: "", placeholder, value: { "@path": "/q" } }])).view.container.querySelector("input")!).paddingLeft; // the room its magnifier takes
  const search = await room("Search notes");
  expect(await room("Searching")).not.toBe(search);
  for (const [l, more] of [["ru", " заметок"], ["ar", " في الملاحظات"], ["zh", "笔记"], ["hi", " नोट्स"], ["fr", " une note"]] as const) {
    await loadWords(l); setLang(l);
    expect(await room(w("Search") + more), l).toBe(search);
  }
});

it("an empty list's message and the filters in force each have their own line, so neither is squeezed", async () => {
  const m = await mount([{ id: "root", component: "List", children: { componentId: "i", path: "/l" }, empty: "Nothing matches.", scope: "Search: meeting notes" }, txt("i", "x")], { l: [] });
  let el = leaf(m.view.container, "Nothing matches.");
  while (!el.contains(leaf(m.view.container, "Search: meeting notes"))) el = el.parentElement!;
  expect(css(el).flexDirection).toBe("column");
});

it("a strip of tabs leaves room for the fade at its end, on the side it goes on to", async () => {
  const ids = ["Today", "Upcoming", "Habits"], parts: Part[] = [{ id: "root", component: "List", direction: "horizontal", children: ids }, ...ids.flatMap((x) => btn(x, x, { variant: "borderless" }))];
  for (const [dir, end, pad] of [["ltr", "right", "paddingRight"], ["rtl", "left", "paddingLeft"]] as const) {
    document.documentElement.dir = dir;
    const m = await mount(parts, {}, { width: 390 }), fade = [...m.view.container.querySelectorAll<HTMLElement>("div")].find((x) => css(x).width === "28px")!;
    expect(css(fade)[end], dir).toBe("0px");
    expect(css(fade).backgroundImage, dir).toContain(`to ${end}`);
    expect(css(fade.previousElementSibling!.firstElementChild!)[pad], dir).toBe("28px");
  }
});

it("a tile's label gets smaller before its longest word breaks", async () => {
  const size = async (w: number) => { wide = w; const m = await mount([{ id: "root", component: "Stat", label: "Remaining", value: "$5" }]); await settle(); return parseFloat(css(leaf(m.view.container, "Remaining")).fontSize); };
  const full = await size(300), small = await size(92);
  expect(small).toBeLessThan(full);
  expect(small * 9 * 0.6).toBeLessThanOrEqual(92 - 32); // nine letters, inside the tile's padding
});
