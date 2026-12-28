// @vitest-environment jsdom
// With the keyboard open the first tap in the sidebar only closed it: a list that scrolls takes that tap for itself unless it is told to hand it on, whatever the page round it says.
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const seen = vi.hoisted(() => [] as unknown[]);
vi.mock("react-native", async (o) => {
  const real = await o<typeof import("react-native")>(), { createElement } = await import("react");
  return { ...real, ScrollView: (p: { keyboardShouldPersistTaps?: unknown }) => { seen.push(p.keyboardShouldPersistTaps); return createElement(real.ScrollView, p as never); } };
});
import { AppView } from "@utopia/core/AppView";
import { AppRuntime } from "@utopia/runtime/runtime";
import { CATALOG_ID } from "@utopia/runtime/package";
import { parseV1 } from "./support/v1";
import "../src/shell/host";

const show = (components: object[], dataModel: object = {}) => render(<AppView runtime={new AppRuntime(parseV1({ name: "T", description: "t", utopia: { v: 1, id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel, components } }] }), undefined, { save: () => undefined, toast: () => undefined })} />);
afterEach(() => { cleanup(); seen.length = 0; });

it.each(["vertical", "horizontal"])("a %s list hands the first tap on to its row", (direction) => {
  show([{ id: "root", component: "List", direction, children: { componentId: "b", path: "/rows" } }, { id: "b", component: "TextField", label: "n", value: { "@path": "n" } }], { rows: [{ n: "One" }, { n: "Two" }] });
  expect(seen.length).toBeGreaterThan(0);
  expect(new Set(seen)).toEqual(new Set(["handled"]));
});
