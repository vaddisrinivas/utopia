// @vitest-environment jsdom
// The frame itself (src/games/Frame.dom.tsx): the iframe's exact attributes, and that only its own frame is answered.
import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Frame from "../src/games/Frame.dom";

let show: (ui: unknown) => void; // what the host's bar shows
vi.mock("../src/games/liveHost", async (orig) => { const real = await orig<typeof import("../src/games/liveHost")>(); return { ...real, liveFor: (o: Parameters<typeof real.liveFor>[0]) => ((show = o.ui as never), real.liveFor(o)) }; });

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
  it("joining a friend's room or scores asks in the bar outside the frame, naming the relay: nothing goes out before Join", async () => {
    const { call, frame } = await open(), mine = frame.contentWindow!, post = vi.fn();
    Object.defineProperty(mine, "postMessage", { value: post });
    const { newShare, shareText } = await import("@utopia/runtime/session/shared");
    const join = (id: number, relay: string) => act(async () => void window.dispatchEvent(new MessageEvent("message", { source: mine, origin: "null", data: { utopia: 1, id, op: "join", kind: "room", invite: shareText(newShare(relay, "wg-x-room")) } })));
    await join(1, "nostr:wss://a.example/x,wss://b.example");
    expect(screen.getByText("Join a game through a.example, b.example?")).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "No" })));
    expect(call).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledWith({ utopia: 1, id: 1, error: "Not joined" }, "*");
    await join(2, "");
    expect(screen.getByText("Join a game through public relays?")).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Join" })));
    expect(call).toHaveBeenCalledWith(expect.objectContaining({ op: "join", kind: "room" }));
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
  });
  it("on the web is an empty page of this site that asks for the game and is handed it on every load (the site's own policy would block a blob)", async () => {
    const { frame } = await open(undefined, "", "/game-frame.html");
    expect(frame.getAttribute("src")).toBe("/game-frame.html");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    const post = vi.fn(), mine = frame.contentWindow!;
    Object.defineProperty(mine, "postMessage", { value: post });
    fireEvent.load(frame); // a load before the shell is listening must not use up the one delivery (this was the blank game)
    fireEvent.load(frame);
    expect(post).not.toHaveBeenCalled();
    const ask = (source: unknown, origin = "null") => act(async () => void window.dispatchEvent(new MessageEvent("message", { source: source as Window, origin, data: { utopiaShell: 1 } })));
    await ask(mine);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith({ utopiaDoc: "<p>hi</p>" }, "*");
    await ask(mine); // the frame reloaded: the empty shell asks again and gets the game again
    expect(post).toHaveBeenCalledTimes(2);
    await ask(window); // not our frame
    await ask({}, "null");
    await ask(mine, "https://evil.example");
    expect(post).toHaveBeenCalledTimes(2);
  });
  it("on a phone the page lets only a blob into its frame, so a game can't move itself to an outside page", async () => {
    document.head.innerHTML = "";
    await open();
    expect(document.head.querySelector<HTMLMetaElement>('meta[http-equiv="Content-Security-Policy"]')?.content).toBe("frame-src blob:");
  });
  it("the shell page keeps asking until the game arrives, then holds it, once, in a frame that can go nowhere, and passes messages on", () => {
    const html = readFileSync("public/game-frame.html", "utf8"), code = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="frame-src 'none'">`); // the policy a game's own moves are held to (test/e2e/engines.spec.ts tries them in a browser)
    vi.useFakeTimers();
    document.body.innerHTML = "";
    const up = vi.fn(), down = vi.fn(), listeners: ((e: unknown) => void)[] = [];
    const fake = { parent: { postMessage: up }, addEventListener: (_: string, f: (e: unknown) => void) => void listeners.push(f), setInterval, clearInterval, document };
    new Function(...Object.keys(fake), code)(...Object.values(fake));
    expect(up).toHaveBeenCalledWith({ utopiaShell: 1 }, "*");
    vi.advanceTimersByTime(1000);
    expect(up.mock.calls.length).toBeGreaterThan(3); // an early ask that nobody heard is repeated
    listeners[0]({ source: {}, data: { utopiaDoc: "bad" } }); // not from the parent
    expect(document.querySelector("iframe")).toBeNull();
    listeners[0]({ source: fake.parent, data: { utopiaDoc: "<p>game</p>" } });
    listeners[0]({ source: fake.parent, data: { utopiaDoc: "<p>again</p>" } });
    const [game, second] = document.querySelectorAll("iframe");
    expect(second).toBeUndefined();
    expect([game.getAttribute("srcdoc"), game.getAttribute("sandbox")]).toEqual(["<p>game</p>", "allow-scripts"]);
    const n = up.mock.calls.length;
    vi.advanceTimersByTime(1000);
    expect(up.mock.calls.length).toBe(n); // and stops asking
    Object.defineProperty(game.contentWindow!, "postMessage", { value: down });
    listeners[0]({ source: game.contentWindow, data: { utopia: 1, id: 1, op: "load" } });
    expect(up).toHaveBeenLastCalledWith({ utopia: 1, id: 1, op: "load" }, "*");
    listeners[0]({ source: fake.parent, data: { utopia: 1, id: 1, value: 7 } });
    listeners[0]({ source: {}, data: { utopia: 1, id: 1, value: 8 } }); // another window's word is not Utopia's
    expect(down.mock.calls).toEqual([[{ utopia: 1, id: 1, value: 7 }, "*"]]);
    vi.useRealTimers();
  });
});

it("Copy link says whether the link was copied", async () => {
  await open();
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  await act(async () => show({ code: "ABCD", link: "https://a.example/j", players: [], asks: [] }));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy link" })));
  expect(writeText).toHaveBeenCalledWith("https://a.example/j");
  writeText.mockRejectedValueOnce(new Error("no"));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copied" })));
  expect(screen.getByRole("button", { name: "Couldn't copy that" })).toBeTruthy();
});
