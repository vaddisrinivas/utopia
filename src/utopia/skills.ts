// The assistant's skills: one operating guide per layer (user, developer, contributor, maintainer), from docs/skills via skills.gen.ts.
// The system prompt carries only the index (a line each); read_skill loads one in full when the task needs it, so tokens stay small.
import { SKILLS } from "./skills.gen";

export const LAYERS = SKILLS.map((s) => s.layer);

/** One line per skill, for the system prompt (the same text every request, so the cached prefix holds). */
export const skillIndex = () =>
  `Skills (guides by layer; the user one is in effect now): ${SKILLS.map((s) => `${s.layer}: ${s.index}`).join("; ")}. Making or fixing an app: load the developer skill first; Utopia's own code: contributor; releases and security: maintainer.`;

/** A skill's full text, or what to ask for instead. */
export const readSkill = (layer: string) => SKILLS.find((s) => s.layer === layer)?.body ?? `No skill ${layer}; use one of: ${LAYERS.join(", ")}`;
