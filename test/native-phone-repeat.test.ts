// A repeating event through the phone calendar's row shape (expo-calendar): written from `rule`, read back as the same `rule`.
import { expect, it, vi } from "vitest";

let saved: Record<string, unknown> = {};
vi.mock("expo-calendar/legacy", () => ({
  Frequency: {}, EntityTypes: { EVENT: "event" },
  requestCalendarPermissionsAsync: async () => ({ granted: true, status: "granted" }),
  getCalendarsAsync: async () => [{ id: "c1" }],
  createEventInCalendarAsync: async (e: Record<string, unknown>) => ((saved = e), { action: "saved" }),
  getEventsAsync: async () => [{ id: "1", ...saved }],
}));

it("adds and lists a repeating event with the same rule", async () => {
  const { Platform } = await import("react-native");
  Platform.OS = "ios";
  const { native } = await import("@utopia/native/device");
  const rule = "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5";
  await native("addEvent", { title: "T", at: "2026-01-05T09:00", rule });
  expect(saved.recurrenceRule).toMatchObject({ frequency: "weekly", interval: 2, occurrence: 5, daysOfTheWeek: [{ dayOfTheWeek: 2 }, { dayOfTheWeek: 4 }] });
  expect(await native("events", {})).toMatchObject([{ title: "T", rule }]);
});
