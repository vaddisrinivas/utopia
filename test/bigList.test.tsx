// @vitest-environment jsdom
// R3 (ADR 0070): a million rows scroll through a window of rows; only a bounded number are drawn or held.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { pool } from "@utopia/capabilities/compute/pool";
import { arraySource, poolSource, type RowSource } from "@utopia/capabilities/compute/rows";
import { BigList } from "@utopia/core/bigList";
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
    for (let i = 0; i < 100 && screen.queryByText("row 0"); i++) await act(async () => { await new Promise((r) => setTimeout(r, 100)); }); // a CI runner under coverage draws the far page later than 100 ms
    expect(asked.some((f) => f >= 100_000)).toBe(true);
    expect(screen.queryAllByRole("listitem").length).toBeLessThan(200);
    expect(screen.queryByText("row 0")).toBeNull();
  });
  it("sources: an array source windows its rows", async () => {
    const s = arraySource([{ a: 1 }, { a: 2 }, { a: 3 }]);
    expect(await s.count()).toBe(3);
    expect(await s.slice(1, 3)).toEqual([{ a: 2 }, { a: 3 }]);
  });
});
