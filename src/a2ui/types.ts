/** A2UI protocol v1.0 wire types (https://a2ui.org/specification/v1.0-a2ui/). */

export const A2UI_VERSION = "1.0" as const;
export const BASIC_CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

export type DataBinding = { "@path": string };
export type FunctionCall = { "@call": string; args?: Record<string, unknown>; catalogId?: string; returnType?: string };

/** One entry of a ComponentsList: `id`, `component`, `@`-envelope keys, then catalog props. */
export type ComponentDef = { id: string; component: string; [prop: string]: unknown };

export type ChildList = string[] | { componentId: string; path: string };

export type EventAction = { event: { name: string; userMessage?: unknown; context?: Record<string, unknown> } };
export type LocalAction = { functionCall: FunctionCall };
export type Action = EventAction | LocalAction;

export type CreateSurface = {
  surfaceId: string;
  catalogId?: string;
  sendDataModel?: boolean;
  components?: ComponentDef[];
  dataModel?: JsonObject;
  metadata?: { extensions?: Record<string, unknown> };
};
export type UpdateComponents = { surfaceId: string; components: ComponentDef[] };
export type UpdateDataModel = { surfaceId: string; path?: string; value?: Json };
export type DeleteSurface = { surfaceId: string };

export type ServerMessage = { version: typeof A2UI_VERSION } & (
  | { createSurface: CreateSurface }
  | { updateComponents: UpdateComponents }
  | { updateDataModel: UpdateDataModel }
  | { deleteSurface: DeleteSurface }
);

/** Renderer → agent `action` payload. */
export type ActionEvent = {
  name: string;
  surfaceId: string;
  sourceComponentId: string;
  timestamp: string;
  userMessage?: string;
  context: Record<string, unknown>;
};

export type ErrorCode =
  | "VALIDATION_FAILED"
  | "INTEGRITY_ERROR"
  | "EXPRESSION_ERROR"
  | "UNSUPPORTED_MESSAGE";

/** Renderer → agent `error` payload. */
export type A2uiError = { code: ErrorCode; message: string; surfaceId?: string; path?: string };

export type ClientMessage =
  | { version: typeof A2UI_VERSION; action: ActionEvent; metadata?: { dataModel?: JsonObject } }
  | { version: typeof A2UI_VERSION; error: A2uiError };

/** A screen file follows the spec's sample.json shape: a named, ordered list of A2UI messages. */
export type ScreenFile = { name: string; description: string; messages: ServerMessage[] };
