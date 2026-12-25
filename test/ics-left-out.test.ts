// A calendar export leaves a row with no date out of the file and tells the person which.
import { expect, it, vi } from "vitest";
const auto = () => new Proxy({} as Record<string, unknown>, { get: (t, k) => (typeof k !== "string" || k === "then" ? undefined : (t[k] ??= vi.fn(async () => undefined))) });
for (const m of ["expo-audio", "expo-battery", "expo-brightness", "expo-device", "expo-keep-awake", "expo-localization", "expo-media-library", "expo-network", "expo-print", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-constants", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-modules-core"]) vi.doMock(m, () => auto());
const send = vi.fn(async () => undefined);
vi.doMock("@utopia/sync/files", () => ({ sendFile: send }));
const { native } = await import("@utopia/native/device");
const { writeIcs } = await import("@utopia/blocks/calendar");
const { loadIcal } = await import("@utopia/blocks/ical");

it("names the rows with no date after sharing the rest", async () => {
  await loadIcal?.();
  const text = writeIcs([{ title: "Dentist", date: "" }, { title: "Visit", date: "2026-03-01" }]);
  await expect(native("shareFile", { name: "c.ics", text, mime: "text/calendar" }, "t")).rejects.toThrow("No date, left out: “Dentist”.");
  expect(send).toHaveBeenCalledOnce();
});
