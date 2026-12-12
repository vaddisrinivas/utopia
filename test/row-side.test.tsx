// @vitest-environment jsdom
// A list row with a control beside it (Settings › Modes: Turn on) never nests a button in a button; the whole row still opens on a tap.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Btn, Row } from "../src/renderer/ui";

afterEach(cleanup);

describe("Row side", () => {
  it("puts the control beside the pressable part, so no button holds another", () => {
    const open = vi.fn(), turn = vi.fn();
    const { container } = render(<Row title="Work" sub="all apps" expanded={false} onPress={open} side={<Btn small label="Turn on" onPress={turn} />} />);
    expect(container.querySelectorAll("button button, [role=button] [role=button]")).toHaveLength(0);
    fireEvent.click(screen.getByText("Work"));
    expect(open).toHaveBeenCalledTimes(1);
    expect(turn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Turn on"));
    expect(turn).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
  });
  it("keeps the old shape without it: the right text is part of the tap", () => {
    const open = vi.fn();
    render(<Row title="Habits" right="Open" onPress={open} />);
    fireEvent.click(screen.getByText("Open"));
    expect(open).toHaveBeenCalledTimes(1);
  });
});
