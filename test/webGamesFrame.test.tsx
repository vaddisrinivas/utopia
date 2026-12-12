// @vitest-environment jsdom
// The frame itself (src/games/Frame.dom.tsx): the iframe's exact attributes, and that only its own frame is answered.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Frame from "../src/games/Frame.dom";

afterEach(cleanup);
const open = async (call = vi.fn(async () => ({ utopia: 1, id: 1, value: "ok" })), allow = "", shell?: string) => {
  URL.createObjectURL = vi.fn(() => "blob:null/frame");
  URL.revokeObjectURL = vi.fn();
  const view = render(<Frame doc="<p>hi</p>" allow={allow} shell={shell} call={call} />);
  await act(async () => undefined);
  return { call, frame: view.container.querySelector("iframe")! };
};

describe("the game's iframe", () => {
  it("is sandboxed with allow-scripts only, from a blob, and never allow-same-origin", async () => {
    const { frame } = await open(undefined, "gyroscope; accelerometer");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.getAttribute("sandbox")!.split(/\s+/)).not.toContain("allow-same-origin");
    expect(frame.getAttribute("src")).toMatch(/^blob:/);
    expect(frame.getAttribute("allow")).toBe("gyroscope; accelerometer");
  });
  it("answers its own frame and no one else", async () => {
    const { call, frame } = await open();
    const post = vi.fn(), from = (source: unknown, origin: string, data: unknown) => act(async () => void window.dispatchEvent(new MessageEvent("message", { source: source as Window, origin, data })));
    const mine = frame.contentWindow!;
    Object.defineProperty(mine, "postMessage", { value: post });
    await from(window, "null", { utopia: 1, id: 1, op: "load" }); // the page itself
    await from({}, "null", { utopia: 1, id: 1, op: "load" }); // another frame
    await from(mine, "https://evil.example", { utopia: 1, id: 1, op: "load" }); // wrong origin: a same-origin frame, not a sealed one
    expect(call).not.toHaveBeenCalled();
    await from(mine, "null", { utopia: 1, id: 2, op: "load" });
    expect(call).toHaveBeenCalledWith({ utopia: 1, id: 2, op: "load" });
    expect(post).toHaveBeenCalledWith({ utopia: 1, id: 1, value: "ok" }, "*");
  });
  it("on the web is an empty page of this site that is handed the game once (the site's own policy would block a blob)", async () => {
    const { frame } = await open(undefined, "", "/game-frame.html");
    expect(frame.getAttribute("src")).toBe("/game-frame.html");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    const post = vi.fn();
    Object.defineProperty(frame.contentWindow!, "postMessage", { value: post });
    fireEvent.load(frame);
    fireEvent.load(frame); // closing the shell's document fires load again
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith({ utopiaDoc: "<p>hi</p>" }, "*");
  });
});
