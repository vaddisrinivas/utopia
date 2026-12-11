// Drawing as data: Svg, Skia, VegaChart and Rive. Every prop is plain JSON bound to the app's values, so a new visual needs no shell code.
// Each heavy library loads the first time a screen uses it; where one can't run, the component says so in one line.
import { lazy, Suspense, useContext, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { SvgXml } from "react-native-svg";
import type { RiveProps } from "../../packages/native/RivePlayer";
import { skiaReady } from "../../packages/native/skiaReady";
import { bindSvg, cleanSvg, drawBlocked, parseDraw, vegaSpec } from "../utopia/draw";
import { vegaSvg } from "../utopia/vega";
import { Guard } from "./Guard";
import { KitHosts, useLoadable } from "./kit";
import { useReduceMotion } from "./motion";
import type { ComponentRenderer, NodeApi } from "./Surface";
import { theme } from "./theme";

const RivePlayer = lazy(() => import("../../packages/native/RivePlayer") as Promise<{ default: ComponentType<RiveProps> }>);
const c = theme.color;
const Note = ({ children }: { children: string }) => <Text style={{ color: c.muted }}>{children}</Text>;
const size = (node: NodeApi, def: Record<string, unknown>, w = 300, h = 200): [number, number] => [node.number(def.width) ?? w, node.number(def.height) ?? h];

/** SVG markup, cleaned (clean.ts rules), at a size. Text that isn't SVG shows a note, not a crash. */
const Markup = ({ xml, w, h }: { xml: string; w: number; h: number }) => (/<svg[\s>]/i.test(xml) ? <SvgXml xml={xml} width={w} height={h} /> : <Note>Not SVG markup</Note>);

/** SVG with `{{name}}` filled from `values`; scripts, event handlers and links outside the app's hosts are removed. */
const Svg: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), [w, h] = size(node, def, 200, 200);
  const xml = cleanSvg(bindSvg(node.string(def.svg), node.resolve(def.values)), hosts);
  return <View style={[{ alignItems: "center" }, node.style]} {...node.a11y}><Markup xml={xml} w={w} h={h} /></View>;
};

/** A Vega-Lite spec drawn to SVG on the device (vega loads on first use); `data` is the app's rows. */
const VegaChart: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), [w, h] = size(node, def, 320, 220);
  const key = JSON.stringify([node.resolve(def.spec), node.resolve(def.data), w, h]), v = useMemo(() => { const [spec, data] = JSON.parse(key); return vegaSpec(spec, data, hosts); }, [key, hosts]);
  const [out, setOut] = useState<{ key: string; xml?: string; problem?: string }>({ key: "" });
  useEffect(() => {
    if (!v.spec) return;
    let gone = false;
    vegaSvg(v.spec, w, h).then((xml) => !gone && setOut({ key, xml }), (e: Error) => !gone && setOut({ key, problem: e.message }));
    return () => { gone = true; };
  }, [key, v, w, h]);
  const problem = v.problem ?? (out.key === key ? out.problem : undefined), xml = out.key === key ? out.xml : undefined;
  return (
    <View style={[{ alignItems: "center", minHeight: h }, node.style]} {...node.a11y}>
      {problem ? <Note>{`Chart: ${problem}`}</Note> : xml ? <Markup xml={cleanSvg(xml, hosts)} w={w} h={h} /> : null}
    </View>
  );
};

