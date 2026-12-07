// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import habits from "../apps/habits.utopia.json";
import { AppView } from "../src/renderer/AppView";
import { check, parsePackage } from "../src/utopia/package";
import { AppRuntime } from "../src/utopia/runtime";

afterEach(cleanup);
const tick = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe("utopia package", () => {
  it("habits passes static checks", () => expect(check(habits)).toEqual([]));

  it("reports broken refs, events and ops", () => {
    const bad = structuredClone(habits) as any;
    bad.messages[0].createSurface.components[0].children.push("ghost");
    bad.utopia.actions.delete = [{ explode: "/x" }];
    bad.utopia.actions.share = [{ native: "share" }, { go: "nowhere" }];
    delete bad.utopia.permissions;
    const problems = check(bad).join("\n");
    expect(problems).toMatch(/missing component "ghost"/);
    expect(problems).toMatch(/unknown op/);
    expect(problems).toMatch(/needs permission "share"/);
    expect(problems).toMatch(/unknown surface nowhere/);
  });
});

describe("runtime + renderer", () => {
  it("runs habits end to end: computed, patch, navigate, add, remove, share", async () => {
    const shared: unknown[] = [];
    let saved: unknown;
    const rt = new AppRuntime(parsePackage(habits), undefined, { save: (d) => (saved = d), native: async (k, a) => void shared.push([k, a]) });
    render(<AppView runtime={rt} />);
    expect(screen.getAllByText("Drink water").length).toBe(2);
    expect(rt.data.stats).toEqual({ done: 1, total: 2 });

    fireEvent.click(screen.getByText("⬜️"));
    await tick();
    expect(rt.data.stats).toEqual({ done: 2, total: 2 });
    expect(screen.getByText("🔥 3")).toBeTruthy();

    fireEvent.click(screen.getByText("New habit"));
    await tick();
    fireEvent.click(screen.getByText("Add habit"));
    await tick();
    expect(rt.current).toBe("new"); // empty name → toast, stays
    fireEvent.change(screen.getByPlaceholderText("e.g. Walk 10 minutes"), { target: { value: "Stretch" } });
    fireEvent.click(screen.getByText("Add habit"));
    await tick();
    expect(rt.current).toBe("home");
    expect(screen.getAllByText("Stretch").length).toBe(2);
    expect(rt.data.draft).toEqual({ name: "" });
    expect((saved as any).habits).toHaveLength(3);

    fireEvent.click(screen.getAllByLabelText("delete")[0]);
    await tick();
    expect(rt.data.stats).toEqual({ done: 1, total: 2 });

    fireEvent.click(screen.getByText("Share"));
    await tick();
    expect(shared).toEqual([["haptic", undefined], ["share", "I've done 1 of 2 habits today 🔥"]]);
  });

  it("restores saved data over the package defaults", () => {
    const rt = new AppRuntime(parsePackage(habits), { habits: [] });
    expect(rt.data.stats).toEqual({ done: 0, total: 0 });
  });
});
