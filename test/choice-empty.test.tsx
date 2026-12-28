// @vitest-environment jsdom
// A choice saved with nothing chosen ([null], as quick add leaves it) shows nothing chosen, not a chip that says "null".
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
vi.mock("expo", async () => ({ ...(await import("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false, requireNativeView: () => () => null }));
const { AppView } = await import("@utopia/core/AppView"), { AppRuntime } = await import("@utopia/runtime/runtime"), { CATALOG_ID } = await import("@utopia/runtime/package"), { parseV1 } = await import("./support/v1");

it("[null] is no choice", () => {
  let saved: Record<string, unknown> = {};
  const pkg = parseV1({ name: "t", description: "t", utopia: { v: 1, id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { p: [] }, components: [{ id: "root", component: "Column", children: ["c"] }, { id: "c", component: "ChoicePicker", label: "Priority", options: [{ label: "High", value: "high" }, { label: "Low", value: "low" }], value: { "@path": "/p" } }] } }] });
  render(<AppView runtime={new AppRuntime(pkg, { p: [null] } as never, { save: (d) => void (saved = d) })} />);
  expect(screen.getAllByRole("radio").map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([["High", "false"], ["Low", "false"]]);
  fireEvent.click(screen.getByRole("radio", { name: "Low" }));
  expect(saved.p).toEqual(["low"]);
});
