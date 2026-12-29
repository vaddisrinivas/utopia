// @vitest-environment jsdom
// The phone controller (src/games/Controller.dom.tsx): after leaving, the strap is disconnected and no longer shown as connected.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import Controller from "../src/games/Controller.dom";

const off = vi.fn(), send = vi.fn(() => true), close = vi.fn();
let late: Promise<void> | undefined; // the host has not answered yet
let picked: Promise<void> | undefined;
let on: (e: Record<string, unknown>) => void;
vi.mock("@utopia/sync/live", () => ({ httpMail: () => ({}), join: async (o: { on: typeof on }) => ((on = o.on), await late, { send, close }) }));
vi.mock("../src/games/hr", () => ({ NO_STRAP: "no", strapSupported: () => true, connectStrap: async (f: (n: number) => void) => (await picked, f(72), off) }));

afterEach(() => { cleanup(); [off, send, close].forEach((f) => f.mockClear()); });

const enter = async () => {
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Join" })));
  await act(async () => (on({ e: "open" }), on({ e: "layout", layout: { hr: true } })));
};
const open = () => { (globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection = class {}; render(<Controller code="ABCDEFGH" relay="https://relay.test" />); };

it("forgets the beats with the strap when the player leaves", async () => {
  open();
  await enter();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Connect a heart-rate strap" })));
  expect(screen.getByRole("button", { name: "72 beats a minute" })).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Leave" })));
  await enter();
  expect(off).toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Connect a heart-rate strap" })).toBeTruthy();
});

it("disconnects a strap that connects after the player has left", async () => {
  let pick!: () => void;
  picked = new Promise((ok) => (pick = ok));
  open();
  await enter();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Connect a heart-rate strap" })));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Leave" })));
  await act(async () => pick());
  expect(off).toHaveBeenCalledTimes(1);
  await enter();
  expect(screen.getByRole("button", { name: "Connect a heart-rate strap" })).toBeTruthy();
});

it("every control works from a keyboard and a screen reader, which click without touching", async () => {
  open();
  await enter();
  await act(async () => on({ e: "layout", layout: { tap: true, dpad: true, buttons: [{ id: "a", label: "Jump" }], pick: [{ id: "red", label: "Red" }] } }));
  send.mockClear();
  const sent = () => send.mock.calls.map(([m]: unknown[]) => m);
  fireEvent.click(screen.getByRole("button", { name: "Red" }));
  fireEvent.keyDown(screen.getByRole("button", { name: "Tap zone" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: "Jump" }));
  await vi.waitFor(() => expect(sent()).toEqual([{ k: "pick", id: "red" }, { k: "tap", x: 0.5, y: 0.5 }, { k: "btn", id: "a", d: 1 }, { k: "btn", id: "a", d: 0 }]));
  send.mockClear();
  const jump = screen.getByRole("button", { name: "Jump" }); // a finger: its click comes after its own press and release
  fireEvent.pointerDown(jump); fireEvent.pointerUp(jump); fireEvent.click(jump, { detail: 1 });
  expect(sent()).toEqual([{ k: "btn", id: "a", d: 1 }, { k: "btn", id: "a", d: 0 }]);
});

it("closing the page while the host has not answered leaves the game", async () => {
  let answer!: () => void;
  late = new Promise((ok) => (answer = ok));
  open();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Join" })));
  cleanup();
  await act(async () => answer());
  late = undefined;
  expect(close).toHaveBeenCalledTimes(1);
});

it("keeps clear of the phone's camera and home line, and leaves the page's viewport as it was", () => {
  const meta = document.head.appendChild(Object.assign(document.createElement("meta"), { name: "viewport", content: "width=device-width" }));
  open();
  expect(meta.content).toBe("width=device-width,viewport-fit=cover"); // without it iOS says every inset is 0
  expect(renderToString(<Controller code="ABCDEFGH" relay="https://relay.test" />)).toMatch(/<main style="[^"]*padding:calc\(16px \+ env\(safe-area-inset-top\)\)/);
  cleanup();
  expect(meta.content).toBe("width=device-width");
  meta.remove();
});
