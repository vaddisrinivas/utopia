// @vitest-environment jsdom
// Back seat (ADR 0035), Live play on the TV (ADR 0032, 0034) and the game screens, as system apps: what each shows in each state, and where its buttons go.
import { afterEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false }));
const games = vi.hoisted(() => ({ list: [] as { id: string; entry: { name?: string } }[], create: vi.fn(async () => "https://example.test/play/ABCD") }));
const tv = vi.hoisted(() => ({ can: true, room: null as null | Record<string, unknown>, fail: "" }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: nav }));
vi.doMock("../src/games/store", async (orig) => ({ ...(await orig<object>()), installedGames: () => games.list, backendFor: () => ({ room: { create: games.create } }) }));
vi.doMock("../packages/device/tvRoom", () => ({
  canHost: () => tv.can, asKey: () => null,
  hostRoom: () => (tv.fail ? Promise.reject(new Error(tv.fail)) : Promise.resolve(tv.room)),
}));

const { SYSTEM } = await import("../src/shell/sys");
const { parsePackage } = await import("../packages/runtime/package");
const { AppRuntime } = await import("../packages/runtime/runtime");

/** A system app on the registry, run headless: its /$sys is read from its declared providers, its natives run through them. */
const open = (id: string) => {
  const sys = SYSTEM[id];
  const rt = new AppRuntime(parsePackage(sys.app, true), undefined, { sys: () => sys.mount!(), native: async (k, a) => { try { return await sys.run!(k.slice(4), (a ?? {}) as never); } finally { queueMicrotask(() => rt.relink()); } } });
  const data = () => rt.data as Record<string, any>;
  return { sys, rt, data, act: (name: string, context = {}) => rt.onAction({ action: { name, context } } as never) };
};
const mount = (id: string) => SYSTEM[id].mount!() as Record<string, any>;

afterEach(() => { nav.push.mockClear(); });

describe("back seat", () => {
  it("with no games, points to Discover", async () => {
    games.list = [];
    const s = open("backseat");
    expect(s.data().noGames).toHaveLength(1);
    await s.act("find");
    expect(nav.push).toHaveBeenCalledWith("/discover");
  });
  it("a game plays, or hosts a room whose link it shows", async () => {
    games.list = [{ id: "orb", entry: { name: "Orb Dash" } }];
    const s = open("backseat");
    expect(s.data().noGames).toHaveLength(0);
    expect(mount("backseat").games.mine).toEqual([{ id: "orb", name: "Orb Dash" }]);
    await s.act("play", { id: "orb" });
    expect(nav.push).toHaveBeenCalledWith({ pathname: "/game/[id]", params: { id: "orb" } });
    await s.act("host", { id: "orb", name: "Orb Dash" });
    expect(s.data().invite).toEqual([{ game: "Orb Dash", text: "https://example.test/play/ABCD" }]);
  });
  it("says why a room couldn't be made: the first line of the error", async () => {
    games.list = [{ id: "orb", entry: {} }];
    games.create.mockRejectedValueOnce(new Error("No relay\nmore"));
    await expect(SYSTEM.backseat.run!("games.host", { id: "orb", name: "orb" })).rejects.toThrow("No relay");
  });
});

describe("live play on the TV", () => {
  const live = () => mount("live")["live.room"];
  it("says so on a build that can't host", () => {
    tv.can = false;
    expect(live().off).toHaveLength(1);
    tv.can = true;
  });
  it("says why the room didn't start", async () => {
    tv.fail = "offline";
    SYSTEM.live.reset?.();
    await SYSTEM.live.warm?.();
    expect(live().fail).toEqual([{ text: "offline" }]);
    tv.fail = "";
  });
  it("shows the code and who joined, and closes the room on leaving", async () => {
    const close = vi.fn();
    tv.room = { code: "ABCDEFGH", link: "https://example.test/play/ABCDEFGH", players: () => [{ id: "p1", name: "Sam" }], on: () => () => {}, close };
    SYSTEM.live.reset?.();
    await SYSTEM.live.warm?.();
    expect(live().room).toMatchObject([{ code: "ABCD-EFGH", link: "https://example.test/play/ABCDEFGH", players: [{ name: "Sam" }] }]);
    SYSTEM.live.reset?.();
    expect(close).toHaveBeenCalled();
    expect(live().room).toEqual([]);
  });
});

describe("joining a live game", () => {
  it("says why a link can't be joined", () => {
    expect(mount("play")["live.join"].bad).toEqual([{ text: "That isn't a live game code" }]);
  });
});
