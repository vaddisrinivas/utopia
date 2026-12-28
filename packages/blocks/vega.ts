// Vega-Lite → SVG text, offline (no DOM, no network): the VegaChart component and picture export. vega loads on first use.
import { hostOk } from "./draw";

/** Compiles a Vega-Lite spec (the app's rows already in it: see vegaSpec) to SVG markup at `width`×`height`, data only from `hosts`. Expressions run in vega's interpreter, so nothing evals (Hermes and the web's content policy have no eval). */
export async function vegaSvg(spec: Record<string, unknown>, width: number, height: number, hosts: readonly string[] = []): Promise<string> {
  const [vega, lite, { expressionInterpreter }] = await Promise.all([import("vega"), import("vega-lite"), import("vega-interpreter")]);
  const sized = { width, height, autosize: { type: "fit", contains: "padding" }, ...spec };
  const runtime = vega.parse(lite.compile(sized as never, { logger: { level: () => 0, warn: () => 0, info: () => 0, debug: () => 0, error: (...a: unknown[]) => { throw new Error(String(a[0])); } } as never }).spec, undefined, { ast: true });
  const loader = vega.loader(), load = loader.load.bind(loader);
  loader.load = async (url, o) => { if (!hostOk(url, hosts)) throw new Error(`data from ${url.slice(0, 40)} isn't in this app's hosts`); return load(url, o); }; // error-ok: for the app's maker, as vegaSpec's own; an address worked out in the spec is known only here
  const view = new vega.View(runtime, { expr: expressionInterpreter, renderer: "none", loader });
  try {
    return await view.toSVG();
  } finally {
    view.finalize();
  }
}
