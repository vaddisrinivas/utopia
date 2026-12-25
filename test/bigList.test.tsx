// @vitest-environment jsdom
// R3 (ADR 0070): a million rows scroll through a window of rows; only a bounded number are drawn or held.
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { pool } from "@utopia/capabilities/compute/pool";
import { arraySource, poolSource, type RowSource } from "@utopia/capabilities/compute/rows";
import { BigList, useRowWindow } from "@utopia/core/bigList";
import { Text } from "react-native";
import "./stubs/layout";

const N = Number(process.env.NN ?? 1_000_000);
const counted = (): { src: RowSource; asked: number[] } => {
  const asked: number[] = [], p = pool({ rows: (i) => { const { count, from, to } = i as { count?: boolean; from: number; to: number }; if (count) return N; asked.push(from); return Array.from({ length: to - from }, (_, k) => ({ id: from + k, name: `row ${from + k}` })); } }, () => undefined);
  return { src: poolSource(p, "rows"), asked };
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
  it("sources: an array source windows its rows", async () => {
    const s = arraySource([{ a: 1 }, { a: 2 }, { a: 3 }]);
    expect(await s.count()).toBe(3);
    expect(await s.slice(1, 3)).toEqual([{ a: 2 }, { a: 3 }]);
  });
});
