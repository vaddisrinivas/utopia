// Why a reference-eval run lost: one class per run, so each can be checked against the skill (does SKILL.md explain the field, kind or op?).
export type CauseIn = { error?: string; valid: boolean; renders: boolean; played: boolean; parts?: { screens: number; kinds: number; fields: number; ops: number } };
export const causeOf = (r: CauseIn): string =>
  r.error ? (/talk|question|simpler tool/i.test(r.error) ? "talk-not-json" : /JSON/i.test(r.error) && !/utopia|check|unknown|must/i.test(r.error) ? "invalid-json" : "check-failed")
  : !r.valid ? "check-failed" : !r.renders ? "does-not-render" : !r.played ? "action-failed"
  : r.parts && r.parts.kinds < 0.5 ? "wrong-component-kinds" : r.parts && r.parts.ops < 0.6 ? "missing-ops" : r.parts && r.parts.fields < 0.5 ? "missing-fields" : r.parts && r.parts.screens < 0.5 ? "screen-count" : "low-similarity";
