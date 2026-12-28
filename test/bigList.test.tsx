// @vitest-environment jsdom
// R3 (ADR 0070): a million rows scroll through a window of rows; only a bounded number are drawn or held.
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { arraySource, type RowSource } from "@utopia/capabilities/compute/rows";
import { BigList, useRowWindow } from "@utopia/core/bigList";
import { Text } from "react-native";
import "./stubs/layout";

const N = Number(process.env.NN ?? 1_000_000);
const counted = (): { src: RowSource; asked: number[] } => {
  const asked: number[] = [];
  const slice = async (from: number, to: number) => (asked.push(from), Array.from({ length: to - from }, (_, k) => ({ id: from + k, name: `row ${from + k}` })));
  return { src: { count: async () => N, slice }, asked };
};

describe("a million-row list", () => {
  it("draws a bounded number of rows and asks for a few pages, not a million rows", async () => {
    const { src, asked } = counted();
    await act(async () => { render(createElement(BigList, { source: src, render: (r) => createElement(Text, null, String(r.name)), label: "Rows" })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.getByRole("list").getAttribute("aria-rowcount")).toBe(String(N));
    expect(screen.queryAllByRole("listitem").length).toBeLessThan(200);
    expect(asked.length).toBeLessThan(10);
    expect(screen.queryByText("row 0")).not.toBeNull();
  });
  it("scrolling far shows rows from there, still a bounded number, and evicts what it left", async () => {
    const { src, asked } = counted();
    await act(async () => { render(createElement(BigList, { source: src, render: (r) => createElement(Text, null, String(r.name)) })); });
    const scroller = [...screen.getByRole("list").querySelectorAll("div")].find((d) => getComputedStyle(d).overflowY === "auto" || getComputedStyle(d).overflowY === "scroll")!;
    await act(async () => { scroller.scrollTop = 44 * 500_000; fireEvent.scroll(scroller); await new Promise((r) => setTimeout(r, 100)); });
    const far = () => screen.queryAllByText(/^row [1-9]\d{5}$/).length;
    for (let i = 0; i < 100 && !far(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 100)); }); // a CI runner under coverage draws the far page later than 100 ms
    expect(far()).toBeGreaterThan(0);
    expect(asked.some((f) => f >= 100_000)).toBe(true);
    expect(screen.queryAllByRole("listitem").length).toBeLessThan(200);
  });
  // Not read off the DOM: FlashList keeps a few recycled cells mounted with their old row, and which ones depends on how fast the machine draws.
  it("a page it left is evicted, and asked for again on the way back", async () => {
    const { src, asked } = counted();
    const { result } = renderHook(() => useRowWindow(src, 100, 2));
    const read = async (i: number) => { let r; await act(async () => { r = result.current.row(i); }); return r; };
    await read(0); await read(100_000); await read(200_000);
    expect(result.current.loaded()).toBe(2);
    expect(await read(0)).toBeUndefined();
    expect(asked.filter((f) => f === 0)).toHaveLength(2);
  });
  it("a page still on its way for the last source is never shown as this one's", async () => {
    let late = () => {};
    const of = (name: string, wait?: Promise<void>): RowSource => ({ count: async () => 5, slice: async () => { await wait; return Array.from({ length: 5 }, (_, i) => ({ id: `${name}${i}` })); } });
    const { result, rerender } = renderHook(({ src }) => useRowWindow(src).row(0), { initialProps: { src: of("old", new Promise((r) => (late = r))) } });
    await act(async () => {}); rerender({ src: of("new") }); await act(async () => {});
    await act(async () => late());
    expect(result.current).toEqual({ id: "new0" });
  });
  it("a page that could not be read is asked for again when its row is next drawn", async () => {
    let n = 0;
    const src: RowSource = { count: async () => 5, slice: async () => { if (!n++) throw new Error("busy"); return [{ id: "ok" }]; } };
    const { result, rerender } = renderHook(() => useRowWindow(src).row(0));
    await act(async () => {}); rerender(); await act(async () => {});
    expect(result.current).toEqual({ id: "ok" });
  });
  it("sources: an array source windows its rows", async () => {
    const s = arraySource([{ a: 1 }, { a: 2 }, { a: 3 }]);
    expect(await s.count()).toBe(3);
    expect(await s.slice(1, 3)).toEqual([{ a: 2 }, { a: 3 }]);
  });
});
