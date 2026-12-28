// @vitest-environment jsdom
// A game's save waits half a second (src/games/store.ts): leaving the app or closing the tab inside that time writes it.
import { expect, it, vi } from "vitest";

const gone: ((s: string) => void)[] = [];
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AppState: { addEventListener: (_: string, f: (s: string) => void) => (gone.push(f), { remove: () => void gone.splice(gone.indexOf(f), 1) }) } }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({})); // the phone's own modules, as in webGamesStore.test.ts
const { backendFor } = await import("../src/games/store");
const { library } = await import("@utopia/device/device");

it("a save still waiting is written when the app goes to the background, and nothing keeps listening", () => {
  const be = backendFor("away-1");
  be.save({ level: 3 });
  be.save({ level: 4 });
  expect(gone).toHaveLength(1);
  gone[0]!("background");
  expect(library.data("wg-away-1")?.slot).toEqual({ level: 4 });
  expect(gone).toHaveLength(0);
});

it("a save the full disk refused is tried again by itself and on leaving, and the next screen of the game loads it", () => {
  vi.useFakeTimers();
  const be = backendFor("full-1"), refuse = vi.spyOn(library, "save").mockReturnValue(false);
  be.save({ level: 5 });
  vi.advanceTimersByTime(600);
  expect([library.data("wg-full-1")?.slot, gone.length]).toEqual([undefined, 1]);
  expect(backendFor("full-1").load()).toEqual({ level: 5 });
  gone[0]!("background"); // still refused
  expect(gone).toHaveLength(1);
  refuse.mockRestore();
  vi.advanceTimersByTime(6000);
  expect(library.data("wg-full-1")?.slot).toEqual({ level: 5 });
  expect(gone).toHaveLength(0);
  vi.useRealTimers();
});
