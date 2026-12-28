import { Component, createContext, useCallback, useContext, useMemo, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { Text } from "react-native";
import {
  ROOT_SCOPE,
  failingChecks,
  getAt,
  resolveAction,
  resolvePath,
  toBoolean,
  toDisplayString,
  toPointer,
  tryEvaluate,
  type A2uiError,
  type ActionMessage,
  type ComponentDef,
  type EvalContext,
  type Host,
  type MessageProcessor,
  type Scope,
  type SurfaceState,
  type ValidationResult,
} from "@utopia/a2ui";
import { theme } from "@utopia/theme/theme";
import { w } from "./host";

const MAX_DEPTH = 32;
const SELF_ALIGN_SKIP = new Set(["Row", "Column", "List"]); // on a container `align` places its children; as alignSelf it also shrank the container to its content and centred it in its parent
const MAX_TEMPLATE_ITEMS = 500;

/** Per-node API handed to catalog components. Everything is resolved in the node's data scope. */
export type NodeApi = {
  surfaceId: string;
  componentId: string;
  resolve(value: unknown, row?: { path: unknown; index: number }): unknown;
  string(value: unknown, row?: { path: unknown; index: number }): string;
  number(value: unknown): number | undefined;
  bool(value: unknown, row?: { path: unknown; index: number }): boolean;
  child(id: unknown): ReactNode;
  /** The component type of a component id on this surface (Button, Text…): what a row of them is. */
  kind(id: unknown): string | undefined;
  /** The component definition of a child id (as written in the app), to lay a screen out by what its parts are. */
  def(id: unknown): ComponentDef | undefined;
  children(list: unknown): ReactNode[];
  /** A template's rows (`{componentId, path}`), each rendered only when asked: for a virtual list. Null for a list of child ids. */
  rows(list: unknown): { length: number; row(index: number): ReactNode } | null;
  /** Two-way binding write: updates the local data model when `binding` is `{"@path"}`. */
  write(binding: unknown, value: unknown): void;
  /** `row` runs the action in one item's scope of a bound list (`data` path + index), so its context can read that item. */
  dispatch(action: unknown, row?: { path: unknown; index: number }, extra?: Record<string, unknown>): void;
  failures(): ValidationResult[];
  /** Layout style from the envelope: `weight` inside Row/Column, `width` in points. */
  style?: { flex?: number; width?: number };
  /** Accessibility props mapped from `@accessibility`. */
  a11y: Record<string, unknown>;
};

type NodeProps = { def: ComponentDef; node: NodeApi };
export type ComponentRenderer = (props: NodeProps) => ReactElement | null;
export type RendererCatalog = Readonly<{ id: string; components: Readonly<Record<string, ComponentRenderer>> }>;

type ActionHandler = (message: ActionMessage, surface: SurfaceState) => void;

type SurfaceCtx = {
  surface: SurfaceState;
  processor: MessageProcessor;
  catalogs: ReadonlyMap<string, RendererCatalog>;
  onAction?: ActionHandler;
  onError?: (error: A2uiError) => void;
  host?: Host;
  locale?: string;
};
const SurfaceContext = createContext<SurfaceCtx | null>(null);
/** True inside a Row that stacked (`stackBelow`): its weighted children grow but never shrink below their content, as a column of unknown height has no room to share. */
export const StackedRow = createContext(false);

export type A2uiSurfaceProps = {
  processor: MessageProcessor;
  surfaceId: string;
  catalogs: readonly RendererCatalog[];
  onAction?: ActionHandler;
  onError?: (error: A2uiError) => void;
  host?: Host;
  locale?: string;
};

/** Renders one A2UI surface. Re-renders whenever the processor publishes a change. */
export function A2uiSurface({ processor, surfaceId, catalogs, onAction, onError, host, locale }: A2uiSurfaceProps) {
  const subscribe = useCallback((l: () => void) => processor.subscribe(l), [processor]);
  const surface = useSyncExternalStore(subscribe, () => processor.getSurface(surfaceId), () => processor.getSurface(surfaceId));
  const catalogMap = useMemo(() => new Map(catalogs.map((c) => [c.id, c])), [catalogs]);
  const value = useMemo(
    () => (surface ? { surface, processor, catalogs: catalogMap, onAction, onError, host, locale } : null),
    [surface, processor, catalogMap, onAction, onError, host, locale],
  );
  // Spec: nothing is visible until a component with id "root" exists.
  if (!value || !surface?.components.root) return null;
  return (
    <SurfaceContext.Provider value={value}>
      <Node id="root" scope={ROOT_SCOPE} ancestors={[]} parentType="Surface" />
    </SurfaceContext.Provider>
  );
}

/** One part that can't draw what the data holds says so in its own place: the rest of the screen, and what can put it right, stay. It is tried again at the next change. */
class Part extends Component<{ at: SurfaceState; failed: (e: Error) => void; children: ReactElement }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch(e: Error) { this.props.failed(e); }
  componentDidUpdate(was: { at: SurfaceState }) { if (this.state.bad && was.at !== this.props.at) this.setState({ bad: false }); }
  render() { return this.state.bad ? <Text style={{ color: theme.color.muted, fontSize: theme.size.sm }}>{w("This widget can't be shown")}</Text> : this.props.children; }
}

