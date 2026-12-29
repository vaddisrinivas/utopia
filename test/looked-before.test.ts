// @vitest-environment jsdom
// The search box offers what you looked for before, and the Inbox says which notes are new since you last looked.
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const router = { push: vi.fn(), replace: vi.fn(), canDismiss: () => false, setParams: vi.fn() };
vi.doMock("expo-router", () => ({ router }));
vi.doMock("@utopia/runtime/bundled", async (o) => ({ ...(await o<object>()), catalog: async () => [] }));
const { SYSTEM } = await import("../src/shell/sys");
const { library } = await import("@utopia/device/device");

beforeEach(() => { localStorage.clear(); library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")))); library.grant("habits"); });
type Rows = { q: string; rows: { i: number; title: string; again: string; head: { text: string }[] }[] };

it("what led somewhere is offered on the empty box, newest first, once each, and a tap types it again", async () => {
  const box = () => SYSTEM.find.state!({}) as Rows, look = async (q: string) => { SYSTEM.find.reset!({}); await SYSTEM.find.run!("find.type", { q }, {}); await SYSTEM.find.run!("find.pick", { i: 0 }, {}); };
  await SYSTEM.find.warm?.();
  const stored = () => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])), before = stored();
  for (const q of ["habits", "habit", "Habits "]) await look(q);
  SYSTEM.find.reset!({}); await SYSTEM.find.run!("find.type", { q: "not taken" }, {}); SYSTEM.find.reset!({});
  const again = box().rows.filter((r) => r.again);
  expect(again.map((r) => r.again)).toEqual(["Habits", "habit"]);
  expect(again[0].head).toEqual([{ text: "Recent" }]);
  expect(box().rows[0].again).toBe("Habits"); // no app used yet, so a past search is on top: Enter takes the first row that leads somewhere
  router.push.mockClear(); await SYSTEM.find.run!("find.first", {}, {});
  expect(router.push.mock.calls).toEqual([[expect.stringMatching(/^\/./)]]);
  const rt = new AppRuntime(parsePackage(SYSTEM.find.app, true), undefined, { save: () => undefined, sys: () => SYSTEM.find.mount!({}), native: async (n: string, a: unknown) => SYSTEM.find.run!(n.slice(4), a as never, {}) } as never);
  await rt.run(rt.pkg.utopia.actions!.pick as never, again[0] as never);
  expect(rt.read("/q")).toBe("Habits");
  expect(box().q).toBe("Habits");
  expect(stored()).toEqual(before); // what you look for is never stored
});
it("a note that came since the last look says New; at the next look it no longer does", async () => {
  const look = async () => { await SYSTEM.inbox.warm!({}); return (SYSTEM.inbox.state!({}) as { notes: { title: string; ago: string }[] }).notes.map((n) => [n.title, n.ago.startsWith("New")]); };
  library.note({ app: "habits", title: "Old", body: "" }, Date.now() - 5000); localStorage.setItem("utopia:inboxSeen", String(Date.now() - 4000));
  library.note({ app: "habits", title: "Fresh", body: "" }, Date.now() - 1000);
  expect(await look()).toEqual([["Fresh", true], ["Old", false]]);
  expect(await look()).toEqual([["Fresh", false], ["Old", false]]);
  expect(localStorage.getItem("utopia:inboxSeen")).toMatch(/^\d{13}$/); // a plain number, as it always was
});
it.each(["", "12x", "null", "{}", '"soon"'])("a damaged time of the last look (%s) counts as never: every note is New", async (text) => {
  library.note({ app: "habits", title: "Fresh", body: "" }, Date.now() - 1000); localStorage.setItem("utopia:inboxSeen", text);
  await SYSTEM.inbox.warm!({});
  expect((SYSTEM.inbox.state!({}) as { notes: { ago: string }[] }).notes[0].ago).toMatch(/^New/);
});
