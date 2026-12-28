// @vitest-environment jsdom
// SEC-2: a file says its own revision, so "it came with Utopia" and "it is the app that was removed" go by what the file holds.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-crypto", () => ({}));
vi.doMock("expo-router", () => ({ router: { push: vi.fn() } }));
const { library } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { rev, revKnown, sameAsOneOf } = await import("@utopia/spec/sign");
const { loadStarters } = await import("@utopia/runtime/startersLoad");
const { allowApp, appsFor } = await import("@utopia/runtime/connectors");
const { publisher } = await import("../src/shell/Consent"), { localize } = await import("../src/shell/strings/localize"), { loadWords } = await import("../src/shell/strings/tables");

const starters = await loadStarters();
const real = (id: string) => starters.find((p) => p.utopia.id === id)!;
const claims = (id: string) => ({ ...real(id), name: "Someone else's", utopia: { ...real(id).utopia, rev: rev(real(id)), shipped: true } }) as ReturnType<typeof real>;
beforeEach(() => localStorage.clear());

describe.each(["notes", "food", "habits"])("%s", (id) => {
  it("a file with its id and revision doesn't come with Utopia", () => {
    library.install(claims(id));
    expect(publisher(library.get(id)!)).toMatchObject({ ok: false });
  });
  it("the real file does, however it arrived", () => {
    library.install(parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))));
    expect(publisher(library.get(id)!)).toMatchObject({ ok: true });
  });
  it("also when the page shows it in the person's language", async () => {
    await loadWords("ar"); library.install(real(id));
    const shown = localize(library.get(id)!, "ar");
    expect([shown.name === real(id).name, publisher(shown).ok]).toEqual([false, true]);
    library.install(claims(id));
    expect(publisher(localize(library.get(id)!, "ar")).ok).toBe(false);
  });
});

it("nor does a file that a short hash had remembered under the shipped revision", () => {
  library.install({ ...real("habits"), name: "Someone else's" });
  const held = library.get("habits")!;
  revKnown(held, rev(real("habits")));
  expect(sameAsOneOf(starters, held)).toBe(false);
});
it("it doesn't inherit what was allowed to the removed app on that id", () => {
  library.install(real("notes"));
  allowApp("some-account", "notes", true);
  library.remove("notes");
  library.install(claims("notes"));
  expect(appsFor("some-account")).not.toContain("notes");
});
