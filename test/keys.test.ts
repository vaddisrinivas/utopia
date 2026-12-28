// @vitest-environment jsdom
// Desktop keyboard shortcuts: Cmd on a Mac and Ctrl elsewhere, never while typing (Escape and ⌘K aside), 1-9 in the sidebar's order, off in one-app mode.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

const go = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: vi.fn(() => true) }));
vi.doMock("expo-router", () => ({ router: go }));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const { library } = await import("@utopia/device/device");
const { installKeys, shortcuts } = await import("../src/shell/keys");
const { railIds } = await import("../src/shell/Folders");
const { newFolder, toggleOpen } = await import("@utopia/device/home");
const { lockTo, showAll } = await import("@utopia/device/lock");

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const platform = (p: string) => Object.defineProperty(navigator, "platform", { configurable: true, value: p });
const press = (key: string, init: KeyboardEventInit = {}, on: EventTarget = document.body) => on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
let stop = () => {};

beforeEach(() => {
  disk.clear();
  vi.clearAllMocks();
  ["notes", "habits", "money", "timer"].forEach((id) => { try { library.install(load(id)); } catch { /* not every app ships */ } });
  platform("MacIntel");
  stop = installKeys();
});
afterEach(() => (stop(), showAll(), document.body.innerHTML = ""));

describe("keyboard shortcuts", () => {
  it("Cmd+Z takes the Undo of the note on screen, but not from a field", async () => {
    const { toast, current } = await import("@utopia/util/toast");
    const undo = vi.fn(), field = document.body.appendChild(document.createElement("input"));
    toast("Deleted", undo);
    press("z", { metaKey: true }, field);
    expect(undo).not.toHaveBeenCalled();
    press("z", { metaKey: true });
    expect([undo.mock.calls.length, current()?.msg ?? ""]).toEqual([1, ""]);
  });
  it("Cmd on a Mac, Ctrl elsewhere", () => {
    press("k", { ctrlKey: true });
    expect(go.push).not.toHaveBeenCalled();
    press("k", { metaKey: true });
    expect(go.push).toHaveBeenCalledWith("/find");
    stop(); stop = () => {}; go.push.mockClear(); platform("Win32"); stop = installKeys();
    press("k", { metaKey: true });
    expect(go.push).not.toHaveBeenCalled();
    press(",", { ctrlKey: true });
    expect(go.push).toHaveBeenCalledWith("/settings");
  });

  it("claims only the listed keys", () => {
    expect(press("t", { metaKey: true })).toBe(true); // not ours: the browser keeps it
    expect(press("k", { metaKey: true })).toBe(false);
    expect(press("k", { metaKey: true, shiftKey: true })).toBe(true);
    expect(press("0", { metaKey: true })).toBe(true);
    expect(go.push).toHaveBeenCalledTimes(1);
  });

  it("1 to 9 open the sidebar's apps in its order, and swap from an app screen", () => {
    const ids = railIds();
    expect(ids.length).toBeGreaterThan(1);
    press("1", { metaKey: true });
    expect(go.push).toHaveBeenCalledWith(`/app/${ids[0]}`);
    press("2", { metaKey: true });
    expect(go.push).toHaveBeenLastCalledWith(`/app/${ids[1]}`);
    press("9", { metaKey: true });
    expect(go.push).toHaveBeenCalledTimes(2); // no ninth app
    history.pushState({}, "", `/app/${ids[0]}`);
    press("2", { metaKey: true });
    expect(go.replace).toHaveBeenCalledWith(`/app/${ids[1]}`);
    history.pushState({}, "", "/");
  });

  it("follows the sidebar: loose apps first, then open folders; closed folders' apps are skipped", () => {
    const all = railIds(), f = newFolder("Mine", all[0]);
    expect(railIds()).toEqual(all.slice(1)); // closed: its app isn't in the sidebar
    toggleOpen(f);
    expect(railIds()).toEqual([...all.slice(1), all[0]]); // open: after the loose ones
    press("1", { metaKey: true });
    expect(go.push).toHaveBeenCalledWith(`/app/${all[1]}`);
  });

  it("does nothing while typing, except Escape and ⌘K (the box is reachable from any field)", () => {
    for (const el of [document.createElement("input"), document.createElement("textarea"), Object.assign(document.createElement("div"), { contentEditable: "true" })]) {
      document.body.append(el);
      if (el.contentEditable === "true") Object.defineProperty(el, "isContentEditable", { value: true });
      press("1", { metaKey: true }, el);
      press(",", { metaKey: true }, el);
      expect(go.push).not.toHaveBeenCalled();
      press("k", { metaKey: true }, el);
      expect(go.push).toHaveBeenLastCalledWith("/find");
      go.push.mockClear();
      press("Escape", {}, el);
    }
    expect(go.back).toHaveBeenCalledTimes(3);
  });

  it("Escape goes back only when there is somewhere to go", () => {
    press("Escape");
    expect(go.back).toHaveBeenCalledTimes(1);
    go.canGoBack.mockReturnValueOnce(false);
    press("Escape");
    expect(go.back).toHaveBeenCalledTimes(1);
  });

  it("an Escape something already handled (a list clearing its selection) doesn't also go back", () => {
    const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    document.addEventListener("keydown", (k) => k.preventDefault(), { once: true });
    document.body.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(go.back).not.toHaveBeenCalled();
  });

  it("Escape leaves an open sheet or menu to close itself", () => {
    const sheet = Object.assign(document.createElement("div"), { role: "dialog" });
    sheet.setAttribute("aria-modal", "true");
    document.body.append(sheet);
    press("Escape");
    expect(go.back).not.toHaveBeenCalled();
    sheet.remove();
    press("Escape");
    expect(go.back).toHaveBeenCalledTimes(1);
  });

  it("is off in one-app mode", () => {
    lockTo("notes");
    press("k", { metaKey: true });
    press("Escape");
    expect(go.push).not.toHaveBeenCalled();
    expect(go.back).not.toHaveBeenCalled();
  });

  it("lists itself for Settings with the right modifier", () => {
    expect(shortcuts().map(([k]) => k)).toContain("⌘K");
    platform("Win32");
    expect(shortcuts().map(([k]) => k)).toContain("Ctrl+K");
  });
});

it("a desktop app's menu goes to a screen inside the page; in one-app mode it is told to do it itself", () => {
  const menu = () => dispatchEvent(new CustomEvent("utopia-go", { cancelable: true, detail: "/inbox" }));
  expect(menu()).toBe(false);
  expect(go.navigate).toHaveBeenCalledExactlyOnceWith("/inbox");
  lockTo("notes");
  expect(menu()).toBe(true);
  showAll();
  stop();
  expect(menu()).toBe(true);
  expect(go.navigate).toHaveBeenCalledTimes(1);
});
