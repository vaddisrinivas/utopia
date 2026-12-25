// The editor page's messages to the app, as one schema (the app parses with it; the page, packages/editor/web.tsx, only sends these shapes). Kept out of protocol.ts so zod stays out of the editor bundle.
import { z } from "zod";

export const EditorToApp = z.discriminatedUnion("t", [
  z.object({ v: z.literal(1), t: z.literal("ready") }),
  z.object({ v: z.literal(1), t: z.literal("change"), blocks: z.array(z.looseObject({ id: z.string(), type: z.string() })) }),
  z.object({ v: z.literal(1), t: z.literal("open"), id: z.string() }),
  z.object({ v: z.literal(1), t: z.literal("edge"), dir: z.enum(["prev", "next"]) }),
  z.object({ v: z.literal(1), t: z.literal("split"), blocks: z.array(z.looseObject({ id: z.string(), type: z.string() })) }),
  z.object({ v: z.literal(1), t: z.literal("undo") }),
  z.object({ v: z.literal(1), t: z.literal("height"), px: z.number().finite().nonnegative() }),
  z.object({ v: z.literal(1), t: z.literal("caret"), on: z.boolean() }),
]);
export type EditorToApp = z.infer<typeof EditorToApp>;
