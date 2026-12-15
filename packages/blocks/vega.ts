// Vega-Lite → SVG text, offline (no DOM, no network): the VegaChart component and picture export. vega loads on first use.
/** Compiles a Vega-Lite spec (the app's rows already in it: see vegaSpec) to SVG markup at `width`×`height`. Expressions run in vega's interpreter, so nothing evals (Hermes and the web's content policy have no eval). */
export async function vegaSvg(spec: Record<string, unknown>, width: number, height: number): Promise<string> {
  const [vega, lite, { expressionInterpreter }] = await Promise.all([import("vega"), import("vega-lite"), import("vega-interpreter")]);
  const sized = { width, height, autosize: { type: "fit", contains: "padding" }, ...spec };
  const runtime = vega.parse(lite.compile(sized as never, { logger: { level: () => 0, warn: () => 0, info: () => 0, debug: () => 0, error: (...a: unknown[]) => { throw new Error(String(a[0])); } } as never }).spec, undefined, { ast: true });
  const view = new vega.View(runtime, { expr: expressionInterpreter, renderer: "none" });
  try {
    return await view.toSVG();
  } finally {
    view.finalize();
  }
}
