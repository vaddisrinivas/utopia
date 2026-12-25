// @vitest-environment jsdom
// ADR 0139: a header or tab press runs the handler published last, also when the label did not change.
import { render, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { PublishHead, PublishTabs, runChrome, useChrome } = await import("@utopia/core/chrome");

describe("published header action", () => {
  it("runs the latest handler", () => {
    const a = vi.fn(), b = vi.fn(), head = (run: () => void) => <PublishHead primary={{ key: "p", label: "Add", run }} extra={[]} />;
    const view = render(head(a));
    const seen = renderHook(() => useChrome());
    view.rerender(head(b));
    seen.result.current.primary!.run();
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([0, 1]);
  });
  // A header with tabs beside it: each publishes for itself, and what the other one handed up stays what it was.
  it.each(["head first", "tabs first"])("a header button and a tab both run once beside each other: %s", (order) => {
    const add = vi.fn(), more = vi.fn(), tab = vi.fn(), tab2 = vi.fn();
    const screen = (on: string) => {
      const head = <PublishHead key="h" primary={{ key: "p", label: `Add ${on}`, run: add }} extra={[{ key: "x", label: "More", run: more }]} />;
      const tabs = <PublishTabs key="t" tabs={[{ key: "t1", label: "One", on: on === "t1", run: tab }, { key: "t2", label: "Two", on: on === "t2", run: tab2 }]} />;
      return <>{order === "head first" ? [head, tabs] : [tabs, head]}</>;
    };
    const view = render(screen("t1")), seen = renderHook(() => useChrome());
    for (const on of ["t2", "t1"]) {
      for (const f of [add, more, tab, tab2]) f.mockClear();
      view.rerender(screen(on));
      const c = seen.result.current;
      c.primary!.run(); c.extra[0]!.run(); c.tabs[0]!.run(); c.tabs[1]!.run(); runChrome("p");
      expect([add, more, tab, tab2].map((f) => f.mock.calls.length)).toEqual([2, 1, 1, 1]);
    }
  });
});
