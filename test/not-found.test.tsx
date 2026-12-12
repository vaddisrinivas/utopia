// @vitest-environment jsdom
// A link that leads nowhere shows a plain page with a way home, not the router's developer sitemap.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
vi.doMock("expo-router", () => ({ router: { replace }, Stack: { Screen: () => null } }));
vi.doMock("expo-localization", () => ({ getLocales: () => [] }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });
const { default: NotFound } = await import("../src/app/+not-found");

afterEach(cleanup);

describe("not found", () => {
  it("says what happened, that nothing is lost, and goes Home on a tap", () => {
    render(<NotFound />);
    expect(screen.getByText("That page doesn't exist")).toBeTruthy();
    expect(screen.getByText(/Your apps and data are untouched/)).toBeTruthy();
    fireEvent.click(screen.getByText("Go to Home"));
    expect(replace).toHaveBeenCalledWith("/");
  });
});
