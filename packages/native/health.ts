// Health data beyond today's steps (native "health"): Health Connect on Android, HealthKit on iPhone and iPad, the same shapes from both.
import type * as HealthConnect from "react-native-health-connect";
import { pad2, ymd } from "@utopia/util/date";
import type * as HealthKit from "@kingstinct/react-native-healthkit";

export const HEALTH_TYPES = ["steps", "distance", "sleep", "heartRate", "weight", "workouts", "activeEnergy"] as const;
export type HealthType = (typeof HEALTH_TYPES)[number];
export type HealthDay = { date: string; value: number };
export type Workout = { start: string; end: string; minutes: number; kind: string };
type HC = typeof HealthConnect;
type HK = typeof HealthKit;

/** Per-day numbers: the Health Connect record, the HealthKit type and unit, and how a day's samples combine. Sums keep empty days as 0. */
const DAILY = {
  steps: { hc: "Steps", hk: "HKQuantityTypeIdentifierStepCount", unit: "count", stat: "cumulativeSum" },
  distance: { hc: "Distance", hk: "HKQuantityTypeIdentifierDistanceWalkingRunning", unit: "m", stat: "cumulativeSum" },
  activeEnergy: { hc: "ActiveCaloriesBurned", hk: "HKQuantityTypeIdentifierActiveEnergyBurned", unit: "kcal", stat: "cumulativeSum" },
  heartRate: { hc: "HeartRate", hk: "HKQuantityTypeIdentifierHeartRate", unit: "count/min", stat: "discreteAverage" },
  weight: { hc: "Weight", hk: "HKQuantityTypeIdentifierBodyMass", unit: "kg", stat: "discreteAverage" },
} as const;
const RECORD = { ...Object.fromEntries(Object.entries(DAILY).map(([k, v]) => [k, v.hc])), sleep: "SleepSession", workouts: "ExerciseSession" } as Record<HealthType, HealthConnect.RecordType>;
const HK_TYPE = { ...Object.fromEntries(Object.entries(DAILY).map(([k, v]) => [k, v.hk])), sleep: "HKCategoryTypeIdentifierSleepAnalysis", workouts: "HKWorkoutTypeIdentifier" } as Record<HealthType, HealthKit.ObjectTypeIdentifier>;

const round = (n: number) => Math.round(n * 10) / 10;
/** "traditionalStrengthTraining" / "STRENGTH_TRAINING" → "traditional strength training" / "strength training". */
const words = (s: string) => s.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** The last `days` local days (1–90), oldest first; today ends now. */
export function daysBack(days: unknown, now = new Date()) {
  const n = Math.min(90, Math.max(1, Math.floor(Number(days)) || 1));
  return Array.from({ length: n }, (_, i) => {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (n - 1 - i));
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { date: ymd(start), start, end: end > now ? now : end };
  });
}

/** Minutes asleep per wake-up day: overlapping spans (a phone and a watch both logging) count once, and sleep before a waking of under 3 hours goes with the sleep after it. */
export function sleepByDay(spans: { start: Date; end: Date }[], days: ReturnType<typeof daysBack>): HealthDay[] {
  const merged: { start: number; end: number }[] = [];
  for (const s of spans.map((x) => ({ start: +x.start, end: +x.end })).sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else merged.push(s);
  }
  const by: Record<string, number> = {};
  merged.reduceRight((next, m) => {
    const day = next.start - m.end < 3 * 36e5 ? next.day : ymd(new Date(m.end));
    by[day] = (by[day] ?? 0) + (m.end - m.start) / 60000;
    return { start: m.start, day };
  }, { start: Infinity, day: "" });
  return days.map((d) => ({ date: d.date, value: Math.round(by[d.date] ?? 0) }));
}

const workout = (start: Date, end: Date, kind: string): Workout => ({ start: start.toISOString(), end: end.toISOString(), minutes: Math.round((+end - +start) / 60000), kind: words(kind) });

