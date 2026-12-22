// @vitest-environment jsdom
// Tab strip at phone width (390): every label is in a wrapping row, never a clipping horizontal scroller.
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import { AppView } from "@utopia/core/AppView";
import { parseV1 } from "./support/v1";

afterEach(cleanup);
it("five tabs at 390px wrap in one tablist and all labels render", () => {
  vi.stubGlobal("innerWidth", 390);
  const titles = ["Hoop", "Putt", "Match", "Leaderboard", "Settings"];
  const components = [{ id: "root", component: "Tabs", tabs: titles.map((title, i) => ({ title, child: `c${i}` })) }, ...titles.map((t, i) => ({ id: `c${i}`, component: "Text", text: t + " body" }))];
  const pkg = { name: "T", description: "", utopia: { v: 1, id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components } }] };
  const { container } = render(<AppView runtime={new AppRuntime(parseV1(pkg, true), undefined, { toast: () => undefined })} />);
  const list = container.querySelector('[role="tablist"]') as HTMLElement;
  expect(list.querySelectorAll('[role="tab"]').length).toBe(5);
  expect(getComputedStyle(list).flexWrap).toBe("wrap");
  expect(list.querySelector("[style*=overflow]")).toBeNull();
});
