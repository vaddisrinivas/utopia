import { loadFamily } from "@utopia/runtime/toolload";

/**
 * The model runner (ADR 0039): the one hardware piece models need. The shell holds only this interface and the choice of backend;
 * the engine itself is the signed tools family `models` (fetched from our own tools location, checked, kept), and a model's files
 * come from there too. Web first: WebGPU where the browser has it, else WASM. Phones say so plainly until their runner exists.
 */
export type Backend = "webgpu" | "wasm";
export interface ModelRunner {
  /** Which backend runs models here; undefined when none does. */
  readonly backend: Backend | undefined;
  load(model: string): Promise<void>;
  run(model: string, input: unknown): Promise<unknown>;
  unload(model: string): Promise<void>;
}
export const NOT_YET = "Models don't run on this device yet.";

const none = async (): Promise<never> => { throw new Error("no files"); };
const call = async (op: string, form: Record<string, unknown>) => {
  const out = await (await loadFamily("models")).run(op, { ...form, backend: webBackend() }, { read: none, write: none });
  if (!out.ok) throw new Error(out.text);
  return out.text ? JSON.parse(out.text) : undefined;
};
const webBackend = (): Backend => ((globalThis as { navigator?: { gpu?: unknown } }).navigator?.gpu ? "webgpu" : "wasm");
const isWeb = () => typeof document !== "undefined";

export const web: ModelRunner = {
  get backend() { return webBackend(); },
  load: (model) => call("load", { model }),
  run: (model, input) => call("run", { model, input: JSON.stringify(input) }),
  unload: (model) => call("unload", { model }),
};

const refuse = async (): Promise<never> => { throw new Error(NOT_YET); };
export const phone: ModelRunner = { backend: undefined, load: refuse, run: refuse, unload: refuse };

/** The runner for this device: the web one in a browser, "not on this device yet" elsewhere. */
export const modelRunner = (): ModelRunner => (isWeb() ? web : phone);
