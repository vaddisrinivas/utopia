// Actions that came after app.file 2.16.0. An older Utopia names what it lacks in one short sentence only when the app lists the action in `utopia.needs` (it can't run without it) or
// `utopia.wants` (it opens, and that action fails with its message); without either it answers with the name of every action it knows. test/contract-app-2-17.test.ts holds this list to the published schemas.
export const LATER_OPS = "alarmCancel alarmSet contactsExport contactsImport contactsMerge docOpen graphLayout healthWrite liveEnd liveStart liveUpdate mapRegionAdd mapRegionRemove mapRegions nfcWrite packInstall packList packRead packRemove trackRoute trackStart trackStop transcribe visionAsk".split(" ");

const later = new Set(LATER_OPS);
type App = { utopia?: { needs?: unknown; wants?: unknown } };
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** The entries ("native:alarmSet") an app file leaves out, in either spec's shape ({op: "native", name} or {native}). */
function unlisted(app: unknown): string[] {
  const used = new Set<string>(), u = (app as App | null)?.utopia, told = new Set([...list(u?.needs), ...list(u?.wants)]);
  JSON.stringify(app, (_, v) => {
    const n = v && typeof v === "object" ? (v.op === "native" ? v.name : v.native) : undefined;
    if (typeof n === "string" && later.has(n)) used.add(`native:${n}`);
    return v as unknown;
  });
  return [...used].filter((n) => !told.has(n)).sort();
}
/** What the app check says of a file that leaves some out: nothing, or one sentence. */
export const needsProblem = (app: unknown): string[] => { const n = unlisted(app); return n.length ? [`utopia.needs must list ${n.map((x) => JSON.stringify(x)).join(", ")}, so an older Utopia can say what this app lacks`] : []; };
/** Writes the missing entries into `utopia.needs`; what a generator or the app maker calls on a file it made. Returns what it added. */
export function listNeeds(app: object): string[] {
  const n = unlisted(app), u = (app as App).utopia;
  if (n.length && u) u.needs = [...list(u.needs), ...n];
  return n;
}
