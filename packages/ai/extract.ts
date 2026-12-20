// Small prompt helpers split from prompt.ts so the entry chunk does not pull the 25 KB SYSTEM text.

/** Rules every edit request carries (the whole-file path). One definition; userPrompt appends it. */
export const EDIT_RULES = "Edit rules: change only what was asked; every list, action, screen, relation, rule, state machine, schedule and share that is not mentioned stays exactly as it is. " +
  "When the person says something does not work, find the action or screen behind it and fix its ops (a button must write data: add, patch or set at the list's path). " +
  "A new field goes in the list, the add form, the edit form and the rows that show it. A new rule goes in the model (required, unique, checks, states, relations), not only in text.";
export const userPrompt = (description: string, base?: unknown) =>
  base
    ? `Here is an existing Utopia app:\n${JSON.stringify(base)}\n\nChange it: ${description}\nKeep its utopia.id. ${EDIT_RULES}\nReply with the full updated JSON only.`
    : `Build this app: ${description}`;

export const repairPrompt = (problems: string) => `That file failed validation:\n${problems}\nFix every problem. Reply with the full corrected JSON only.`;

/** Index of the brace that closes the object opened at `start` (strings and escapes respected), or undefined when it never closes. */
function firstObjectEnd(text: string, start: number): number | undefined {
  let depth = 0, inStr = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; }
    else if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  return undefined;
}
/** Pull the JSON object out of a model reply (tolerates code fences or stray prose). */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  if (start < 0 || text.lastIndexOf("}") < start) throw new Error("No JSON in reply");
  const first = firstObjectEnd(text, start); // a reply with a second object or prose containing braces after the app still parses the app
  const body = text.slice(start, (first ?? text.lastIndexOf("}")) + 1);
  try { return JSON.parse(body); } catch (e) {
    const at = Number(/position (\d+)/.exec((e as Error).message)?.[1]); // name the text around the break: a repair round fixes that spot instead of re-typing the file
    throw Number.isFinite(at) ? new Error(`${(e as Error).message}; near: ${JSON.stringify(body.slice(Math.max(0, at - 80), at + 40))}`) : e;
  }
}
