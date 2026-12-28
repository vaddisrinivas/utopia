// @vitest-environment jsdom
// The phone controller (src/games/Controller.dom.tsx): after leaving, the strap is disconnected and no longer shown as connected.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Controller from "../src/games/Controller.dom";

const off = vi.fn();
let picked: Promise<void> | undefined;
let on: (e: Record<string, unknown>) => void;
vi.mock("@utopia/sync/live", () => ({ httpMail: () => ({}), join: async (o: { on: typeof on }) => ((on = o.on), { send: () => true, close() {} }) }));
vi.mock("../src/games/hr", () => ({ NO_STRAP: "no", strapSupported: () => true, connectStrap: async (f: (n: number) => void) => (await picked, f(72), off) }));

afterEach(() => { cleanup(); off.mockClear(); });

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
