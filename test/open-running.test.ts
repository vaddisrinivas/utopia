// @vitest-environment jsdom
// A link tapped while Utopia is already running is the one that opens, not the link that launched it.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() } }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("@utopia/net/secrets", () => ({ secret: () => "", setSecret: () => undefined }));
vi.doMock("expo-notifications", () => ({ setNotificationHandler: () => undefined, addNotificationResponseReceivedListener: () => ({ remove: () => undefined }), setNotificationCategoryAsync: async () => undefined }));
const heard = vi.hoisted(() => ({ on: undefined as undefined | ((e: { url: string }) => void), first: "" as string | null, expo: null as string | null }));
vi.doMock("expo-linking", () => ({ getInitialURL: async () => heard.first, getLinkingURL: () => heard.expo, addEventListener: (_: string, f: (e: { url: string }) => void) => ((heard.on = f), { remove: () => undefined }) }));

const mail = vi.hoisted(() => ({ asked: 0, give: (_: string[]) => undefined as void, fail: (_: Error) => undefined as void }));
vi.doMock("@utopia/sync/shortcode", async (orig) => ({ ...(await orig<typeof import("@utopia/sync/shortcode")>()), shortMail: () => () => undefined, takeShort: () => new Promise<string[]>((give, fail) => Object.assign(mail, { give, fail, asked: mail.asked + 1 })) }));

vi.resetModules(); // the setup file may hold the real modules already
const { linkFor } = await import("@utopia/device/sharing");
await import("../src/shell/sys/nav");
(await import("react-native")).Platform.OS = "ios"; // only the screen itself runs as on a phone
const { open } = await import("../src/shell/sys/open");
const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));

const shown = async () => {
  await open.load?.();
  open.reset!({});
  await open.warm!({});
  const s = open.state!({}) as { head?: { name: string }[]; msg?: unknown }; return s.head?.[0]?.name ?? JSON.stringify(s).slice(0, 80) + JSON.stringify(s).slice(80);
};

describe("/open on a phone", () => {
  // modules/utopia-device/ios/Background.swift: React Native began without a view, so it knows no launch link; Expo keeps the one the scene came with
  it("shows the app of the link that opened an iPhone's Utopia already running in the background", async () => {
    Object.assign(heard, { first: null, expo: linkFor(app("todo-daily-focus")) });
    expect(await shown()).toBe(app("todo-daily-focus").name);
    heard.expo = null;
  });
  // first in the file: no link tapped yet, so the screen waits for the launch URL, as after a cold start
  it("installs nothing once the person has left while the link was still being read", async () => {
    const replace = vi.mocked((await import("expo-router")).router.replace);
    heard.first = linkFor(app("todo-daily-focus"));
    await open.load?.();
    for (const leave of [true, false]) {
      replace.mockClear();
      open.reset!({});
      const read = open.warm!({});
      if (leave) open.reset!(); // the screen's cleanup (shellui/sysHost.tsx)
      await read;
      expect(replace).toHaveBeenCalledTimes(leave ? 0 : 1);
    }
  });
  it("joins nothing and leaves no question or error for the next link when the person leaves while a share code is read", async () => {
    const { router } = await import("expo-router"), { library, SameApp } = await import("@utopia/device/device");
    const join = vi.spyOn(library, "join").mockRejectedValue(new SameApp("x", "notes", "Notes"));
    heard.first = "ABCDE-FGHJK";
    const relay = vi.spyOn(library, "syncConfig").mockReturnValue({ relay: "https://relay.invalid", code: "c" } as never);
    await open.load?.();
    for (const end of [() => mail.give(["invite"]), () => mail.fail(new Error("the relay is away"))]) {
      vi.mocked(router.replace).mockClear();
      open.reset!({});
      const before = mail.asked, read = open.warm!({});
      await vi.waitFor(() => expect(mail.asked).toBe(before + 1), { timeout: 20000 }); // the code is at the relay
      open.reset!({}); // left, and /open shows the next thing
      end();
      await read;
      expect(join).not.toHaveBeenCalled();
      expect(router.replace).not.toHaveBeenCalled();
      expect(JSON.stringify(open.state!({}))).not.toMatch(/relay is away|already have/i);
    }
    // and the same read, not left, does ask: the two ends above were not quiet for another reason
    open.reset!({});
    const before = mail.asked, read = open.warm!({});
    await vi.waitFor(() => expect(mail.asked).toBe(before + 1), { timeout: 20000 });
    mail.give(["invite"]);
    await read;
    expect(join).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled(); // the question is shown on this screen
    expect(JSON.stringify(open.state!({}))).toMatch(/already have/i);
    join.mockRestore(); relay.mockRestore();
  }, 60_000);
  it("shows the link tapped last", async () => {
    const habits = { ...app("habits"), utopia: { ...app("habits").utopia, permissions: ["web" as const] } }, notes = app("notes");
    heard.first = linkFor(habits, { habits: [{ id: "1", name: "Run" }] });
    expect(await shown()).toBe(habits.name);
    heard.on?.({ url: linkFor(notes, { pages: [{ id: "p", title: "x" }] }) });
    expect(await shown()).toBe(notes.name);
  });
});
