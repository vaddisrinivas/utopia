import { z } from "zod";
import { getAt, isUnsafeKey, parsePointer, setAt } from "./pointer";
import type { CatalogSpec } from "./catalog";
import {
  A2UI_VERSION,
  type A2uiError,
  type ComponentDef,
  type Json,
  type JsonObject,
  type ServerMessage,
} from "./types";

/** Immutable snapshot of one surface. A new object is produced on every change. */
export type SurfaceState = Readonly<{
  id: string;
  catalogId?: string;
  sendDataModel: boolean;
  components: Readonly<Record<string, ComponentDef>>;
  data: JsonObject;
  revision: number;
}>;

export type ProcessorLimits = { messagesPerBatch: number; componentsPerSurface: number; surfaces: number };
const DEFAULT_LIMITS: ProcessorLimits = { messagesPerBatch: 500, componentsPerSurface: 2000, surfaces: 64 };

/** UAX #31 identifier, as required for component ids by the v1.0 spec. */
const IDENTIFIER = /^[\p{XID_Start}_][\p{XID_Continue}]*$/u;
const ENVELOPE_KEYS = new Set(["@catalogId", "@accessibility", "@metadata", "@checks"]);
const VALUE_DIRECTIVES = new Set(["@path", "@call"]);
const MESSAGE_KEYS = ["createSurface", "updateComponents", "updateDataModel", "deleteSurface"] as const;
const UNSUPPORTED_KEYS = ["callRendererFunction", "agentFunctionResponse"];

class RejectError extends Error {
  constructor(readonly error: A2uiError) {
    super(error.message);
  }
}
const reject = (message: string, path: string, surfaceId?: string, code: A2uiError["code"] = "VALIDATION_FAILED"): never => {
  throw new RejectError({ code, message, path, surfaceId });
};

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** The envelope of a message and of a component, as zod 4 schemas (ADR 0058): the first issue becomes our own error, with our code and path. */
const SURFACE_ID = "surfaceId must be a non-empty string";
const Body = z.looseObject({ surfaceId: z.string(SURFACE_ID).min(1, SURFACE_ID).max(256, SURFACE_ID) }, "Message body must be an object");
const Message = z.looseObject({ version: z.literal(A2UI_VERSION, { error: (i) => `Unsupported version ${String(i.input)}; expected "${A2UI_VERSION}"` }) }, "Message must be an object").superRefine((m, ctx) => {
  const unsupported = UNSUPPORTED_KEYS.find((k) => k in m), kinds = MESSAGE_KEYS.filter((k) => k in m), body = kinds.length === 1 ? Body.safeParse(m[kinds[0]]) : null;
  if (unsupported) ctx.addIssue({ code: "custom", message: `${unsupported} is not supported by this renderer yet`, path: [unsupported], params: { code: "UNSUPPORTED_MESSAGE" } });
  else if (!body) ctx.addIssue({ code: "custom", message: "Message must contain exactly one message type" });
  else if (!body.success) ctx.addIssue({ code: "custom", message: body.error.issues[0].message, path: [kinds[0], ...body.error.issues[0].path.map(String)] });
});
const badId = { error: (i: { input?: unknown }) => `Invalid component id ${JSON.stringify(i.input)}` };
const Component = z.looseObject({
  id: z.string(badId).regex(IDENTIFIER, badId).refine((id) => !isUnsafeKey(id), badId),
  component: z.string("component type is required").refine((c) => c !== "Surface", "Surface is reserved"),
}, "Component must be an object").superRefine((raw, ctx) => {
  for (const key of Object.keys(raw)) {
    if (isUnsafeKey(key)) return ctx.addIssue({ code: "custom", message: `Forbidden key "${key}"` });
    if (key.startsWith("@") && !key.startsWith("@@") && !ENVELOPE_KEYS.has(key)) return ctx.addIssue({ code: "custom", message: `Unknown envelope key "${key}"`, path: [key] });
  }
});
/** Parses with a schema; a failure is rejected as the first issue, at `path` plus the issue's own. */
const parse = <T>(schema: z.ZodType<T>, value: unknown, path: string, surfaceId?: string): T => {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const i = r.error.issues[0] as (typeof r.error.issues)[number] & { params?: { code?: A2uiError["code"] } };
  return reject(i.message, path + i.path.map((p) => `/${String(p)}`).join(""), surfaceId, i.params?.code);
};

