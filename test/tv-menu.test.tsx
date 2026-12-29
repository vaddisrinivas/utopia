// @vitest-environment jsdom
// On a TV the row in focus is drawn a little larger (theme.focus.scale), and a menu's rows stand in a list that clips: the first row lost its left edge.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { theme } from "@utopia/theme/theme";

const tv = vi.hoisted(() => ({ on: true }));
vi.mock("@utopia/util/tv", () => ({ isTV: () => tv.on }));
const { Menu } = await import("@utopia/core/ui");
afterEach(cleanup);
/** The room beside a menu's rows, inside the list that clips them. */
const room = (on: boolean) => { tv.on = on; render(<Menu open onClose={() => undefined} items={[{ label: "Share link" }]} />); return parseFloat(getComputedStyle(screen.getByRole("button", { name: "Share link" }).parentElement!).paddingLeft) || 0; };

it("a menu's row in focus fits inside its list on a TV", () => {
  expect(room(true)).toBeGreaterThanOrEqual((420 * (theme.focus.scale - 1)) / 2); // a sheet is 420 wide at most
});
it("elsewhere its rows still line up with the title", () => expect(room(false)).toBe(0));
