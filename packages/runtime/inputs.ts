// What a formula reads, so that typing in a field works out only the formulas that read it (AppRuntime.show). Too much is harmless
// (it is worked out again), too little shows an old value: every word of a template counts, and an app's own functions count whole.
import { parsePointer } from "@utopia/a2ui";

const WHOLE = /"(recordErrors|fieldError|isValid|drafts|deleteImpact)"|(recordErrors|fieldError|isValid|drafts|deleteImpact)\(/; // these read the model's lists by name

/** The places in the data a formula reads, or null when that can't be told from its text. */
export function inputsOf(formula: unknown, functions: Record<string, unknown> = {}): string[][] | null {
  let text = JSON.stringify(formula) ?? "";
  if (Object.keys(functions).some((name) => text.includes(name))) text += JSON.stringify(functions);
  if (WHOLE.test(text)) return null;
  const paths = new Set([...text.matchAll(/"@path":"([^"]+)"/g)].map((m) => m[1]));
  for (const [s] of text.matchAll(/"(?:[^"\\]|\\.)*\$\{(?:[^"\\]|\\.)*"/g)) for (const [word] of s.matchAll(/[^\s{}(),:"'\\]+/g)) paths.add(word);
  return [...paths].flatMap((p) => { const seg = parsePointer(p.startsWith("/") ? p : `/${p}`); return seg?.length ? [seg] : []; });
}
