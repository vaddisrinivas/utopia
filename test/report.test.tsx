// @vitest-environment jsdom
// Settings › Report a problem: the text is built from known-safe facts. Made-up names, addresses, keys and a locked app are put into every place a failure is kept, and none may come out.
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { View } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-keep-awake", "expo-location", "expo-media-library", "expo-notifications", "expo-print", "expo-sharing", "expo-sensors", "expo-speech", "expo-text-extractor"]) vi.doMock(m, () => ({}));
vi.doMock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
let refused = false; // the browser says no to a copy
const copied: string[] = [], opened: string[] = [], router = { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false };
vi.doMock("expo-clipboard", () => ({ setStringAsync: async (s: string) => (refused ? false : void copied.push(s)) }));
vi.doMock("expo-router", () => ({ router, usePathname: () => "/settings/report", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const how: string[] = []; // what the browser was told about the window it opens
vi.spyOn(window, "open").mockImplementation((u, _to, features) => { opened.push(String(u)); how.push(String(features)); return null; });
const { SysApp } = await import("../src/shellui/sysHost");
const { facts } = await import("../src/shell/sys/report");
const { record } = await import("@utopia/device/crash");
const { library } = await import("@utopia/device/device");
const { log } = await import("@utopia/net/log");
const { parsePackage } = await import("@utopia/runtime/package");
const { BRAND } = await import("@utopia/util/brand");
const { isLocked, relock } = await import("@utopia/sync/applock");
const { setPasskeyOn } = await import("@utopia/sync/webPasskey");
Object.defineProperty(navigator, "credentials", { value: { create: async () => ({ rawId: new Uint8Array([7, 7, 7]).buffer }), get: async () => ({}) }, configurable: true });
(globalThis as Record<string, unknown>).PublicKeyCredential = { isUserVerifyingPlatformAuthenticatorAvailable: async () => true };
library.syncSoon = (() => undefined) as never;

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));
/** The page as a person has it, opened with a link's query. */
const page = async (params: Record<string, string> = {}) => {
  const { container, unmount } = render(<SysApp id="report" params={params} />), on = within(container);
  await settle();
  const press = async (el: HTMLElement) => { fireEvent.click(el); await settle(); };
  return {
    unmount, on,
    lines: () => on.getAllByRole("checkbox").map((b) => `${b.getAttribute("aria-checked") === "true" || (b as HTMLInputElement).checked ? "+" : "-"}${b.getAttribute("aria-label")}`),
    tick: (part: RegExp) => press(on.getByRole("checkbox", { name: part })),
    write: async (v: string) => { fireEvent.change(on.getByPlaceholderText("What you did, what you expected and what you saw"), { target: { value: v } }); await settle(); },
    tap: (label: string) => press(on.getByText(label)),
  };
};
const SECRETS = ["Zelda Quimby", "zelda", "zelda.quimby@example.org", "+1 555 010 7788", "12 Rosewood Lane", "Rosewood", "https://relay.quimby.example/room?t=1", "wss://nostr.quimby.example", "file:///Users/zquimby/Private/diary.txt", "zquimby", "content://com.android.providers/tree/Quimby", "sk-ant-api03-MADEUPKEY1234567", "ghp_madeupmadeupmadeup12", "eyJhbGciOi.madeup.token", "blue-otter-seven-lamp", "HIV medication", "divorce-planner", "my-secret-diary", "Chemo day 3", "4111 1111 1111 1111"];
const boom = (msg: string, name = "TypeError", stack: string[] = []) => Object.assign(new Error(msg), { name, stack: [`${name}: ${msg}`, ...stack].join("\n") });

beforeEach(() => { localStorage.clear(); copied.length = opened.length = how.length = 0; });
afterEach(cleanup);

describe("what can leave", () => {
  it("holds nothing of a person, wherever a failure kept it, a locked app's included", async () => {
    const diary = parsePackage({ ...JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")), name: "Zelda Quimby's HIV medication" });
    diary.utopia.id = "my-secret-diary";
    library.install(diary); library.grant("my-secret-diary");
    library.save("my-secret-diary", { habits: [{ id: "a", name: "Chemo day 3" }] });
    localStorage.setItem("utopia:sync", JSON.stringify({ relay: "https://relay.quimby.example", code: "blue-otter-seven-lamp" }));
    setPasskeyOn(true);
    await library.setLock("my-secret-diary", true);
    relock();
    expect(isLocked("my-secret-diary")).toBe(true);
    for (const s of SECRETS) {
      record(boom(`${s} is not a function`));
      record(boom(s, s));
      record(boom(`Cannot read properties of undefined (reading '${s}')`, "TypeError", [`    at ${s.replace(/\s/g, "_")} (https://x.example/${s.replace(/[\s/]/g, "_")}.js:12:34)`, `    at ${s} (${s}:5:6)`]));
      record(s);
      for (const kind of ["action", "sync", "save"] as const) { log(s, kind, s); log("my-secret-diary", kind, `couldn't open ${s}`); }
      expect(facts(s).join("\n"), "a screen named by a link").not.toContain("Screen:");
      const text = facts(s).join("\n").toLowerCase(); // the newest failures are those about this one
      expect(text).toContain("is left out");
      for (const x of SECRETS) expect(text, x).not.toContain(x.toLowerCase());
    }
    localStorage.setItem("utopia:crashes", JSON.stringify([{ id: "x", name: "Zelda", msg: "Zelda", stack: ["Zelda (Zelda:1:2)", 7, null], count: "Zelda", last: Date.now() }]));
    localStorage.setItem("utopia:log", JSON.stringify([{ at: Date.now(), app: "zelda", kind: "Zelda", msg: "Zelda" }]));
    expect(facts("app").join("\n").toLowerCase()).not.toContain("zelda");
  });
  it("every line has one of six known shapes", () => {
    record(boom("Cannot read properties of undefined (reading 'x')", "TypeError", ["    at go (https://a.example/entry-0123456789abcdef0123.js:1:23456)", "    at fn (address at index.android.bundle:1:998877)"]));
    log("habits", "action", "couldn't open: Zelda");
    log("", "sync", "sync failed");
    const got = facts("sync");
    expect(got.slice(2)).toEqual(["Screen: Sync", "TypeError: Cannot read properties of undefined", "  at web code:1:23456", "  at index.android.bundle:1:998877", `Failed (sync, in ${BRAND.name}): sync failed`, "Failed (action, in an app): couldn't open"]);
    expect(got[0]).toMatch(new RegExp(`^${BRAND.name} [\\d.]*(, build [\\w.-]+)?$`));
    expect(got[1]).toMatch(/^Device: (phone|tablet|desktop|tv|car|watch), web(, [A-Za-z]+)?(, [A-Za-z]+ \d*)?$/);
  });
  it("leaves out what is older than a week", () => {
    record(boom("sync failed"), Date.now() - 8 * 86_400_000);
    expect(facts()).toHaveLength(2);
  });
});

describe("the person chooses, on the page", () => {
  it("sends exactly the words and the ticked lines", async () => {
    log("", "sync", "sync failed");
    const p = await page();
    expect(p.lines().every((l) => l.startsWith("+"))).toBe(true);
    const [first, , failed] = p.lines().map((l) => l.slice(1));
    await p.tick(/^Device/);
    log("", "save", "a save failed"); // while the page is open: what is shown is what goes
    await p.write(" It broke ");
    await p.tap("Copy");
    expect(copied).toEqual([`It broke\n\n${first}\n${failed}`]);
    await p.tick(/^Device/);
    await p.tap("Copy");
    expect(copied[1]).toContain("Device: ");
  });
  it("a line taken out stays out by every way, though another report page opens and closes in between", async () => {
    const share = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    const p = await page();
    await p.tick(/^Device/);
    const other = await page({ from: "sync" });
    other.unmount(); await settle();
    expect(p.lines()[1]).toMatch(/^-Device/);
    await p.tap("Copy"); await p.tap("Share with your mail or messages"); await p.tap("Open the public page");
    Reflect.deleteProperty(navigator, "share");
    const went = [copied[0], JSON.stringify(share.mock.calls), decodeURIComponent(opened[0])];
    for (const t of went) { expect(t).toContain(BRAND.name); expect(t).not.toContain("Device"); }
  });
  it.each([["sync", "Screen: Sync"], ["app", "Screen: an app"], ["doctor", "Screen: Why it was refused"]])("opened from %s it says so", async (from, line) => {
    expect((await page({ from })).lines()).toContain(`+${line}`);
  });
  it.each([...SECRETS, "__proto__", "constructor"])("a link's own text for the screen is never shown or sent: %s", async (from) => {
    const p = await page({ from });
    await p.tap("Copy");
    expect(p.lines().join()).not.toContain("Screen");
    expect(copied[0]).not.toContain(from);
  });
  it("keeps nothing: storage is as it was, and a new visit starts afresh", async () => {
    const p = await page(), before = JSON.stringify({ ...localStorage });
    await p.tick(/^Device/); await p.write("private words"); await p.tap("Copy"); await p.tap("Open the public page");
    expect(JSON.stringify({ ...localStorage })).toBe(before);
    p.unmount();
    const q = await page();
    expect(q.lines().every((l) => l.startsWith("+"))).toBe(true);
    expect(q.on.queryByDisplayValue("private words")).toBeNull();
  });
  it("makes no request of its own; the public page opens only on that tap, with the shown text, no referrer and no hold on our window", async () => {
    const net = vi.fn(); vi.stubGlobal("fetch", net);
    const p = await page();
    await p.write("a & b + c #1"); await p.tap("Copy");
    expect(opened).toEqual([]);
    await p.tap("Open the public page");
    const u = new URL(opened[0]);
    expect(u.origin + u.pathname).toBe(`https://github.com/${BRAND.repo}/issues/new`);
    expect([u.searchParams.get("title"), u.searchParams.get("body")]).toEqual(["Problem report", copied[0]]);
    expect(how[0]).toMatch(/noopener/); expect(how[0]).toMatch(/noreferrer/);
    expect(net).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it("a text too long for an address is copied whole, and the address holds none of it", async () => {
    const words = "తెలుగు ".repeat(400).trim(), p = await page();
    await p.write(words); await p.tap("Open the public page");
    expect(opened[0].length).toBeLessThan(200);
    expect(new URL(opened[0]).searchParams.has("body")).toBe(false);
    expect(copied[0]).toContain(words);
  });
  it("a long text the browser won't copy still opens the public page, and isn't said to be copied", async () => {
    const { current } = await import("@utopia/util/toast"), p = await page();
    await p.write("word ".repeat(1500).trim());
    refused = true;
    try { await p.tap("Open the public page"); } finally { refused = false; }
    expect(opened).toHaveLength(1);
    expect([copied, current()?.msg]).toEqual([[], "Couldn't copy that"]);
  });
  it("offers the share sheet only where there is one", async () => {
    expect((await page()).on.queryByText("Share with your mail or messages")).toBeNull();
  });
});