type NodeInput = { id: string; scope: Scope; ancestors: readonly string[]; parentType: string };

function Node({ id, scope, ancestors, parentType }: NodeInput): ReactElement | null {
  const ctx = useContext(SurfaceContext), stackedRow = useContext(StackedRow);
  if (!ctx) return null;
  const { surface, processor } = ctx;
  const def = surface.components[id];
  // Missing references render nothing (progressive rendering); cycles and runaway depth are cut.
  if (!def || ancestors.includes(id) || ancestors.length >= MAX_DEPTH) return null;
  const catalogId = (def["@catalogId"] as string | undefined) ?? surface.catalogId;
  const Renderer = catalogId ? ctx.catalogs.get(catalogId)?.components[def.component] : undefined;
  if (!Renderer) {
    return <Text style={{ color: theme.color.muted, fontSize: theme.size.sm }}>{`${def.component}: needs a newer Utopia`}</Text>; // an optional feature this build lacks (utopia.wants): a small note, not a failed app
  }
  const evalCtx: EvalContext = {
    data: surface.data,
    scope,
    functions: processor.catalog(catalogId)?.functions ?? {},
    host: ctx.host,
    locale: ctx.locale,
  };
  const chain = [...ancestors, id];
  const inRow = (row?: { path: unknown; index: number }): EvalContext => { const at = typeof (row?.path as { "@path"?: unknown } | undefined)?.["@path"] === "string" ? resolvePath((row!.path as { "@path": string })["@path"], scope.base) : undefined; return at ? { ...evalCtx, scope: { base: [...at, String(row!.index)], index: row!.index, parent: scope } } : evalCtx; };
  const resolve = (v: unknown, row?: { path: unknown; index: number }) => tryEvaluate(v, inRow(row));
  const renderChild = (childId: unknown, childScope: Scope = scope, key?: string | number) =>
    typeof childId === "string" ? (
      <Node key={key ?? childId} id={childId} scope={childScope} ancestors={chain} parentType={def.component} />
    ) : null;

  const node: NodeApi = {
    surfaceId: surface.id,
    componentId: id,
    resolve,
    string: (v, row) => toDisplayString(resolve(v, row)),
    number: (v) => {
      const n = Number(resolve(v));
      return v === undefined || Number.isNaN(n) ? undefined : n;
    },
    bool: (v, row) => toBoolean(resolve(v, row)),
    child: (childId) => renderChild(childId),
    kind: (childId) => (typeof childId === "string" ? surface.components[childId]?.component : undefined),
    def: (childId) => (typeof childId === "string" ? surface.components[childId] : undefined),
    children(list) {
      if (Array.isArray(list)) return list.map((c, i) => renderChild(c, scope, typeof c === "string" ? c : i));
      const t = node.rows(list);
      return t ? [...Array.from({ length: Math.min(t.length, MAX_TEMPLATE_ITEMS) }, (_, i) => t.row(i)), t.length > MAX_TEMPLATE_ITEMS && <Text key="more" style={{ color: theme.color.muted, fontSize: theme.size.sm }}>{`${MAX_TEMPLATE_ITEMS} / ${t.length.toLocaleString(evalCtx.locale)}`}</Text>].filter(Boolean) : [];
    },
    rows(list) {
      if (!list || typeof list !== "object" || Array.isArray(list)) return null;
      const { componentId, path } = list as { componentId?: unknown; path?: unknown };
      if (typeof componentId !== "string" || typeof path !== "string") return null;
      const base = resolvePath(path, scope.base);
      const items = base ? getAt(surface.data, base) : undefined;
      if (!base || !Array.isArray(items)) return { length: 0, row: () => null };
      const ids = items.map((r: unknown) => (r as { id?: unknown } | null)?.id), own = ids.every((v) => typeof v === "string" || typeof v === "number") && new Set(ids.map(String)).size === ids.length; // a row is known by its id: one taken away never leaves what was open or half typed in it to the next row
      return { length: items.length, row: (index) => renderChild(componentId, { base: [...base, String(index)], index, parent: scope }, `${componentId}:${own ? ids[index] : index}`) };
    },
    write(binding, value) {
      if (!binding || typeof binding !== "object" || typeof (binding as Record<string, unknown>)["@path"] !== "string") return;
      const segments = resolvePath((binding as Record<string, string>)["@path"], scope.base);
      if (segments) processor.setData(surface.id, toPointer(segments), value);
    },
    dispatch(action, row, extra) {
      try {
        const local = (action as { local?: { set: string; to: unknown }[] } | undefined)?.local;
        if (Array.isArray(local)) { // local ops (ADR 0079): `{local: [{set: "/path", to: expr}]}` write this surface's data in order, each seeing the last; `/$value` is what the control passed (a typed word, a clicked column)
          for (const op of local) {
            const fresh = processor.getSurface(surface.id) ?? surface, base = inRow(row), at = resolvePath(op.set, base.scope.base);
            if (at) processor.setData(surface.id, toPointer(at), tryEvaluate(op.to, { ...base, data: { ...(fresh.data as object), $value: extra?.value } }));
          }
          return;
        }
        const now = processor.getSurface(surface.id) ?? surface, result = resolveAction(action, { surface: now, componentId: id }, { ...inRow(row), data: now.data }); // as it is now: a control may have written just before
        if (result.kind === "event") ctx.onAction?.(extra ? { ...result.message, action: { ...result.message.action, context: { ...result.message.action.context, ...extra } } } : result.message, surface); // `extra`: values the component itself worked out (a drop's target)
      } catch (cause) {
        ctx.onError?.({ code: "EXPRESSION_ERROR", message: (cause as Error).message, surfaceId: surface.id, path: `/components/${id}/action` });
      }
    },
    failures: () => failingChecks(def["@checks"], evalCtx),
    style: {
      ...((parentType === "Row" || parentType === "Column") && typeof def.weight === "number" && (parentType === "Row" && stackedRow ? { flexGrow: def.weight, flexShrink: 0 } : { flex: def.weight })),
      ...(parentType === "Row" && typeof def.weight === "number" && { minWidth: 0 }), // a weighted child shrinks below its content (a stepper field) instead of overflowing into its neighbour
      ...(parentType === "Surface" && typeof def.weight === "number" && { flexGrow: def.weight }), // the root takes the height its host gives it (a sidebar panel), and a page that scrolls still takes its own (ADR 0063)
      ...(typeof def.maxWidth === "number" && { maxWidth: def.maxWidth, ...(parentType === "Column" && { width: "100%" as unknown as number, alignSelf: "center" as const }) }), // a capped block sits centred in its Column, like the page it follows (DocPage)
...(typeof def.padding === "number" && { padding: theme.space(def.padding) }), ...(typeof def.gap === "number" && { gap: theme.space(def.gap) }), ...(typeof def.align === "string" && !SELF_ALIGN_SKIP.has(def.component) && { alignSelf: ({ start: "flex-start", center: "center", end: "flex-end", stretch: "stretch" } as Record<string, "flex-start" | "center" | "flex-end" | "stretch">)[def.align] }), // layout tokens on any component
      ...(typeof def.width === "number" && { width: def.width }), // a fixed width, e.g. cards on a sideways shelf
      ...(def.pin === "end" && (parentType === "Column" ? { marginTop: "auto" as const } : parentType === "Row" ? { marginLeft: "auto" as const } : {})), // `pin: "end"`: sits at the end of its Column (a sidebar's places) or Row, whatever room is left
    },
    a11y: accessibilityProps(def["@accessibility"], resolve),
  };
  const drawn = <Renderer def={def} node={node} />;
  return parentType === "Surface" ? drawn : <Part at={surface} failed={(e) => ctx.onError?.({ code: "EXPRESSION_ERROR", message: `${def.component}: ${e.message}`, surfaceId: surface.id, path: `/components/${id}` })}>{drawn}</Part>; // a whole screen that fails has the app's own error page
}

