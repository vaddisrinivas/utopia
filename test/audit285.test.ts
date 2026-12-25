// @vitest-environment jsdom
// AUDIT285-5, -7, -30: a sync code travels as a link; the checker's lint names a list kept as real content; a share with no relay says why it has no link.
import { expect, it, vi } from "vitest";
import { lint, parsePackage } from "@utopia/runtime/package";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn() }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
const { scope } = await import("../src/shell/capabilities");
const { library } = await import("@utopia/device/device");
await import("../src/shell/sys/people");
await import("../src/shell/sys/storage");

it("lint says an unmarked list is kept as real content", () => {
  const p = parsePackage({
    spec: "2", name: "Verses", description: "A reading app", utopia: { id: "verses", icon: "book", color: "#123456", category: "Education" },
    messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", components: [{ id: "root", component: "Text", text: "hi" }], dataModel: { sections: [{ id: "a" }] } } }],
  });
  expect(lint(p).join("\n")).toContain("sections: this list is kept as real content");
});

it("a share with no relay says why there is no link", () => {
  vi.spyOn(library, "shareOf").mockReturnValue({ relay: "", code: "c", app: "habits", role: "owner", me: "m", key: "00".repeat(32), owner: "o" } as never);
  vi.spyOn(library, "sharedBase").mockReturnValue({});
  vi.spyOn(library, "shareAsks").mockReturnValue({});
  const s = scope(["people"], true), shared = (s.state({ id: "habits" }).people as { shared: { link: string; copy: unknown[]; wait: { text: string }[] }[] }).shared[0];
  expect([shared.link, shared.copy.length, shared.wait[0].text]).toEqual(["", 0, "This share has no relay yet, so it has no link: stop sharing and start again"]);
});

it("the sync pairing code is an https link", async () => {
  const s = scope(["storage", "storage.pair"], true);
  const link = await s.run("storage.pair", { relay: "https://r.example", code: "ABCD" }, {});
  expect(link).toMatch(/^https:\/\/[^/]+\/open#utopia-sync:/);
});
