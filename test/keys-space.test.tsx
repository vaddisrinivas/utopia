// @vitest-environment jsdom
// Space on a tick box, a switch or a radio button works it, as on any page; the web's Pressable only answers Enter there, and the page scrolled instead.
import { cleanup, render, screen } from "@testing-library/react";
import { Pressable } from "react-native";
import { afterEach, expect, it, vi } from "vitest";

vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: () => false } }));
vi.doMock("../src/shell/Folders", () => ({ railIds: () => [] }));
const { installKeys } = await import("../src/shell/keys.web");
afterEach(cleanup);

const space = (el: HTMLElement, o = {}) => { const e = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true, ...o }); el.focus(); el.dispatchEvent(e); return e.defaultPrevented; };
it.each(["checkbox", "switch", "radio"] as const)("Space works a %s once, and the page stays where it is", (role) => {
  const off = installKeys(), hit = vi.fn();
  render(<Pressable role={role} aria-checked={false} aria-label="A line" onPress={hit} />);
  const el = screen.getByRole(role);
  expect(space(el)).toBe(true);
  expect(space(el, { repeat: true })).toBe(true); // held down: still one tap
  expect(hit).toHaveBeenCalledTimes(1);
  off();
});
it("a real tick box and a text field keep their own Space", () => {
  const off = installKeys(), hit = vi.fn();
  render(<><input type="checkbox" aria-label="own" onClick={hit} /><input aria-label="words" onClick={hit} /></>);
  expect([space(screen.getByLabelText("own")), space(screen.getByLabelText("words"))]).toEqual([false, false]);
  expect(hit).not.toHaveBeenCalled();
  off();
});
