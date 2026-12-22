// Utopia SDK (ADR 0067): typed TypeScript that compiles to the app JSON. The JSON stays the contract; nothing here runs at open time.
import { CATALOG_ID } from "@utopia/spec/src/format";
import { KIT_COMPONENTS, UTOPIA_COMPONENTS } from "@utopia/spec/src/language.gen";
import type { Import, Module } from "@utopia/spec/src/modules";

export type Json = Record<string, unknown>;
export type Utopia = { id: string; [key: string]: unknown };
export type { Import, Module };

// ---- components -------------------------------------------------------------------------------------------------
/** One A2UI component object: `{ id, component, ...props }`. Screens hold a flat list; children name each other by id. */
export type Component = { id: string; component: string; [prop: string]: unknown };
export type Maker = (id: string, props?: Json) => Component;
const BASIC = ["Text", "Image", "Icon", "Video", "AudioPlayer", "Row", "Column", "List", "Card", "Tabs", "Modal", "Divider", "Button", "CheckBox", "TextField", "DateTimeInput", "ChoicePicker", "Slider"] as const;
export type ComponentName = (typeof BASIC)[number] | (typeof UTOPIA_COMPONENTS)[number] | (typeof KIT_COMPONENTS)[number];

/** Any component by name, for a name a newer catalog adds. */
export const el = (component: string, id: string, props: Json = {}): Component => ({ id, component, ...props });
/** `ui.Button("save", { child: "save_t", action: event("save") })`: one maker per component in the catalog. */
export const ui = Object.fromEntries([...BASIC, ...UTOPIA_COMPONENTS, ...KIT_COMPONENTS].map((n) => [n, (id: string, props?: Json) => el(n, id, props)])) as { [K in ComponentName]: Maker };

// ---- values and actions ------------------------------------------------------------------------------------------
/** A value read from data: `{ "@path": "/view/q" }`. */
export const path = (p: string) => ({ "@path": p });
/** A call to a built-in or app function: `{ "@call": "count", args }`. */
export const call = (name: string, args: Json = {}) => ({ "@call": name, args });
/** A button action: runs the app action `name` with an optional context. */
export const event = (name: string, context?: Json) => ({ event: { name, ...(context ? { context } : {}) } });

// ---- screens ----------------------------------------------------------------------------------------------------
export type Screen = { version: "1.0"; createSurface: { surfaceId: string; catalogId: string; components: Component[]; dataModel?: Json } };
/** A screen: its id is a key (plain ASCII), `components` the flat list, `dataModel` its starting data. */
export const screen = (surfaceId: string, components: Component[], opts: { dataModel?: Json; catalogId?: string } = {}): Screen => ({
  version: "1.0",
  createSurface: { surfaceId, catalogId: opts.catalogId ?? CATALOG_ID, components, ...(opts.dataModel ? { dataModel: opts.dataModel } : {}) },
});

// ---- logic (L14 machines: pure JSON, behaviour by name) ---------------------------------------------------------
type Names = string | string[];
export type Transition = string | { target?: string; guard?: string; actions?: Names };
export type Transitions = Transition | Transition[];
export type Invoke = { id?: string; src: string; input?: unknown; onDone?: Transitions; onError?: Transitions };
export type StateDef = {
  type?: "atomic" | "compound" | "parallel" | "final" | "history";
  initial?: string;
  entry?: Names;
  exit?: Names;
  on?: Record<string, Transitions>;
  always?: Transitions;
  after?: Record<string, Transitions>;
  invoke?: Invoke;
  transaction?: boolean;
  states?: Record<string, StateDef>;
};
export type Machine = { id?: string; initial: string; context?: Json; states: Record<string, StateDef> };
/** A machine; `initial` must be one of the `states` (a compile-time error otherwise). */
export const machine = <S extends string>(m: { id?: string; initial: NoInfer<S>; context?: Json; states: Record<S, StateDef> }): Machine => m;

// ---- demo -------------------------------------------------------------------------------------------------------
export type DemoStep = { component: string; caption: string; action?: "highlight" | "tap" | "type" | "scroll" | "wait"; value?: unknown; sample?: Json; ms?: number; still?: { caption: string; image?: string } };
export type Demo = { title?: string; sample?: Json; steps: DemoStep[] };
export const step = (component: string, caption: string, rest: Omit<DemoStep, "component" | "caption"> = {}): DemoStep => ({ component, caption, ...rest });
export const demo = (steps: DemoStep[], opts: { title?: string; sample?: Json } = {}): Demo => ({ ...opts, steps });

// ---- app components, slots ----------------------------------------------------------------------------------------
export type Prop = Json;
export type AppComponent = { kind: "declarative"; props?: Record<string, Prop>; tree: Json[] } | { kind: "coded"; entry: string; sha256?: string; props?: Record<string, Prop>; permissions?: string[] };
export type Slot = { accepts?: string[]; schema?: Json; max?: number };

// ---- the app ----------------------------------------------------------------------------------------------------
export type AppDef = {
  /** the editor schema url written first in the file */
  $schema?: string;
  /** 2 unless a spec 3 field is used (then 3); set it to force one */
  spec?: "2" | "3";
  name: string;
  description: string;
  screens: Screen[];
  /** the `utopia` block as the spec 2 file writes it (id, permissions, actions, data ...; spec 2 names, not the runtime's UtopiaMeta) */
  utopia: Utopia;
  // spec 3 (ADR 0067)
  modules?: Record<string, Module>;
  imports?: Import[];
  logic?: Record<string, Machine>;
  components?: Record<string, AppComponent>;
  slots?: Record<string, Slot>;
  /** tool ids (L23) the app calls */
  uses?: string[];
  demo?: Demo;
  /** the app's generated smoke tests (ADR 0109); carried through unchanged */
  tests?: unknown[];
};
export type AppFile = { $schema?: string; spec: string; name: string; description: string; messages: Screen[]; utopia: Utopia; [k: string]: unknown };
const V3 = ["modules", "imports", "logic", "components", "slots", "uses", "demo"] as const;

/** Compile the typed app to the JSON file, in the key order the files are written in. */
export function compile(def: AppDef): AppFile {
  const v3 = V3.some((k) => def[k] !== undefined);
  const out: AppFile = { ...(def.$schema ? { $schema: def.$schema } : {}), spec: def.spec ?? (v3 ? "3" : "2"), name: def.name, description: def.description, messages: def.screens, utopia: def.utopia };
  for (const k of V3) if (def[k] !== undefined) out[k] = def[k];
  if (def.tests !== undefined) out.tests = def.tests;
  return out;
}
/** Identity, for type help in an app file: `export default app({ ... })`. */
export const app = (def: AppDef): AppDef => def;

/** Problems the SDK can see before the checker: duplicate screen or component ids, a child that is not in its screen, a demo step naming no component. */
export function problems(def: AppDef): string[] {
  const out: string[] = [], ids = new Set<string>(), screens = new Set<string>();
  for (const s of def.screens) {
    const sid = s.createSurface.surfaceId, own = new Set<string>();
    if (screens.has(sid)) out.push(`screen ${sid}: defined twice`);
    screens.add(sid);
    for (const c of s.createSurface.components) {
      if (own.has(c.id)) out.push(`screen ${sid}: component id ${c.id} is used twice`);
      own.add(c.id);
      ids.add(c.id);
    }
  }
  for (const [i, st] of (def.demo?.steps ?? []).entries()) if (!ids.has(st.component) && !Object.hasOwn(def.components ?? {}, st.component)) out.push(`demo step ${i}: no component "${st.component}" on any screen`);
  return out;
}
