// A recording that is still going. The field it goes into reads "recording" on screen, but what the field held stays the app's data until the
// new sound is there: a save, a closed screen or a killed app never leaves only that word.
import { getAt, setAt, type JsonObject } from "@utopia/a2ui";
import type { Op } from "./package";

export const ON = "recording";
type Tape = { seg: string[]; was: unknown; args: unknown; ending?: Promise<void> };
/** By app: outlives its screen, as the recording does. */
export const tapes = new Map<string, Tape>();

/** The data to keep: the field as it was before the recording started. */
export const settled = (data: JsonObject, tape: Tape | undefined): JsonObject =>
  tape && getAt(data, tape.seg) === ON ? (setAt(data, tape.seg, (tape.was ?? null) as never) as JsonObject) : data;

/** These steps as text, with those of every action they call. */
function reach(ops: unknown, actions: Record<string, unknown>, seen = new Set<string>()): string {
  const text = JSON.stringify(ops) ?? "";
  return [text, ...[...text.matchAll(/"call":"([^"]+)"/g)].filter(([, name]) => !seen.has(name)).map(([, name]) => reach(actions[name], actions, seen.add(name)))].join("\n");
}
/** Whether these steps use the field at `seg` or a part of the data that holds it, and don't tap the recorder themselves (that tap ends it). */
export function takes(ops: Op[], seg: string[], actions: Record<string, unknown> = {}): boolean {
  const text = reach(ops, actions), at = seg.map((_, i) => `/${seg.slice(0, i + 1).join("/")}`);
  return !text.includes('"native":"record"') && (at.some((p) => text.includes(`"${p}"`) || text.includes(`{${p}}`)) || text.includes(`${at[at.length - 1]}/`));
}
