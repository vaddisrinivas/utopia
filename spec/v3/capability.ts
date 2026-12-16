// ADR 0065: one action engine. Types only; the runtime (L06) implements `run`.
import { z } from "zod";

export type Effect = "read" | "write" | "network" | "device" | "spend";
export type CallerKind = "app" | "flow" | "ai" | "mcp" | "link" | "guest" | "session" | "job" | "device";
/** Who asks. A grant to one kind is no grant to another. */
export type Caller = { kind: CallerKind; id: string; workspace?: string };

/** capability.descriptor (ADR 0041): MCP Tool plus output, perm, effects. */
export type Descriptor = {
  name: string; // `<owner>.<name>`
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>; // JSON Schema
  outputSchema?: Record<string, unknown>;
  perm: string | null;
  effects: Effect[];
  annotations?: { readOnly?: boolean; destructive?: boolean; idempotent?: boolean; openWorld?: boolean };
};

/** Result: plain words in `text`; developer detail only in `debug` (ADR 0064). */
export type Result<T = unknown> = { ok: true; value: T; text?: string } | { ok: false; code: ErrorCode; text: string; debug?: string };
export type ErrorCode = "invalid" | "denied" | "unknown" | "consent" | "limit" | "failed";

/** The one door. Runtime does validate -> route -> run. */
export type Run = <T = unknown>(capability: string, args: unknown, caller: Caller) => Promise<Result<T>>;

export type Handler<A extends z.ZodType = z.ZodType> = {
  descriptor: Omit<Descriptor, "inputSchema">;
  args: A;
  run: (args: z.infer<A>, caller: Caller) => Promise<unknown> | unknown;
};
/** Route: where a capability runs (this device, a runner, a remote). */
export type Router = (capability: string, caller: Caller) => Handler | undefined;

const Id = z.string().regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/);
const Scope = { app: Id, workspace: z.string().optional() };
const Where = z.record(z.string(), z.unknown());

export const DataRead = z.object({ ...Scope, collection: z.string(), id: z.string() });
export const DataWrite = z.object({ ...Scope, collection: z.string(), id: z.string().optional(), value: z.record(z.string(), z.unknown()) });
export const DataDelete = z.object({ ...Scope, collection: z.string(), id: z.string() });
export const DataQuery = z.object({
  ...Scope,
  collection: z.string(),
  where: Where.optional(),
  orderBy: z.array(z.object({ field: z.string(), dir: z.enum(["asc", "desc"]).default("asc") })).optional(),
  limit: z.number().int().positive().max(10_000).optional(),
  cursor: z.string().optional(),
});
export const DataAggregate = z.object({
  ...Scope,
  collection: z.string(),
  where: Where.optional(),
  op: z.enum(["count", "sum", "avg", "min", "max"]),
  field: z.string().optional(),
  groupBy: z.string().optional(),
});
export const FileRead = z.object({ ...Scope, ref: z.string(), range: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional() });
export const ConfigRead = z.object({ ...Scope, key: z.string().optional() });
export const ConfigWrite = z.object({ ...Scope, key: z.string(), value: z.unknown() });
/** Tool ops (assistant/MCP tools) route the same way: args = the tool's own input. */
export const ToolCall = z.object({ tool: Id, input: z.record(z.string(), z.unknown()) });

/** Built-in capability names -> their args schema. */
export const CORE_CAPABILITIES = {
  "data.read": DataRead,
  "data.write": DataWrite,
  "data.delete": DataDelete,
  "data.query": DataQuery,
  "data.aggregate": DataAggregate,
  "file.read": FileRead,
  "config.read": ConfigRead,
  "config.write": ConfigWrite,
  "tool.call": ToolCall,
} as const;
export type CoreCapability = keyof typeof CORE_CAPABILITIES;