/** Reject prototype-polluting keys and unknown single-`@` directives anywhere in a value tree. */
function checkValueTree(value: unknown, path: string, surfaceId: string, depth = 0): void {
  if (depth > 32) reject("Value nesting too deep", path, surfaceId);
  if (!value || typeof value !== "object" || clean.has(value)) return;
  checkTree(value, path, surfaceId, depth);
  clean.add(value);
}
/** Trees that passed: an app's data is pushed whole on every change but mostly the same rows (setAt shares them), so a 100,000-row list is checked once, not on every edit. */
const clean = new WeakSet<object>();
function checkTree(value: object, path: string, surfaceId: string, depth: number): void {
  if (Array.isArray(value)) return value.forEach((v, i) => checkValueTree(v, `${path}/${i}`, surfaceId, depth + 1));
  if (!isPlainObject(value)) return;
  for (const [key, child] of Object.entries(value)) {
    if (isUnsafeKey(key)) reject(`Forbidden key "${key}"`, path, surfaceId);
    if (/^@([^@]|$)/.test(key) && !VALUE_DIRECTIVES.has(key)) reject(`Unknown directive "${key}"`, `${path}/${key}`, surfaceId);
    checkValueTree(child, `${path}/${key}`, surfaceId, depth + 1);
  }
}

/**
 * Applies agent→renderer A2UI v1.0 messages to surface state.
 * Each message is validated and applied atomically; invalid messages are dropped and reported via onError.
 */
export class MessageProcessor {
  private surfaces = new Map<string, SurfaceState>();
  private listeners = new Set<() => void>();
  private catalogs: Map<string, CatalogSpec>;
  private limits: ProcessorLimits;
  private onError?: (error: A2uiError) => void;

  constructor(options: { catalogs: CatalogSpec[]; onError?: (error: A2uiError) => void; limits?: Partial<ProcessorLimits> }) {
    this.catalogs = new Map(options.catalogs.map((c) => [c.id, c]));
    this.onError = options.onError;
    this.limits = { ...DEFAULT_LIMITS, ...options.limits };
  }

  getSurface(id: string): SurfaceState | undefined {
    return this.surfaces.get(id);
  }

  surfaceIds(): string[] {
    return [...this.surfaces.keys()];
  }

