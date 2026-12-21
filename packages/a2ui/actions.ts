import { evaluate, toDisplayString, tryEvaluate, type EvalContext } from "./expressions";
import type { ValidationResult } from "./functions";
import type { SurfaceState } from "./processor";
import { A2UI_VERSION, type ActionEvent, type JsonObject } from "./types";

export type ActionMessage = { version: typeof A2UI_VERSION; action: ActionEvent; metadata?: { dataModel?: JsonObject } };

const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Evaluate `@checks`; returns failing results (empty = valid). Boolean conditions are coerced per spec. */
export function failingChecks(checks: unknown, ctx: EvalContext): ValidationResult[] {
  if (!Array.isArray(checks)) return [];
  const failures: ValidationResult[] = [];
  for (const rule of checks) {
    if (!isPlainObject(rule)) continue;
    const fallback = typeof rule.message === "string" ? rule.message : undefined;
    const result = tryEvaluate(rule.condition, ctx);
    if (isPlainObject(result) && typeof result.valid === "boolean") {
      if (!result.valid) failures.push({ severity: "error", ...result, message: (result.message as string | undefined) ?? fallback } as ValidationResult);
    } else if (result !== true) failures.push({ valid: false, message: fallback, severity: "error" });
  }
  return failures;
}

export type ActionResult = { kind: "event"; message: ActionMessage } | { kind: "local"; value: unknown };

/**
 * Resolve a component `action` at the moment of the user gesture.
 * - `event` actions become a renderer→agent `action` message (context bindings resolved now).
 * - `functionCall` actions run locally with user activation (e.g. openUrl).
 */
export function resolveAction(
  action: unknown,
  source: { surface: SurfaceState; componentId: string },
  ctx: EvalContext,
  now: () => Date = () => new Date(),
): ActionResult {
  if (!isPlainObject(action)) throw new Error("Invalid action");
  if (isPlainObject(action.functionCall)) {
    return { kind: "local", value: evaluate(action.functionCall, { ...ctx, userActivation: true }) };
  }
  const event = action.event;
  if (!isPlainObject(event) || typeof event.name !== "string") throw new Error("Action needs event.name or functionCall");
  const context = isPlainObject(event.context) ? (evaluate(event.context, ctx) as Record<string, unknown>) : {};
  const message: ActionMessage = {
    version: A2UI_VERSION,
    action: {
      name: event.name,
      surfaceId: source.surface.id,
      sourceComponentId: source.componentId,
      timestamp: now().toISOString(),
      context,
      ...(event.userMessage !== undefined ? { userMessage: toDisplayString(evaluate(event.userMessage, ctx)) } : {}),
    },
  };
  if (source.surface.sendDataModel) message.metadata = { dataModel: source.surface.data };
  return { kind: "event", message };
}
