// @vitest-environment jsdom
// app-hotkeys: `utopia.keys` names keys for an app's own actions. The pure parts (combinations, what the shell keeps, checking) and the live part (a key runs its action, a field keeps its letters, `?` lists them).
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { useChrome } from "@utopia/core/chrome";
import { bindings, canon, keysProblems, matches, parseCombo, show } from "@utopia/blocks/hotkeys";
import { CATALOG_ID } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";

const ev = (key: string, o: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...o });
const ACTIONS = { add: [], find_item: [], done: [] };

describe("combinations", () => {
  it("Option and a letter on a Mac: the key counts, not the symbol it types", () => {
    const alt = parseCombo("alt+n")!, dead = { ...ev("Dead", { altKey: true }), code: "KeyN" };
    expect([matches(dead, alt, true), matches({ ...ev("˜", { altKey: true }), code: "KeyM" }, alt, true), matches(ev("n", { altKey: true }), alt, false)]).toEqual([true, false, true]);
  });
  it("parses modifiers and keys into one spelling", () => {
    expect(canon(parseCombo("Mod+Shift+E")!)).toBe("mod+shift+e"); expect(canon(parseCombo("/")!)).toBe("/"); expect(canon(parseCombo("esc")!)).toBe("Escape"); expect(canon(parseCombo("mod++")!)).toBe("mod++"); expect(canon(parseCombo("shift+down")!)).toBe("shift+ArrowDown");
    expect(parseCombo("hyper+n")).toBeNull(); expect(parseCombo("mod+")).toBeNull(); expect(parseCombo("")).toBeNull(); expect(parseCombo("mod+nn")).toBeNull();
  });
  it("matches a keydown: mod is Command on a Mac and Control elsewhere; a letter's Shift counts, a symbol's does not", () => {
    const n = parseCombo("mod+e")!, q = parseCombo("?")!;
    expect(matches(ev("e", { metaKey: true }), n, true)).toBe(true); expect(matches(ev("e", { ctrlKey: true }), n, true)).toBe(false);
    expect(matches(ev("e", { ctrlKey: true }), n, false)).toBe(true); expect(matches(ev("e", { metaKey: true }), n, false)).toBe(false); expect(matches(ev("E", { ctrlKey: true, shiftKey: true }), n, false)).toBe(false);
    expect(matches(ev("?", { shiftKey: true }), q, false)).toBe(true); expect(matches(ev("?"), q, false)).toBe(true); expect(matches(ev("e", { altKey: true }), parseCombo("e")!, false)).toBe(false);
  });
  it("writes a combination for the keyboard in front of the person", () => {
    expect(show(parseCombo("mod+shift+e")!, true)).toBe("⇧⌘E"); expect(show(parseCombo("mod+shift+e")!, false)).toBe("Ctrl+Shift+E"); expect(show(parseCombo("alt+ArrowUp")!, false)).toBe("Alt+↑");
  });
});

describe("checking utopia.keys", () => {
  it("accepts good keys and says what is wrong with the rest", () => {
    expect(keysProblems({ "mod+e": "add", "/": { action: "find_item", label: "Find" }, j: "done" }, ACTIONS)).toEqual([]);
    expect(keysProblems({ "mod+k": "add" }, ACTIONS)[0]).toMatch(/shell or the browser/); expect(keysProblems({ "mod+n": "add", "ctrl+k": "add" }, ACTIONS)).toHaveLength(2);
    expect(keysProblems({ "mod+3": "add", Escape: "add", "?": "add", "mod+w": "add" }, ACTIONS)).toHaveLength(4);
    expect(keysProblems({ "mod+e": "nope" }, ACTIONS)[0]).toMatch(/does not have/);
    expect(keysProblems({ "mod+e": "add", "ctrl+mod+e": "done" }, ACTIONS)).toEqual([]); // different keys (mod+ctrl is its own)
    expect(keysProblems({ "mod+e": "add", "MOD+E": "done" }, ACTIONS)[0]).toMatch(/same key/);
    expect(keysProblems({ banana: "add" }, ACTIONS)[0]).toMatch(/not a key/);
    expect(keysProblems(["x"], ACTIONS)).toHaveLength(1);
    expect(keysProblems(undefined, ACTIONS)).toEqual([]);
  });
  it("lists the usable ones with a label (the app's, or its action's name)", () => {
    expect(bindings({ "mod+e": "add", "/": { action: "find_item", label: "Find" }, "mod+k": "add", x: "done" }, false).map((b) => [b.shown, b.label])).toEqual([["Ctrl+E", "Add"], ["/", "Find"], ["X", "Done"]]);
  });
});

const show2 = (keys: unknown) => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", keys, actions: { add: [{ set: "/ui/ran", to: "add" }], done: [{ set: "/ui/ran", to: "done" }], find_item: [{ set: "/ui/ran", to: "find" }] } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: { ran: "", q: "" } }, components: [
      { id: "root", component: "Column", children: ["f"] },
      { id: "f", component: "TextField", label: "Note", value: { "@path": "/ui/q" } },
    ] } }],
  });
  const rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined });
  render(<AppView runtime={rt} />);
  return { rt, errors: check(pkg) };
};
const ran = (rt: AppRuntime) => (rt.data as { ui: { ran: string } }).ui.ran;
const press = async (key: string, o: Record<string, unknown> = {}, on: Element | Window = window) => { await act(async () => fireEvent.keyDown(on, { key, ...o })); };

describe("an app's keys at work", () => {
  it("a key runs its action; an unbound key runs nothing", async () => {
    const { rt, errors } = show2({ "ctrl+e": "add", "/": { action: "find_item", label: "Find" } });
    expect(errors).toEqual([]);
    await press("x"); expect(ran(rt)).toBe("");
    await press("e", { ctrlKey: true }); expect(ran(rt)).toBe("add");
    await press("/"); expect(ran(rt)).toBe("find");
  });
  it("a plain key is left to a field being typed in; a Ctrl key still runs", async () => {
    const { rt } = show2({ j: "done", "ctrl+e": "add" });
    const field = screen.getByLabelText("Note");
    field.focus();
    await press("j", {}, field); expect(ran(rt)).toBe("");
    await press("e", { ctrlKey: true }, field); expect(ran(rt)).toBe("add");
  });
  it("`?` lists the keys in a sheet, and the menu gets a Keyboard shortcuts entry", async () => {
    const { rt } = show2({ "ctrl+e": { action: "add", label: "New note" }, j: "done" });
    let menu: string[] = [];
    function Probe() { menu = useChrome().extra.map((x) => x.label); return null; }
    render(<Probe />);
    expect(menu).toContain("Keyboard shortcuts");
    expect(screen.queryByText("New note")).toBeNull();
    await press("?", { shiftKey: true });
    expect(screen.getByText("New note")).toBeTruthy();
    expect(screen.getByText("Ctrl+E")).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();
    expect(ran(rt)).toBe("");
  });
  it("an app without keys has none of it", async () => {
    show2(undefined);
    let menu: string[] = ["x"];
    function Probe() { menu = useChrome().extra.map((x) => x.label); return null; }
    render(<Probe />);
    expect(menu).toEqual([]);
    await press("?", { shiftKey: true });
    expect(screen.queryByText("Keyboard shortcuts")).toBeNull();
  });
});
