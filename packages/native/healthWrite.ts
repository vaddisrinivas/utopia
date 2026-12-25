// Writing health data (native healthWrite): one reading, night or workout into Health Connect on Android and HealthKit on iPhone and iPad. Reading is the `health` native (health.ts).
// The system asks for each kind the first time it is written.
import { UserError } from "@utopia/util/say";
import { isAndroid, isIOS } from "@utopia/util/platform";
import type { Call } from "./registry";
import { appMistake } from "./appMistake";

/** Each kind: its Health Connect record, its HealthKit type and unit. weight kg, height cm, bodyFat %, water L, heartRate beats a minute, steps. */
const KINDS = {
  weight: ["Weight", "HKQuantityTypeIdentifierBodyMass", "kg"], height: ["Height", "HKQuantityTypeIdentifierHeight", "cm"], bodyFat: ["BodyFat", "HKQuantityTypeIdentifierBodyFatPercentage", "%"],
  water: ["Hydration", "HKQuantityTypeIdentifierDietaryWater", "L"], heartRate: ["HeartRate", "HKQuantityTypeIdentifierHeartRate", "count/min"], steps: ["Steps", "HKQuantityTypeIdentifierStepCount", "count"],
  sleep: ["SleepSession", "HKCategoryTypeIdentifierSleepAnalysis", ""], workout: ["ExerciseSession", "HKWorkoutTypeIdentifier", ""],
} as const;
export type WriteType = keyof typeof KINDS;
export type Entry = { type: WriteType; value: number; start: Date; end: Date; kind: string };
/** Values nobody has are a typing mistake, not a reading. */
const RANGE: Partial<Record<WriteType, [number, number]>> = { weight: [0.2, 700], height: [20, 280], bodyFat: [1, 80], water: [0.001, 20], heartRate: [20, 300], steps: [1, 200_000] };

/** The call as one checked entry: `at` (else now) for a reading, `start` and `end` (or `minutes` up to `at`) for a night or a workout. */
export function entryOf(a: Record<string, unknown>, now = new Date()): Entry {
  const type = String(a.type) as WriteType, span = type === "sleep" || type === "workout", r = RANGE[type], value = Number(a.value);
  if (!Object.hasOwn(KINDS, type)) throw appMistake(`healthWrite's type must be one of ${Object.keys(KINDS).join(", ")}`);
  if (r && !(value >= r[0] && value <= r[1])) throw new UserError("{value} can't be right: use a number from {from} to {to}", { value: String(a.value ?? ""), from: r[0], to: r[1] });
  const end = a.end ?? a.at ? new Date(String(a.end ?? a.at)) : now, minutes = Number(a.minutes) || (span ? 0 : type === "steps" || type === "water" ? 1 : 0), start = a.start ? new Date(String(a.start)) : new Date(+end - minutes * 60_000);
  if (![+start, +end].every(Number.isFinite)) throw new UserError("That isn't a date");
  if (span && +end <= +start) throw new UserError("Give a start and an end, or the minutes");
  if (+end - +start > 86_400_000 * 2) throw new UserError("That is longer than two days");
  if (+end > +now + 60_000) throw new UserError("Health data can't be in the future");
  return { type, value: r ? value : 0, start: +start > +end ? end : start, end, kind: String(a.kind ?? "other") };
}
/** "Strength training", "strength-training" or "strengthTraining" → "STRENGTH_TRAINING". */
const constant = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1_$2").replace(/[\s-]+/g, "_").toUpperCase();
/** The Health Connect record of an entry. `manual`: entered by the person or an app, not measured by a sensor. */
export function connectRecord(e: Entry, HC: { ExerciseType: Record<string, number>; RecordingMethod?: Record<string, number> }) {
  const recordType = KINDS[e.type][0], time = e.end.toISOString(), span = { startTime: e.start.toISOString(), endTime: time }, metadata = { recordingMethod: HC.RecordingMethod?.RECORDING_METHOD_MANUAL_ENTRY ?? 3 };
  switch (e.type) {
    case "weight": return { recordType, metadata, time, weight: { value: e.value, unit: "kilograms" } };
    case "height": return { recordType, metadata, time, height: { value: e.value / 100, unit: "meters" } };
    case "bodyFat": return { recordType, metadata, time, percentage: e.value };
    case "water": return { recordType, metadata, ...span, volume: { value: e.value, unit: "liters" } };
    case "heartRate": return { recordType, metadata, startTime: new Date(+e.end - 1000).toISOString(), endTime: time, samples: [{ time: new Date(+e.end - 1000).toISOString(), beatsPerMinute: Math.round(e.value) }] }; // a series: its end is after its last sample
    case "steps": return { recordType, metadata, ...span, count: Math.round(e.value) };
    case "sleep": return { recordType, metadata, ...span };
    case "workout": return { recordType, metadata, ...span, exerciseType: HC.ExerciseType[constant(e.kind)] ?? HC.ExerciseType.OTHER_WORKOUT, title: e.kind };
  }
}

/** Where the phone libraries come from (a test swaps them). */
export const driver = { connect: () => require("react-native-health-connect") as typeof import("react-native-health-connect"), kit: () => require("@kingstinct/react-native-healthkit") as typeof import("@kingstinct/react-native-healthkit") };

async function intoConnect(e: Entry) {
  const HC = driver.connect(), recordType = KINDS[e.type][0], can = (l: { recordType: string; accessType: string }[]) => l.some((p) => p.recordType === recordType && p.accessType === "write");
  if (!(await HC.initialize())) throw new UserError("Health data needs Health Connect: on Android 13 and older, install it from Google Play");
  if (!can(await HC.getGrantedPermissions()) && !can(await HC.requestPermission([{ accessType: "write", recordType }]))) {
    HC.openHealthConnectSettings(); // Android won't ask twice: send the person to the switch
    throw new UserError("Turn this on for Utopia in Health Connect, then try again");
  }
  await HC.insertRecords([connectRecord(e, HC as never) as never]);
}
async function intoKit(e: Entry) {
  const HK = driver.kit(), [, id, unit] = KINDS[e.type];
  if (!HK.isHealthDataAvailable()) throw new UserError("This device has no Apple Health");
  await HK.requestAuthorization({ toShare: [id as never] });
  if (HK.authorizationStatusFor(id as never) !== HK.AuthorizationStatus.sharingAuthorized) throw new UserError("Turn this on for Utopia in Health, then try again");
  if (e.type === "workout") {
    const kind = constant(e.kind).toLowerCase().replace(/_(\w)/g, (_, l: string) => l.toUpperCase());
    await HK.saveWorkoutSample((HK.WorkoutActivityType as unknown as Record<string, never>)[kind] ?? HK.WorkoutActivityType.other, [], e.start, e.end);
  } else if (e.type === "sleep") await HK.saveCategorySample(id as never, HK.CategoryValueSleepAnalysis.asleepUnspecified as never, e.start, e.end);
  else await HK.saveQuantitySample(id as never, unit as never, unit === "%" ? e.value / 100 : e.value, e.start, e.end);
}
export const ops = {
  healthWrite: async ({ a }: Call) => {
    const e = entryOf(a);
    if (isAndroid()) await intoConnect(e);
    else if (isIOS()) await intoKit(e);
    else throw new UserError("Only iPhone, iPad and Android phones keep health data");
    return true;
  },
};
