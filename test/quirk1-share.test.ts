// QUIRK1: sharing an app. The link and the QR are one real https URL; a big app's QR is in test/leaving.test.ts;
// a short code (ABCDE-FGHJK) resolves through the relay to the same import path. Hermetic: a loopback relay, two devices, no public network.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { codeOf } from "@utopia/runtime/onebox";
import { MailError, type Letter, type Mail } from "@utopia/sync/live";
import { putShort, readShort, shortLink, shortMail, shortOf, takeShort } from "@utopia/sync/shortcode";
import { shareText } from "@utopia/runtime/session/shared";
import { BRAND } from "@utopia/util/brand";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

const devices = { a: new Map<string, string>(), b: new Map<string, string>() };
let store = devices.a;
const on = (d: keyof typeof devices) => (store = devices[d]);
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library, linkFor, fromLink } = await import("@utopia/device/device");
const { shareCode, joinCode } = await import("@utopia/device/shareScope");
const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));

/** A relay's /signal mailbox in memory: a room that isn't there is gone, a letter is forgotten once read. */
const rooms = new Map<string, Letter[]>();
const mailFor = (code: string): Mail => ({
  make: async () => void rooms.set(code, rooms.get(code) ?? []),
  post: async (_b, from, blob) => { const q = rooms.get(code); if (!q) throw new MailError("gone", true); q.push({ n: q.length + 1, from, blob }); },
  poll: async (_b, after) => { const q = rooms.get(code); if (!q) throw new MailError("gone", true); rooms.set(code, q.filter((l) => l.n > after)); return q.filter((l) => l.n > after); },
});

describe("the share link and the QR are one real https URL", () => {
  it("is https on the public web base, on web and on phones, and reads back", () => {
    const url = linkFor(app("habits"));
    expect(new URL(url).protocol).toBe("https:");
    expect(new URL(url).host).toBe(BRAND.domain);
    expect(new URL(url).pathname).toBe("/open");
    expect(fromLink(url).pkg.utopia.id).toBe("habits");
    expect(fromLink(url.replace(`https://${BRAND.domain}/open`, "utopia:/open")).pkg.utopia.id).toBe("habits"); // links made before still open
  });
});

describe("a short code", () => {
  it("is 10 symbols without 0, O, 1, I; any case, spaces and dashes read the same", () => {
    expect(readShort("abcde fghjk")).toBe("ABCDEFGHJK");
    expect(readShort(" ab-cd-ef-gh-jk ")).toBe("ABCDEFGHJK");
    expect(readShort("ABCDE-FGHJ0")).toBeNull();
    expect(readShort("ABCDE-FGHJI")).toBeNull();
    expect(shortOf(shortLink("d.test", "ABCDEFGHJK"))).toBe("ABCDEFGHJK");
    expect(shortLink("d.test", "ABCDEFGHJK")).toBe("https://d.test/open#ABCDE-FGHJK");
  });
  it("is told apart from search words and the other codes", () => {
    expect(codeOf("ABCDE-FGHJK")).toBe("code");
    expect(codeOf("https://d.test/open#abcde-fghjk")).toBe("code");
    expect(codeOf("calendar")).toBeNull();
    expect(codeOf("ABCD-EFGH-JKMN")).not.toBe("code"); // a live-play code
  });
  it("opens once, for the invites it was made for; the relay sees only sealed bytes; no log line holds it", async () => {
    const spies = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
    const code = await putShort(mailFor, ["utopia-invite:AAAA~00", "utopia-invite:BBBB~11"]);
    expect(JSON.stringify([...rooms.values()])).not.toContain("utopia-invite"); // sealed
    expect(await takeShort(mailFor, code.toLowerCase())).toEqual(["utopia-invite:AAAA~00", "utopia-invite:BBBB~11"]);
    await expect(takeShort(mailFor, code)).rejects.toThrow(/No share is waiting/); // used
    expect(JSON.stringify(spies.map((s) => s.mock.calls))).not.toContain(code);
    spies.forEach((s) => s.mockRestore());
  });
  it("fails in plain words: not a code, wrong code, expired", async () => {
    await expect(takeShort(mailFor, "hello")).rejects.toThrow(/isn't a share code/);
    await expect(takeShort(mailFor, "ZZZZZ-ZZZZZ")).rejects.toThrow(/Check it, or ask for a new one/);
    const code = await putShort(mailFor, ["x"], Date.now() - 3 * 3_600_000);
    await expect(takeShort(mailFor, code)).rejects.toThrow(/expired. Ask for a new one/);
  });
});

let relay = "";
let server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-q1-"));
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());

describe("a code for one app", () => {
  it("the other device joins with the code or its https link; one code may carry several apps, as older versions made it", async () => {
    on("a");
    library.install(app("habits")); library.install(app("notes")); library.install(app("trip-pot"));
    const one = await shareCode("habits", relay), two = await shareCode("notes", relay);
    expect(new URL(one.url).protocol).toBe("https:");
    const both = await putShort(shortMail(relay), [shareText(library.shareOf("habits")!), shareText(await library.share("trip-pot", relay, ""))]);
    on("b");
    expect(await joinCode(one.code.toLowerCase(), relay)).toEqual(["habits"]);
    expect(await joinCode(two.url, relay)).toEqual(["notes"]);
    expect(await joinCode(both, relay)).toEqual(["trip-pot"]); // habits came in above and stays as it is
    expect(library.ids().sort()).toEqual(["habits", "notes", "trip-pot"]);
  });
});
