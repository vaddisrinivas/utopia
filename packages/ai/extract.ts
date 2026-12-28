// Small prompt helpers split from prompt.ts so the entry chunk does not pull the 25 KB SYSTEM text.
import { objectAt } from "@utopia/util/json";

/** Rules every edit request carries (the whole-file path). One definition; userPrompt appends it. */
export const EDIT_RULES = "Edit rules: change only what was asked; every list, action, screen, relation, rule, state machine, schedule and share that is not mentioned stays exactly as it is. " +
  "When the person says something does not work, find the action or screen behind it and fix its ops (a button must write data: add, patch or set at the list's path). " +
  "A new field goes in the list, the add form, the edit form and the rows that show it. A new rule goes in the model (required, unique, checks, states, relations), not only in text.";
export const userPrompt = (description: string, base?: unknown) =>
  base
    ? `Here is an existing Utopia app:\n${JSON.stringify(base)}\n\nChange it: ${description}\nKeep its utopia.id. ${EDIT_RULES}\nReply with the full updated JSON only.`
    : `Build this app: ${description}`;

export const repairPrompt = (problems: string) => `That file failed validation:\n${problems}\nFix every problem. Reply with the full corrected JSON only.`;

/** Pull the JSON object out of a model reply (tolerates code fences or stray prose). */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  if (start < 0 || text.lastIndexOf("}") < start) throw new Error("No JSON in reply");
  const whole = objectAt(text, start); // a reply with a second object or prose containing braces after the app still parses the app
  const body = whole || text.slice(start, text.lastIndexOf("}") + 1);
  try { return JSON.parse(body); } catch (e) {
    const at = Number(/position (\d+)/.exec((e as Error).message)?.[1]); // name the text around the break: a repair round fixes that spot instead of re-typing the file
    throw Number.isFinite(at) ? new Error(`${(e as Error).message}; near: ${JSON.stringify(body.slice(Math.max(0, at - 80), at + 40))}`) : e;
  }
}
