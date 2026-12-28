// @vitest-environment jsdom
// Remove, Reset data and Clear data ask first, then offer Undo for 8 seconds, which puts back everything they took.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { keygen, sign } from "@utopia/spec/sign";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const { library } = await import("@utopia/device/device");
const { startFlows } = await import("@utopia/runner/flows");
const { checkNative, perms } = await import("@utopia/runtime/perms");
const { removeApp, resetData } = await import("@utopia/device/undo");
const { Menu, Toasts, toast, UNDO_MS } = await import("@utopia/core/ui");

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const state = (id: string) => ({ ids: library.ids(), pkg: library.get(id), data: library.data(id), granted: library.granted(id), signer: library.signer(id), history: library.history(id), denied: perms.denied(id), used: perms.week(id) });

beforeEach(() => localStorage.clear());
afterEach(() => (cleanup(), vi.useRealTimers()));

describe("Undo puts back what was taken", () => {
  it("Remove: the app, its data, consent, publisher pin, permission switches, use log, History and place", () => {
    const { secret } = keygen(), habits = sign(load("habits"), secret) as UtopiaPackage;
    library.install(load("notes"));
    library.install(habits);
    library.install(load("money"));
    library.save("habits", { habits: [{ id: "a", name: "Run" }] });
    library.grant("habits");
    library.install(sign({ ...habits, description: "v2" }, secret) as UtopiaPackage); // keeps v1 in History
    perms.allow("habits", "camera", false);
    checkNative("habits", "notify");
    checkNative("notes", "notify");
    const before = state("habits");
    expect(before).toMatchObject({ ids: ["money", "habits", "notes"], granted: true, denied: ["camera"], used: { notify: 1 } });
    expect(before.signer).not.toBe("");
    expect(before.history).toHaveLength(1);

    const undo = removeApp("habits");
    expect(state("habits")).toMatchObject({ ids: ["money", "notes"], pkg: null, data: undefined, granted: false, signer: "", history: [], denied: [], used: {} });
    undo();
    expect(state("habits")).toEqual(before);
    expect(perms.week("notes")).toEqual({ notify: 1 }); // other apps' uses untouched
    expect(library.inbox()).toEqual([]); // nothing was "skipped" on the way back
    library.save("habits", { habits: [] });
    undo(); // a second press does nothing
    expect(library.data("habits")).toEqual({ habits: [] });
  });

  it("Remove: an app you got again meanwhile stays as it is", () => {
    library.install(load("notes"));
    library.save("notes", { pages: [{ id: "1", title: "Old" }] });
    const undo = removeApp("notes");
    library.install(load("notes"));
    undo();
    expect(library.data("notes")).toBeUndefined();
  });

  it("Reset data: the data comes back, and workflows don't take its items for new ones", () => {
    [load("notes"), load("money")].forEach((p) => library.install(p));
    const expenses = [{ id: "x1", amount: 12, note: "lunch" }, { id: "x2", amount: 3, note: "tea" }]; // not among its starting items
    library.save("money", { expenses });
    library.save("workflows", { flows: [{ id: "f1", name: "Spend → note", on: "money/expenses", then: "notes/pages", item: { title: "Spent {amount}" } }] });
    library.setFlows("money", true);
    library.setFlows("notes", true);
    const stop = startFlows();
    const undo = resetData("money");
    expect(library.data("money")).toBeUndefined();
    expect(library.history("money")[0]).toMatchObject({ why: "Before Reset data", data: { expenses } });
    undo();
    stop();
    expect(library.data("money")).toEqual({ expenses });
    expect(library.data("notes")).toBeUndefined(); // no workflow ran
  });

  it("Reset data: what you add before pressing Undo is kept in History", () => {
    library.install(load("habits"));
    library.save("habits", { habits: [{ id: "a", name: "Run" }] });
    const undo = resetData("habits");
    library.save("habits", { habits: [{ id: "b", name: "Swim" }] });
    undo();
    expect(library.data("habits")).toEqual({ habits: [{ id: "a", name: "Run" }] });
    expect(JSON.stringify(library.history("habits"))).toContain("Swim");
  });
});

describe("the kit", () => {
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("a menu puts destructive rows last, and one that asks runs only after you confirm", () => {
    const gone = vi.fn(), close = vi.fn();
    render(<Menu open onClose={close} items={[
      { label: "Remove", icon: "delete-outline", danger: true, ask: { title: "Remove Habits?", note: "The app and its data leave this device.", yes: "Remove" }, onPress: gone },
      { label: "History", icon: "history", onPress: () => undefined },
    ]} />);
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")).filter((l) => l !== "Close")).toEqual(["History", "Remove"]);
    press("Remove");
    expect(gone).not.toHaveBeenCalled();
    expect(screen.getByText("Remove Habits?")).toBeTruthy();
    press("Cancel");
    expect(gone).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it("a toast with Undo stays up 8 seconds and runs it once; a plain one goes sooner", () => {
    vi.useFakeTimers();
    const back = vi.fn();
    render(<Toasts />);
    act(() => toast("Removed Habits", back));
    act(() => void vi.advanceTimersByTime(UNDO_MS - 500));
    press("Undo");
    expect(back).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Removed Habits")).toBeNull();
    act(() => toast("Removed Notes", back));
    act(() => void vi.advanceTimersByTime(UNDO_MS + 1));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    act(() => toast("Pinned Habits"));
    expect(screen.getByText("Pinned Habits")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(3000));
    expect(screen.queryByText("Pinned Habits")).toBeNull();
  });
});
