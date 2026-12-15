/** Types for spec 3 (ADR 0067) and the package format (ADR 0068). JSON schemas beside this file are the contract; keep them in step. */

export type PackageKind = "app" | "tool" | "widget" | "look" | "connector" | "game" | "plugin" | "library";

export interface PackageFile { path: string; sha256: string; size: number }

export interface PackageManifest {
  id: string;
  kind: PackageKind;
  name?: string;
  summary?: string;
  version: string;
  /** Host plugin API version targeted; separate from `version`. */
  pluginApi: number;
  requires?: Record<string, string>;
  permissions?: string[];
  entry: string;
  files: PackageFile[];
  publisher: string;
  /** Base64 ed25519 over the canonical manifest without this field. */
  signature: string;
}

export interface RegistryEntry { id: string; version: string; sha256: string; size: number }

/** Signed static index: client rejects a lower `seq` (rollback) or past `expires` (freeze). */
export interface RegistryIndex {
  seq: number;
  /** Epoch ms. */
  expires: number;
  packages: RegistryEntry[];
  /** Signed by the online CI key; rotations and revocations by the offline root key. */
  signature: string;
  keyId: string;
}

export interface Import { from: string; version: string; as?: string; only?: string[] }

export type Names = string | string[];
export type Transition = string | { target?: string; guard?: string; actions?: Names };
export type Transitions = Transition | Transition[];
export interface Invoke { id?: string; src: string; input?: unknown; onDone?: Transitions; onError?: Transitions }
export interface LogicState {
  type?: "atomic" | "compound" | "parallel" | "final" | "history";
  initial?: string;
  entry?: Names;
  exit?: Names;
  on?: Record<string, Transitions>;
  always?: Transitions;
  after?: Record<string, Transitions>;
  invoke?: Invoke;
  transaction?: boolean;
  states?: Record<string, LogicState>;
}
/** xstate definition as pure JSON: guards, actions and actors by name only. */
export interface Machine { id?: string; initial: string; context?: Record<string, unknown>; states: Record<string, LogicState> }

export type AppComponent =
  | { kind: "declarative"; props?: Record<string, object>; tree: object[] }
  | { kind: "coded"; entry: string; sha256?: string; props?: Record<string, object>; permissions?: string[] };

export interface Slot { accepts?: string[]; schema?: object; max?: number }

export interface DemoStep {
  component: string;
  action?: "highlight" | "tap" | "type" | "scroll" | "wait";
  value?: unknown;
  sample?: Record<string, unknown>;
  caption: string;
  ms?: number;
  /** Static fallback for reduced motion and store shots. */
  still?: { caption: string; image?: string };
}
export interface Demo { title?: string; sample?: Record<string, unknown>; steps: DemoStep[] }

export interface Module { components?: string[]; logic?: string[]; shapes?: Record<string, object>; exports?: string[] }

/** The fields spec 3 adds to an app. */
export interface AppSpec3Fields {
  modules?: Record<string, Module>;
  imports?: Import[];
  logic?: Record<string, Machine>;
  components?: Record<string, AppComponent>;
  slots?: Record<string, Slot>;
  uses?: string[];
  demo?: Demo;
}
