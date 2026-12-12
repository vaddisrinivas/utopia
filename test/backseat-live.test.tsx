// @vitest-environment jsdom
// Back seat (ADR 0035) and Live play on the TV (ADR 0032, 0034): what each screen shows in each state, and where its buttons go.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
const games = vi.hoisted(() => ({ list: [] as { id: string; entry: { name?: string } }[], create: vi.fn(async () => "https://example.test/play/ABCD") }));
const tv = vi.hoisted(() => ({ can: true, room: null as null | Record<string, unknown>, fail: "" }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo-router", () => ({ router: nav, Stack: { Screen: () => null } }));
vi.doMock("../src/games/store", () => ({ installedGames: () => games.list, backendFor: () => ({ room: { create: games.create } }) }));
vi.doMock("../src/utopia/home", () => ({ installed: () => [] }));
vi.doMock("../src/utopia/tvRoom", () => ({
  canHost: () => tv.can, asKey: () => null,
  hostRoom: () => (tv.fail ? Promise.reject(new Error(tv.fail)) : Promise.resolve(tv.room)),
}));

const { default: BackSeat } = await import("../src/app/backseat");
const { default: Live } = await import("../src/app/live");

afterEach(() => { cleanup(); nav.push.mockClear(); });

describe("back seat", () => {
  it("with no games, points to Discover", () => {
    games.list = [];
    render(<BackSeat />);
    fireEvent.click(screen.getByLabelText("Find a game"));
    expect(nav.push).toHaveBeenCalledWith("/discover");
  });
  it("a game plays, or hosts a room whose link it shows", async () => {
    games.list = [{ id: "orb", entry: { name: "Orb Dash" } }];
    render(<BackSeat />);
    fireEvent.click(screen.getByLabelText("Orb Dash"));
    expect(nav.push).toHaveBeenCalledWith({ pathname: "/game/[id]", params: { id: "orb" } });
    await act(async () => { fireEvent.click(screen.getByLabelText("Host with friends")); });
    expect(screen.getByText("https://example.test/play/ABCD")).toBeTruthy();
  });
  it("says why a room couldn't be made", async () => {
    games.list = [{ id: "orb", entry: {} }];
    games.create.mockRejectedValueOnce(new Error("No relay\nmore"));
    render(<BackSeat />);
    await act(async () => { fireEvent.click(screen.getByLabelText("Host with friends")); });
    expect(screen.getByText("No relay")).toBeTruthy();
  });
});

describe("live play on the TV", () => {
  it("says so on a build that can't host", () => {
    tv.can = false;
    render(<Live />);
    expect(screen.getByText("Live play isn't on this build yet")).toBeTruthy();
    tv.can = true;
  });
  it("says why the room didn't start", async () => {
    tv.fail = "offline";
    await act(async () => { render(<Live />); });
    expect(screen.getByText("Couldn't start the room")).toBeTruthy();
    tv.fail = "";
  });
  it("shows the code and who joined, and closes the room on leaving", async () => {
    const close = vi.fn();
    tv.room = { code: "ABCDEFGH", link: "https://example.test/play/ABCDEFGH", players: () => [{ id: "p1", name: "Sam" }], on: () => () => {}, close };
    let view!: ReturnType<typeof render>;
    await act(async () => { view = render(<Live />); });
    expect(screen.getByText("ABCD-EFGH")).toBeTruthy();
    expect(screen.getByText("Sam")).toBeTruthy();
    view.unmount();
    expect(close).toHaveBeenCalled();
  });
});
