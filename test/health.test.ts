// Health data (native "health"): Health Connect and HealthKit both mocked, the same shapes out of each.
import { describe, expect, it, vi } from "vitest";
import { daysBack, healthConnect, healthKit, sleepByDay } from "@utopia/native/health";
import { gate, lint } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";

const now = new Date(2026, 11, 8, 15, 30); // 8 Dec, mid-afternoon local time
const days = (n: number) => daysBack(n, now);
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);

describe("days", () => {
  it("counts back local days, oldest first; today ends now; 1–90", () => {
    const d = days(3);
    expect(d.map((x) => x.date)).toEqual(["2026-12-06", "2026-12-07", "2026-12-08"]);
    expect([+d[0].start, +d[0].end, +d[2].end]).toEqual([+at(6, 0), +at(7, 0), +now]);
    expect([days(0).length, daysBack(undefined, now).length, days(500).length, days(2.7).length]).toEqual([1, 1, 90, 2]);
  });
  it("sleep: minutes asleep by wake-up day, overlaps counted once", () => {
    const spans = [{ start: at(6, 23), end: at(7, 7) }, { start: at(7, 6), end: at(7, 7, 30) }, { start: at(7, 23, 30), end: at(8, 6) }];
    expect(sleepByDay(spans, days(2))).toEqual([{ date: "2026-12-07", value: 510 }, { date: "2026-12-08", value: 390 }]);
  });
  it("sleep before a waking goes with the sleep after it; a nap keeps its day", () => {
    expect(sleepByDay([{ start: at(6, 22), end: at(6, 23, 30) }, { start: at(6, 23, 35), end: at(7, 6) }], daysBack(3, now)).map((d) => d.value)).toEqual([0, 475, 0]);
    expect(sleepByDay([{ start: at(6, 14), end: at(6, 15) }, { start: at(6, 23), end: at(7, 6) }], daysBack(3, now)).map((d) => d.value)).toEqual([60, 420, 0]);
  });
});

/** Health Connect with a store of records; `granted` false: the person said no. */
function fakeHC(granted = true, installed = true) {
  const agg = (recordType: string, start: string) => {
    const today = new Date(start).getDate() === 8;
    return ({ Steps: { COUNT_TOTAL: today ? 4321 : 0 }, Distance: { DISTANCE: { inMeters: 3204.56 } }, ActiveCaloriesBurned: { ACTIVE_CALORIES_TOTAL: { inKilocalories: 210.04 } }, HeartRate: { BPM_AVG: today ? 72 : 0 }, Weight: { WEIGHT_AVG: { inKilograms: today ? 70.25 : 0 } } } as Record<string, unknown>)[recordType];
  };
  return {
    initialize: vi.fn(async () => installed),
    getGrantedPermissions: vi.fn(async () => []),
    requestPermission: vi.fn(async (p: { recordType: string }[]) => (granted ? p : [])),
    openHealthConnectSettings: vi.fn(),
    aggregateRecord: vi.fn(async (r: { recordType: string; timeRangeFilter: { startTime: string } }) => agg(r.recordType, r.timeRangeFilter.startTime)),
    readRecords: vi.fn(async (t: string) => ({ records: t === "ExerciseSession"
      ? [{ startTime: at(7, 18).toISOString(), endTime: at(7, 18, 45).toISOString(), exerciseType: 56 }]
      : [{ startTime: at(7, 23).toISOString(), endTime: at(8, 7).toISOString(), stages: [{ startTime: at(7, 23).toISOString(), endTime: at(8, 3).toISOString(), stage: 4 }, { startTime: at(8, 3).toISOString(), endTime: at(8, 3, 20).toISOString(), stage: 1 }, { startTime: at(8, 3, 20).toISOString(), endTime: at(8, 3, 30).toISOString(), stage: 7 /* awake in bed */ }, { startTime: at(8, 3, 30).toISOString(), endTime: at(8, 7).toISOString(), stage: 5 }] }] })),
    ExerciseType: { RUNNING: 56, STRENGTH_TRAINING: 70 },
    SleepStageType: { UNKNOWN: 0, AWAKE: 1, SLEEPING: 2, OUT_OF_BED: 3, LIGHT: 4, DEEP: 5, REM: 6 },
  };
}

