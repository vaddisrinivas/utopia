// The one box lists a found item once, in any language, and never an older line's matches; Help loads after a failed first try.
// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: {} }));
vi.doMock("expo-asset", () => ({ Asset: {} }));
const app = { name: "Notes", utopia: { id: "notes" } };
let docsUp = false;
vi.doMock("@utopia/docs/content.gen", () => { if (!docsUp) throw new Error("offline"); return { PAGES: [], IMAGES: {} }; });
vi.doMock("@utopia/runtime/bundled", () => ({ catalog: async () => [] }));
vi.doMock("@utopia/device/home", async (o) => ({ ...(await o<object>()), installed: () => [app], lists: () => [["items", [{ id: "1", title: "milk" }]]], find: (q: string) => ({ hits: q === "milk" ? [{ app: { ...app }, key: "items", text: "milk", id: "1" }] : [] }) }));
vi.doMock("@utopia/device/modes", () => ({ shownApps: (a: unknown) => a }));
vi.doMock("@utopia/device/device", async (o) => { const d = await o<Record<string, any>>(); return { ...d, library: { ...d.library, granted: () => true, get: () => app, usage: () => ({}) } }; });
const slow: (() => void)[] = [];
vi.doMock("@utopia/search", () => ({ ShardedSearch: class {
  unload() {} async index() {}
  query(line: string) { const hit = [{ collection: "notes/items", id: "1" }]; return line === "mil" ? new Promise((r) => slow.push(() => r(hit))) : Promise.resolve(line === "milk" ? hit : []); }
} }));

it("finds an item once, and drops a late answer to an older line", async () => {
  await import("../src/shell/sys/find");
  const { scope } = await import("../src/shell/capabilities"), sys = scope(["find", "find.type"], true);
  sys.reset({} as never);
  await sys.warm();
  const items = () => (sys.state().find as { rows: { title: string }[] }).rows.filter((r) => r.title === "milk");
  await sys.run("find.type", { q: "milk" } as never);
  expect(items()).toHaveLength(1);
  const old = sys.run("find.type", { q: "mil" } as never);
  await sys.run("find.type", { q: "zzz" } as never);
  slow.forEach((f) => f());
  await old;
  expect(items()).toHaveLength(0); // the older line's late match is not put under "zzz"
});

it("Help stops saying it couldn't load once it has", async () => {
  await import("../src/shell/sys/docs");
  const { scope } = await import("../src/shell/capabilities"), sys = scope(["docs"], true);
  await sys.warm();
  expect(sys.state().docs).toHaveProperty("error");
  docsUp = true;
  await sys.warm();
  expect(sys.state().docs).not.toHaveProperty("error");
});