const ROLES = ["tablist", "tab", "navigation", "option", "menu", "status", "alert"];
function accessibilityProps(attrs: unknown, resolve: (v: unknown) => unknown): Record<string, unknown> {
  if (!attrs || typeof attrs !== "object") return {};
  const a = attrs as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (a.label !== undefined) out["aria-label"] = toDisplayString(resolve(a.label));
  if (a.description !== undefined) out.accessibilityHint = toDisplayString(resolve(a.description));
  if (a.live === "polite" || a.live === "assertive") out["aria-live"] = a.live;
  if (a.hidden !== undefined && toBoolean(resolve(a.hidden))) out["aria-hidden"] = true;
  if (typeof a.role === "string" && ROLES.includes(a.role)) out.role = a.role; // tablist, tab, navigation: a set of places is told as one; status, alert: a chip or banner that speaks when it changes (ADR 0059)
  if (a.selected !== undefined) out["aria-selected"] = toBoolean(resolve(a.selected)); // the tab you are on
  if (a.keyshortcuts !== undefined) { const k = toDisplayString(resolve(a.keyshortcuts)); if (k) out["aria-keyshortcuts"] = k; } // Meta+K, Control+K
  if (typeof a.testId === "string") out.testID = a.testId; // a hook for the browser and device tests of the developer screens
  if (a.checked !== undefined) Object.assign(out, { role: "radio", "aria-checked": toBoolean(resolve(a.checked)) }); // one of a set, picked or not (a swatch)
  return out;
}
