// @vitest-environment jsdom
// The app's start as a phone runs it: the entry package.json names, then the router's first routes, with no crypto in place (Hermes has none).
// A module that draws random numbers while it loads, before the entry has put the source there, stops every start.
import { getRandomValues as real } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, expect, it, vi } from "vitest";
import { newId, secretId } from "@utopia/util/id";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn"));

const node = globalThis.crypto, web = globalThis.localStorage, clone = globalThis.structuredClone;
const set = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
afterAll(() => (set("crypto", node), set("localStorage", web), set("structuredClone", clone)));

vi.doMock("expo-crypto", () => ({ getRandomValues: <T extends ArrayBufferView>(a: T) => (real(a as never), a) }));
vi.doMock("expo-system-ui", () => ({ setBackgroundColorAsync: async () => undefined }));
vi.doMock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.doMock("expo-router", () => ({ router: {}, usePathname: () => "/", useRootNavigationState: () => ({}), DefaultTheme: { colors: {} }, ThemeProvider: () => null, Stack: Object.assign(() => null, { Screen: () => null }) }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: () => null, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
// tinybase settles its source as it loads and falls back to its own where there is none, so it never stops a start. Here it was loaded before this
// file took crypto away, which a phone can't do, so its one load-time draw (packages/runtime/session/crdt.ts) is answered for it.
vi.doMock("tinybase", async (orig) => ({ ...(await orig<object>()), getHlcFunctions: () => [() => "", () => "", () => ""] }));
// what the phone's storage module does as it loads: put localStorage in place
vi.doMock("@utopia/native/storage", () => (set("localStorage", web), {}));
// the router loads +native-intent and the layout, in that order
vi.doMock("expo-router/entry", async () => (await import("../src/app/+native-intent"), await import("../src/app/_layout"), {}));

it("starts with nothing the phone only sets up later", async () => {
  vi.resetModules(); // the setup file has loaded much of the app already
  set("crypto", undefined);
  set("localStorage", undefined);
  set("structuredClone", undefined); // the phone's runtime does put this one in place before the entry: stricter than a phone
  // what Hermes' Intl lacks: each user brings its own polyfill or catches (packages/a2ui/pluralrules.ts, src/shell/reltime.native.ts)
  for (const k of ["PluralRules", "RelativeTimeFormat", "ListFormat", "Segmenter", "DisplayNames", "Locale"]) Reflect.deleteProperty(Intl, k);
  // TextEncoder and TextDecoder stay: modules build them as they load, and Hermes has them
  const main = (JSON.parse(readFileSync("package.json", "utf8")) as { main: string }).main;
  await import(/* @vite-ignore */ main === "expo-router/entry" ? main : `../${main}`);
  expect(globalThis.crypto.getRandomValues).toBeTypeOf("function");
  await vi.dynamicImportSettled(); // the layout loads the tools on the side: still loading at the end of the file, the run fails
});

it("woken in the background, with no screen for the router to draw, it has the tasks the system calls", async () => {
  let tasks = false;
  vi.resetModules();
  vi.doMock("expo-router/entry", () => ({}));
  vi.doMock("@utopia/runner/background", () => ((tasks = true), {})); // defines the task as it loads
  await import("../index.js");
  expect(tasks).toBe(true);
  await vi.dynamicImportSettled();
});

it("has no weaker source for what guards something", () => {
  set("crypto", undefined);
  expect(() => secretId()).toThrow(/no secure random source/);
  expect(newId(4)).toMatch(/^[0-9a-f]{8}$/); // a plain id, Apple Watch
  set("crypto", node);
  expect(secretId(16)).toMatch(/^[0-9a-f]{32}$/);
});
