// @vitest-environment jsdom
// A catalog game that was added is brought up to date when the catalog lists other files for it (src/shell/sys/play.ts).
import { createHash } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), setParams: vi.fn(), canDismiss: () => false } }));
vi.mock("@utopia/spec/sign", async (orig) => ({ ...(await orig<object>()), follows: () => true })); // the test's key stands for the publisher's
const { gameId, parseEntry } = await import("@utopia/spec/gameEntry");
const { SYSTEM } = await import("../src/shell/sys");
const { filesOf } = await import("../src/games/store");

const key = keygen().secret, sha = (s: string) => createHash("sha256").update(s).digest("hex");
const entry = (page: string) => sign(parseEntry({ name: "Maze", description: "d", repo: "https://github.com/a/maze", commit: "a".repeat(40), licence: "MIT", credit: "A", entry: "i.html", thumbnail: "i.html", category: "2D", files: [{ path: "i.html", sha256: sha(page), bytes: page.length }] }), key);
let page = "one", offline = false;
const url = "https://game.test/g/entry.json";
vi.mock("@utopia/net/fetch", async (orig) => ({ ...(await orig<object>()), netFetch: () => async (u: string) => {
  if (offline) throw new Error("offline");
  const b = new TextEncoder().encode(u === url ? JSON.stringify(entry(page)) : page);
  return { ok: true, status: 200, json: async () => JSON.parse(new TextDecoder().decode(b)), arrayBuffer: async () => b.buffer };
} }));

const id = gameId(parseEntry(entry("one")));
const visit = async () => { const s = SYSTEM.game!, p = { id, url }; await s.warm?.(p); s.state!(p); await s.ops!.go!({}, p); };
const played = () => new TextDecoder().decode(filesOf(id).files.get("i.html"));
beforeEach(() => void (offline = false));

it("a newer catalog build reaches a device that added the game, and offline the old one still plays", async () => {
  await visit();
  expect(played()).toBe("one");
  page = "two";
  await visit();
  expect(played()).toBe("two");
  offline = true;
  page = "three";
  await visit();
  expect(played()).toBe("two");
});
