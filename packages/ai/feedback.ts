// What the repair round tells the model: each problem with its place, what was expected and the allowed values, plus what the scripted add / edit / run actually did.
import { PERMISSIONS, FIELD_TYPES, EVERY, OPS } from "@utopia/runtime/package";

/** [matches a problem, allowed values to append]: check() names most causes already; these are the ones that did not list the choices. */
const ALLOWED: [RegExp, string, readonly string[]][] = [
  [/^unknown permission /, "allowed permissions", PERMISSIONS],
  [/has an unknown type /, "allowed field types", FIELD_TYPES],
  [/: every .* isn't known/, "allowed every", EVERY],
  [/: unknown op (?!.*use one of)/, "allowed ops", OPS],
];
/** Scripted-play notes that need a way out, not only the symptom. */
const NOTE_HINT: [RegExp, string][] = [[/no sandbox/, "write the logic with ops (add, patch, set, if) and the built-in @call functions; a script or own function cannot run here"]];
const hinted = (n: string) => { const h = NOTE_HINT.find(([re]) => re.test(n)); return h ? `${n} (${h[1]})` : n; };
const enrich = (p: string) => {
  const hit = ALLOWED.find(([re]) => re.test(p));
  return hit ? `${p} (${hit[1]}: ${hit[2].join(", ")})` : p;
};

/** `problems` from check()/lint(), `notes` the scripted-play results ("add changed no data at /items"), `fixes` what autofix already repaired (so the model does not undo it). */
export function feedback(problems: string[], notes: string[] = [], fixes: string[] = []): string {
  return [
    ...problems.slice(0, 30).map(enrich),
    ...(notes.length ? ["When the app was played with scripted add / edit / run actions:", ...notes.slice(0, 6).map((n) => `- ${hinted(n)}`)] : []),
    ...(fixes.length ? ["Already fixed for you (keep these): " + fixes.slice(0, 8).join("; ")] : []),
  ].join("\n");
}
