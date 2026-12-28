// @vitest-environment jsdom
// Habits on a turned iPad: "Unit" beside "Daily goal" was 22 points wide and its label gone. Two fields that share a row by weight carried a widest width each, and the phone's layout then gives both their least.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("react-native", async (o) => ({ ...(await o<object>()), useWindowDimensions: () => ({ width: 1366, height: 1024, scale: 1, fontScale: 1 }) }));
import { AppView } from "@utopia/core/AppView";
import { AppRuntime } from "@utopia/runtime/runtime";
import { CATALOG_ID } from "@utopia/runtime/package";
import { parseV1 } from "./support/v1";
import "../src/shell/host";

const show = (components: object[], dataModel: object = {}) => render(<AppView runtime={new AppRuntime(parseV1({ name: "T", description: "t", utopia: { v: 1, id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel, components } }] }), undefined, { save: () => undefined, toast: () => undefined })} />);
afterEach(cleanup);
/** The width limits on the way from a field up to the page. */
const limits = (label: string) => { const out: string[] = []; for (let e: HTMLElement | null = screen.getByLabelText(label); e; e = e.parentElement) { const m = getComputedStyle(e).maxWidth; if (/^\d+px$/.test(m)) out.push(m); } return out; };

it("fields that share a row take their share, and one alone still stops at the theme's width", () => {
  show([
    { id: "root", component: "Column", children: ["name", "row"] },
    { id: "name", component: "TextField", label: "Habit", value: { "@path": "/a" } },
    { id: "row", component: "Row", children: ["goal", "unit"] },
    { id: "goal", component: "TextField", variant: "number", label: "Goal", value: { "@path": "/b" }, weight: 1 },
    { id: "unit", component: "TextField", label: "Unit", value: { "@path": "/c" }, weight: 1 },
  ], { a: "", b: 0, c: "" });
  const page = limits("Habit").length;
  expect(page).toBeGreaterThan(0);
  expect([limits("Goal").length, limits("Unit").length]).toEqual([page - 1, page - 1]);
});