describe("Android: Health Connect", () => {
  const read = (hc: ReturnType<typeof fakeHC>, type: Parameters<typeof healthConnect>[1], n = 2) => healthConnect(hc as never, type, days(n));
  it("asks for just the one record type, then reads per-day numbers", async () => {
    const hc = fakeHC();
    expect(await read(hc, "steps")).toEqual([{ date: "2026-12-07", value: 0 }, { date: "2026-12-08", value: 4321 }]);
    expect(hc.requestPermission).toHaveBeenCalledWith([{ accessType: "read", recordType: "Steps" }]);
    expect(await read(hc, "distance", 1)).toEqual([{ date: "2026-12-08", value: 3204.6 }]);
    expect(await read(hc, "activeEnergy", 1)).toEqual([{ date: "2026-12-08", value: 210 }]);
    expect(await read(hc, "heartRate")).toEqual([{ date: "2026-12-08", value: 72 }]); // a day with no reading is left out
    expect(await read(hc, "weight")).toEqual([{ date: "2026-12-08", value: 70.3 }]);
  });
  it("sleep leaves out awake stages; workouts name their kind", async () => {
    const hc = fakeHC();
    expect(await read(hc, "sleep")).toEqual([{ date: "2026-12-07", value: 0 }, { date: "2026-12-08", value: 450 }]);
    expect(hc.readRecords.mock.calls[0][0]).toBe("SleepSession");
    expect(await read(hc, "workouts")).toEqual([{ start: at(7, 18).toISOString(), end: at(7, 18, 45).toISOString(), minutes: 45, kind: "running" }]);
  });
  it("refused: opens Health Connect's switch; missing (Android 11–13): says to install it", async () => {
    const hc = fakeHC(false);
    await expect(read(hc, "sleep")).rejects.toThrow(/Turn this on for Utopia in Health Connect/);
    expect(hc.openHealthConnectSettings).toHaveBeenCalled();
    await expect(read(fakeHC(true, false), "steps")).rejects.toThrow(/install it from Google Play/);
  });
});

function fakeHK(available = true) {
  const stat = vi.fn(async (id: string, _s: string[], o: { unit: string; filter: { date: { startDate: Date } } }) => {
    const today = o.filter.date.startDate.getDate() === 8;
    return ({ HKQuantityTypeIdentifierStepCount: { sumQuantity: { quantity: today ? 5120 : 9001, unit: o.unit } }, HKQuantityTypeIdentifierHeartRate: today ? { averageQuantity: { quantity: 64.44, unit: o.unit } } : {} } as Record<string, unknown>)[id] ?? {};
  });
  return {
    isHealthDataAvailable: () => available,
    requestAuthorization: vi.fn(async () => true),
    queryStatisticsForQuantity: stat,
    queryCategorySamples: vi.fn(async () => [{ value: 0, startDate: at(7, 22, 30), endDate: at(8, 7) }, { value: 3, startDate: at(7, 23), endDate: at(8, 2) }, { value: 2, startDate: at(8, 2), endDate: at(8, 2, 20) }, { value: 4, startDate: at(8, 2, 20), endDate: at(8, 6, 50) }]),
    queryWorkoutSamples: vi.fn(async () => [{ workoutActivityType: 50, startDate: at(8, 7), endDate: at(8, 7, 30) }]),
    WorkoutActivityType: { 50: "traditionalStrengthTraining" },
    CategoryValueSleepAnalysis: { inBed: 0, asleepUnspecified: 1, awake: 2, asleepCore: 3, asleepDeep: 4, asleepREM: 5 },
  };
}

describe("iPhone and iPad: HealthKit", () => {
  const read = (hk: ReturnType<typeof fakeHK>, type: Parameters<typeof healthKit>[1], n = 2) => healthKit(hk as never, type, days(n));
  it("asks to read the one type, then per-day statistics in fixed units", async () => {
    const hk = fakeHK();
    expect(await read(hk, "steps")).toEqual([{ date: "2026-12-07", value: 9001 }, { date: "2026-12-08", value: 5120 }]);
    expect(hk.requestAuthorization).toHaveBeenCalledWith({ toRead: ["HKQuantityTypeIdentifierStepCount"] });
    expect(hk.queryStatisticsForQuantity.mock.calls[0].slice(1, 3)).toEqual([["cumulativeSum"], { unit: "count", filter: { date: { startDate: at(7, 0), endDate: at(8, 0) } } }]);
    expect(await read(hk, "heartRate")).toEqual([{ date: "2026-12-08", value: 64.4 }]);
    expect(hk.queryStatisticsForQuantity.mock.calls.at(-1)![1]).toEqual(["discreteAverage"]);
  });
  it("sleep counts asleep stages only (not in bed, not awake); workouts name their kind", async () => {
    const hk = fakeHK();
    expect(await read(hk, "sleep", 1)).toEqual([{ date: "2026-12-08", value: 450 }]);
    expect(await read(hk, "workouts", 1)).toEqual([{ start: at(8, 7).toISOString(), end: at(8, 7, 30).toISOString(), minutes: 30, kind: "traditional strength training" }]);
  });
  it("an iPad without Apple Health says so", async () => {
    await expect(read(fakeHK(false), "weight")).rejects.toThrow(/no Apple Health/);
  });
});

describe("the health permission", () => {
  it("is needed and checked like every other", () => {
    const raw = (permissions: string[]) => ({ name: "Sleep", description: "", utopia: { v: 1, id: "sleep", permissions, actions: { read: [{ native: "health", args: { type: "sleep", days: 7 }, into: "/nights" }] } },
      messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { nights: [] }, components: [{ id: "root", component: "Button", label: "Read", action: { event: { name: "read" } } }] } }] });
    expect(check(raw([])).join("\n")).toMatch(/health needs permission "health"/);
    expect(lint(parsePackage(raw(["health"]))).filter((w) => /permission|health/.test(w))).toEqual([]);
    expect(gate({ v: 1, id: "sleep" }, "health", { type: "sleep" })).toBe("needs a permission: health");
  });
});
