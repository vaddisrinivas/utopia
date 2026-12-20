import { check, lint, type UtopiaPackage } from "../../../packages/runtime/package";
import { extractJson, repairPrompt, userPrompt } from "../../../packages/ai/extract";

import { w } from "../strings/localize";
/** Everything the AI path would send, as one block to paste into any chatbot. */
export const promptText = async (idea: string, base?: UtopiaPackage) => `${(await import("../../../packages/ai/prompt")).SYSTEM}\n\n---\n\n${userPrompt(idea.trim(), base)}`;

export type Parsed = { pkg?: UtopiaPackage; errors: string[]; warnings: string[]; message?: string };

/** A pasted chatbot reply: prose and code fences around the JSON are fine. Errors block install; warnings don't. */
export function parseReply(text: string): Parsed {
  if (!text.trim()) return { errors: [], warnings: [], message: w("Paste the chatbot's reply first.") };
  let json: unknown;
  // fenced blocks first (prose around them may hold braces), then the whole reply
  const tries = [...[...text.matchAll(/```[\w-]*\n?([\s\S]*?)```/g)].map((m) => m[1]), text];
  for (const t of tries) {
    try { json = extractJson(t); break; } catch { /* try the next */ }
  }
  if (json === undefined)
    return { errors: [], warnings: [], message: !text.includes("{") ? w("No app found in that reply. Paste the whole reply, including the part in { }.") : w("The code in that reply is cut off or has a typo, so it can't be read. Ask the chatbot to send the whole file again.") };
  const errors = check(json, false, true); // a chatbot writes the runtime's own shape (the prompt teaches it); spec 2 is read too
  if (errors.length) return { errors, warnings: [] };
  const pkg = json as UtopiaPackage;
  return { pkg, errors: [], warnings: lint(pkg) };
}

/** The repair prompt for a bad reply, ready to paste back to the chatbot. */
export const fixRequest = (p: Parsed) => repairPrompt((p.errors.length ? p.errors : p.warnings).map((x) => `- ${x}`).join("\n"));