  catalog(id: string | undefined): CatalogSpec | undefined {
    return id ? this.catalogs.get(id) : undefined;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Process one message or a list of messages. Returns the errors produced (also sent to onError). */
  process(input: unknown): A2uiError[] {
    const list = Array.isArray(input) ? input : [input];
    const errors: A2uiError[] = [];
    if (list.length > this.limits.messagesPerBatch) {
      errors.push({ code: "VALIDATION_FAILED", message: "Too many messages in one batch", path: "/" });
    } else {
      list.forEach((message, index) => {
        try {
          this.apply(message, `/${index}`);
        } catch (cause) {
          if (!(cause instanceof RejectError)) throw cause;
          errors.push(cause.error);
        }
      });
    }
    errors.forEach((e) => this.onError?.(e));
    if (errors.length < list.length) this.emit();
    return errors;
  }

  /** Local two-way binding write from an input component (does not notify the agent). */
  setData(surfaceId: string, pointer: string, value: unknown): boolean {
    const surface = this.surfaces.get(surfaceId);
    const segments = parsePointer(pointer);
    if (!surface || !segments || segments.length === 0) return false;
    if (Object.is(getAt(surface.data, segments), value)) return true;
    let data: JsonObject;
    try { data = setAt(surface.data, segments, value); } catch { return false; } // the data holds a list where a field was meant to be
    this.put({ ...surface, data, revision: surface.revision + 1 });
    this.emit();
    return true;
  }

  /** The app's own data, whole. Never refused: a screen left on older data would be saved over what the app holds. Nothing in it is evaluated, so a key is only a name. */
  setAll(surfaceId: string, data: JsonObject) {
    const surface = this.surfaces.get(surfaceId);
    if (!surface) return;
    this.put({ ...surface, data, revision: surface.revision + 1 });
    this.emit();
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }

  private put(surface: SurfaceState) {
    this.surfaces.set(surface.id, surface);
  }

  private apply(message: unknown, path: string) {
    const env = parse(Message, message, path), kind = MESSAGE_KEYS.find((k) => k in env)!, at = `${path}/${kind}`, surfaceId = (env[kind] as { surfaceId: string }).surfaceId;

    const m = env as unknown as ServerMessage;
    if ("createSurface" in m) return this.create(m.createSurface, at);
    const existing = this.surfaces.get(surfaceId);
    if ("deleteSurface" in m) {
      if (!existing) return reject(`Unknown surface ${surfaceId}`, at, surfaceId, "INTEGRITY_ERROR");
      this.surfaces.delete(surfaceId);
      return;
    }
    if (!existing) return reject(`Unknown surface ${surfaceId}`, at, surfaceId, "INTEGRITY_ERROR");
    if ("updateComponents" in m) {
      if (!Array.isArray(m.updateComponents.components)) return reject("components must be an array", `${at}/components`, surfaceId);
      return this.put(this.withComponents(existing, m.updateComponents.components, `${at}/components`));
    }
    const { path: pointer = "/", value } = m.updateDataModel;
    if (!("value" in m.updateDataModel)) return reject("value is required", at, surfaceId);
    const segments = parsePointer(pointer);
    if (!segments) return reject(`Invalid or unsafe path "${pointer}"`, `${at}/path`, surfaceId);
    checkValueTree(value, `${at}/value`, surfaceId);
    if (segments.length === 0 && value !== null && !isPlainObject(value)) return reject("Root data model must be an object", `${at}/value`, surfaceId);
    let data: JsonObject;
    try {
      data = setAt(existing.data, segments, value as Json);
    } catch (cause) {
      return reject((cause as Error).message, `${at}/path`, surfaceId);
    }
    this.put({ ...existing, data, revision: existing.revision + 1 });
  }

  private create(body: Record<string, unknown>, at: string) {
    const surfaceId = body.surfaceId as string;
    if (this.surfaces.has(surfaceId)) return reject(`Surface ${surfaceId} already exists`, at, surfaceId, "INTEGRITY_ERROR");
    if (this.surfaces.size >= this.limits.surfaces) return reject("Surface limit reached", at, surfaceId);
    if ("theme" in body) return reject("theme is not allowed in v1.0 createSurface", `${at}/theme`, surfaceId);
    const catalogId = body.catalogId;
    if (catalogId !== undefined && (typeof catalogId !== "string" || !this.catalogs.has(catalogId)))
      return reject(`Unsupported catalog ${String(catalogId)}`, `${at}/catalogId`, surfaceId);
    const dataModel = body.dataModel ?? {};
    if (!isPlainObject(dataModel)) return reject("dataModel must be an object", `${at}/dataModel`, surfaceId);
    checkValueTree(dataModel, `${at}/dataModel`, surfaceId);
    // Spec: dataModel is applied before components, so first resolution sees initial data.
    let surface: SurfaceState = {
      id: surfaceId,
      catalogId: catalogId as string | undefined,
      sendDataModel: body.sendDataModel === true,
      components: Object.create(null),
      data: dataModel as JsonObject,
      revision: 1,
    };
    if (body.components !== undefined) {
      if (!Array.isArray(body.components)) return reject("components must be an array", `${at}/components`, surfaceId);
      surface = this.withComponents(surface, body.components, `${at}/components`);
    }
    this.put(surface);
  }

  private withComponents(surface: SurfaceState, components: unknown[], at: string): SurfaceState {
    const next: Record<string, ComponentDef> = Object.assign(Object.create(null), surface.components);
    components.forEach((item, i) => {
      const path = `${at}/${i}`, raw = parse(Component, item, path, surface.id), id = raw.id as string, component = raw.component as string;
      const catalogId = (raw["@catalogId"] as string | undefined) ?? surface.catalogId;
      const catalog = this.catalog(catalogId);
      if (!catalog) return reject(`No catalog resolves component ${id}`, path, surface.id);
      if (!catalog.components.has(component)) return reject(`Component type ${component} is not in catalog ${catalog.id}`, `${path}/component`, surface.id);
      for (const key of Object.keys(raw)) if (key !== "id" && key !== "component") checkValueTree(raw[key], `${path}/${key}`, surface.id);
      next[id] = raw as ComponentDef;
    });
    if (Object.keys(next).length > this.limits.componentsPerSurface) reject("Component limit reached", at, surface.id);
    return { ...surface, components: next, revision: surface.revision + 1 };
  }
}
