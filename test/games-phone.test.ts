// @vitest-environment jsdom
// A phone has no site of its own, so "/catalog-games/…" is no address there: a game opens from the copy inside the app, or from the hosted site when the app carries none.
import { createHash } from "node:crypto";
import { Platform } from "react-native";
import { beforeEach, expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";
import { ENGINES } from "../games/catalog";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const push = vi.fn();
vi.doMock("expo-router", () => ({ router: { push, replace: vi.fn(), back: vi.fn(), setParams: vi.fn(), canDismiss: () => false } }));
vi.mock("@utopia/spec/sign", async (orig) => ({ ...(await orig<object>()), follows: () => true })); // the test's key stands for the publisher's
const bytes = (s: string) => new TextEncoder().encode(s);
/** What the app carries in www.bundle, and what a site serves; `asked` is every address the network was given. */
let app: Record<string, string> = {}, web: Record<string, string> = {}, asked: string[] = [];
vi.doMock("expo-file-system", () => ({ Paths: { bundle: { uri: "asset:///" } }, File: class {
  uri: string;
  constructor(...p: (string | { uri: string })[]) { this.uri = p.map((x) => (typeof x === "string" ? x : x.uri)).join("/").replace(/([^:/])\/+/g, "$1/").replace(/^asset:\/+/, "asset:///"); }
  get exists() { return this.uri in app; }
  async text() { if (!this.exists) throw new Error("no such file"); return app[this.uri]; }
  async bytes() { return bytes(await this.text()); }
} }));
vi.mock("@utopia/net/fetch", async (orig) => ({ ...(await orig<object>()), netFetch: () => async (u: string) => {
  asked.push(u);
  if (!/^https?:/.test(u)) throw new Error("fetch failed: Call to function 'NativeRequest.start' has been rejected."); // what a phone says to a path
  if (!Object.keys(web).length) throw new Error("offline");
  const b = web[u];
  return { ok: b !== undefined, status: b === undefined ? 404 : 200, json: async () => JSON.parse(b), arrayBuffer: async () => bytes(b).buffer };
} }));

const { SYSTEM } = await import("../src/shell/sys");
const { filesOf, installedGames, removeGame } = await import("../src/games/store");
const { parseEntry } = await import("@utopia/spec/gameEntry");
const { listed } = await import("../src/games/hub");
Platform.OS = "android"; // read when asked (packages/util/platform.ts), so the modules above load as they do in every test
const key = keygen().secret, board = ENGINES[0], sha = (s: string) => createHash("sha256").update(s).digest("hex");
/** One build of the Board engine as publishing lays it out under `base`: its page and a picture in a folder. */
const at = (base: string, page: string) => {
  const files = { "index.html": page, "art/a piece.svg": "<svg/>" };
  const entry = parseEntry({ ...board.entry, thumbnail: "art/a piece.svg", entry: "index.html", files: Object.entries(files).map(([path, s]) => ({ path, sha256: sha(s), bytes: s.length })) });
  const dir = `${base}/catalog-games/games/board`;
  return { [`${dir}/entry.json`]: JSON.stringify(sign(entry, key)), ...Object.fromEntries(Object.entries(files).map(([p, s]) => [`${dir}/files/${encodeURIComponent(p).replace("%2F", "/")}`, s])) };
};
const APP = "asset:///www.bundle", SITE = "https://apps.thetechcruise.com", MIRROR = "https://vaddisrinivas.github.io/utopia";
/** Home > Games > the game > Play, and the page that would then run. */
const open = async () => {
  await SYSTEM.games!.ops!.open!({ key: listed().find((g) => g.engine === board)!.key }, {});
  const p = push.mock.lastCall![0].params as { id: string; url: string }, s = SYSTEM.game!;
  s.reset?.(p);
  await s.warm?.(p);
  const st = s.state!(p) as { bad: unknown[]; wait: { text: string }[] };
  await s.ops!.go!({}, p);
  if (!installedGames().length) throw new Error(st.wait[0]?.text ?? "not added");
  return new TextDecoder().decode(filesOf(p.id).files.get("index.html"));
};
beforeEach(() => { installedGames().forEach((g) => removeGame(g.id)); app = {}; web = {}; asked = []; });

it("opens from the files inside the app, with no network", async () => {
  app = at(APP, "in the app");
  expect(await open()).toBe("in the app");
  expect(asked).toEqual([]);
});
it("opens from the hosted site when the app carries no games, and from the mirror when the site is down", async () => {
  web = at(SITE, "from the site");
  expect(await open()).toBe("from the site");
  installedGames().forEach((g) => removeGame(g.id));
  web = at(MIRROR, "from the mirror");
  expect(await open()).toBe("from the mirror");
});
it("an added game gets the site's newer files, and the app's older copy never replaces them", async () => {
  app = at(APP, "in the app");
  await open();
  web = at(SITE, "newer");
  expect(await open()).toBe("newer");
  web = {};
  expect(await open()).toBe("newer");
});
it("a file of the app that was changed is refused", async () => {
  app = { ...at(APP, "in the app"), [`${APP}/catalog-games/games/board/files/index.html`]: "xn the app" };
  await expect(open()).rejects.toThrow();
});