/** Android: Health Connect (built into Android 14+, an app from Google Play on 11–13). */
export async function healthConnect(HC: HC, type: HealthType, days: ReturnType<typeof daysBack>): Promise<HealthDay[] | Workout[]> {
  if (!(await HC.initialize())) throw new Error("Health data needs Health Connect: on Android 13 and older, install it from Google Play");
  const recordType = RECORD[type], has = (l: { recordType: string }[]) => l.some((p) => p.recordType === recordType);
  if (!has(await HC.getGrantedPermissions()) && !has(await HC.requestPermission([{ accessType: "read", recordType }]))) {
    HC.openHealthConnectSettings(); // Android won't ask twice: send the person to the switch
    throw new Error("Turn this on for Utopia in Health Connect, then try again");
  }
  const range = (start: Date, end: Date) => ({ operator: "between" as const, startTime: start.toISOString(), endTime: end.toISOString() });
  if (type === "sleep" || type === "workouts") {
    const from = new Date(+days[0].start - (type === "sleep" ? 86400000 : 0)); // last night's sleep began the day before
    const { records } = await HC.readRecords(recordType, { timeRangeFilter: range(from, days.at(-1)!.end) });
    if (type === "workouts") {
      const names = Object.fromEntries(Object.entries(HC.ExerciseType).map(([k, v]) => [v, k]));
      return (records as HealthConnect.RecordResult<"ExerciseSession">[]).map((r) => workout(new Date(r.startTime), new Date(r.endTime), names[r.exerciseType] ?? "other"));
    }
    const awake: number[] = [HC.SleepStageType.AWAKE, HC.SleepStageType.OUT_OF_BED, 7]; // 7: awake in bed, which the library has no name for
    return sleepByDay((records as HealthConnect.RecordResult<"SleepSession">[]).flatMap((r) => (r.stages?.length ? r.stages.filter((s) => !awake.includes(s.stage)) : [r]).map((s) => ({ start: new Date(s.startTime), end: new Date(s.endTime) }))), days);
  }
  const out = await Promise.all(days.map(async (d) => {
    const r = (await HC.aggregateRecord({ recordType: DAILY[type].hc, timeRangeFilter: range(d.start, d.end) })) as Record<string, unknown>;
    const v = { steps: r.COUNT_TOTAL, distance: (r.DISTANCE as { inMeters?: number })?.inMeters, activeEnergy: (r.ACTIVE_CALORIES_TOTAL as { inKilocalories?: number })?.inKilocalories, heartRate: r.BPM_AVG, weight: (r.WEIGHT_AVG as { inKilograms?: number })?.inKilograms }[type];
    return { date: d.date, value: round(Number(v) || 0) };
  }));
  return DAILY[type].stat === "cumulativeSum" ? out : out.filter((d) => d.value); // no reading that day: left out
}

/** iPhone, and iPad on iPadOS 17+: HealthKit. It never says whether reading was refused, so a refusal reads as no data. */
export async function healthKit(HK: HK, type: HealthType, days: ReturnType<typeof daysBack>): Promise<HealthDay[] | Workout[]> {
  if (!HK.isHealthDataAvailable()) throw new Error("This device has no Apple Health (iPad needs iPadOS 17 or newer)");
  await HK.requestAuthorization({ toRead: [HK_TYPE[type]] });
  if (type === "sleep" || type === "workouts") {
    const date = { startDate: new Date(+days[0].start - (type === "sleep" ? 86400000 : 0)), endDate: days.at(-1)!.end };
    if (type === "workouts") return (await HK.queryWorkoutSamples({ limit: 0, ascending: true, filter: { date } })).map((w) => workout(w.startDate, w.endDate, HK.WorkoutActivityType[w.workoutActivityType] ?? "other"));
    const asleep: number[] = [HK.CategoryValueSleepAnalysis.asleepUnspecified, HK.CategoryValueSleepAnalysis.asleepCore, HK.CategoryValueSleepAnalysis.asleepDeep, HK.CategoryValueSleepAnalysis.asleepREM];
    const samples = await HK.queryCategorySamples("HKCategoryTypeIdentifierSleepAnalysis", { limit: 0, filter: { date } });
    return sleepByDay(samples.filter((s) => asleep.includes(s.value)).map((s) => ({ start: s.startDate, end: s.endDate })), days);
  }
  const { hk, unit, stat } = DAILY[type];
  const out = await Promise.all(days.map(async (d) => {
    const r = await HK.queryStatisticsForQuantity(hk, [stat], { unit, filter: { date: { startDate: d.start, endDate: d.end } } });
    return { date: d.date, value: round((stat === "cumulativeSum" ? r.sumQuantity : r.averageQuantity)?.quantity ?? 0) };
  }));
  return stat === "cumulativeSum" ? out : out.filter((d) => d.value);
}
