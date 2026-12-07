import type { ScreenFile, ServerMessage } from "./types";

/**
 * Screen files use the A2UI v1.0 `sample.json` shape: `{ name, description, messages }`,
 * where `messages` is an ordered A2UI agent→renderer message list. Message contents are
 * validated by MessageProcessor; this only checks the envelope.
 */
export function parseScreenFile(input: unknown): ScreenFile {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Screen file must be an object");
  const { name, description, messages } = input as Record<string, unknown>;
  if (typeof name !== "string" || !name) throw new Error("Screen file needs a name");
  if (typeof description !== "string") throw new Error("Screen file needs a description");
  if (!Array.isArray(messages) || messages.length === 0) throw new Error("Screen file needs a non-empty messages list");
  return { name, description, messages: messages as ServerMessage[] };
}