const SkiaDraw = lazy(() => skiaReady().then(() => import("./SkiaDraw")));
const Skia = Platform.OS === "web" && typeof WebAssembly === "undefined" ? null : SkiaDraw;
/** The tap/drag position inside the canvas, in the drawing's own points. */
type Point = { currentTarget?: unknown; nativeEvent: { locationX?: number; locationY?: number; clientX?: number; clientY?: number; buttons?: number } };
/** Where a touch or click landed inside the canvas, in the drawing's own points (a phone gives locationX; the web gives the page position); none from a key press. */
const at = ({ nativeEvent: n, currentTarget }: Point): [number, number] | undefined => {
  if (n.locationX != null) return [Math.round(n.locationX), Math.round(n.locationY ?? 0)];
  const r = (currentTarget as HTMLElement | undefined)?.getBoundingClientRect?.();
  return r && n.clientX != null ? [Math.round(n.clientX - r.left), Math.round((n.clientY ?? 0) - r.top)] : undefined;
};
/** An action with `ctx` added to its event context, so the app's ops read it (a tap's `x` and `y`, a Rive event's name). */
const withCtx = (action: unknown, ctx: Record<string, unknown>) => {
  const a = action as { event?: { context?: object } };
  return a?.event ? { ...a, event: { ...a.event, context: { ...a.event.context, ...ctx } } } : action;
};

/** Skia: `draw` is a list of commands (rect, circle, oval, line, path, text, image, group, shader); `onTap` and `onDrag` actions get `x` and `y`. */
const SkiaCanvas: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), still = useReduceMotion(), [w, h] = size(node, def);
  const drawKey = JSON.stringify(node.resolve(def.draw) ?? []), cmds = useMemo(() => parseDraw(JSON.parse(drawKey)), [drawKey]);
  const blocked = drawBlocked(cmds, hosts), moved = useRef(false), last = useRef(0);
  if (!Skia) return <Note>{"Skia drawing isn't available here"}</Note>;
  if (blocked.length) return <Note>{`Drawing blocked: ${new URL(blocked[0]).hostname} isn't in this app's hosts`}</Note>;
  const drag = (e: Point) => {
    const p = at(e);
    if (def.onDrag && p && (e.nativeEvent.buttons ?? 1) > 0 && Date.now() - last.current > 50) { last.current = Date.now(); moved.current = true; node.dispatch(withCtx(def.onDrag, { x: p[0], y: p[1] })); }
  };
  const pic = <Guard note="Skia drawing isn't available here"><Suspense fallback={null}><Skia cmds={cmds} w={w} h={h} background={def.background ? node.string(def.background) : undefined} still={still} /></Suspense></Guard>;
  const live = def.onTap || def.onDrag;
  // Focusable, so Android TV's arrow keys reach it and Select taps the middle.
  return <View style={[{ width: w, height: h }, node.style]} {...node.a11y}>{live ? (
    <Pressable focusable accessibilityRole="button" onPointerMove={drag as never}
      onPressIn={() => { moved.current = false; }}
      onPress={(e) => { if (def.onTap && !moved.current) { const [x, y] = at(e as Point) ?? [w / 2, h / 2]; node.dispatch(withCtx(def.onTap, { x, y })); } }}>
      {pic}
    </Pressable>) : pic}</View>;
};

/** Rive: a .riv file from the app's hosts (or a local one the app holds); `inputs` (state machine inputs) follow app values; `events` maps a Rive event's name to an action. */
const Rive: ComponentRenderer = ({ def, node }) => {
  const ok = useLoadable(), still = useReduceMotion(), [failed, setFailed] = useState(""), [w, h] = size(node, def, 200, 200);
  const url = node.string(def.url), inputs = node.resolve(def.inputs) as Record<string, unknown> | undefined;
  if (!url || !ok(url)) return <Note>{`Animation blocked: ${url ? new URL(url, "file:///").hostname || "that file" : "no url"} isn't in this app's hosts`}</Note>;
  if (failed) return <Note>{failed}</Note>;
  const events = (def.events ?? {}) as Record<string, unknown>;
  return (
    <View style={[{ alignItems: "center" }, node.style]} {...node.a11y}>
      <Guard note="Rive animations aren't available here"><Suspense fallback={null}><RivePlayer url={url} machine={def.machine ? node.string(def.machine) : undefined} inputs={inputs ?? {}} size={[w, h]} still={still} onError={setFailed}
        onEvent={(name, data) => events[name] && node.dispatch(withCtx(events[name], { name, ...data }))} /></Suspense></Guard>
    </View>
  );
};
export const DRAW = { Svg, VegaChart, Skia: SkiaCanvas, Rive };
