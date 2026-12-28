// Drawing as data: Svg, Skia, VegaChart, Rive and Scene3D. Every prop is plain JSON bound to the app's values, so a new visual needs no shell code.
// Each heavy library loads the first time a screen uses it; where one can't run, the component says so in one line.
import { lazy, Suspense, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { SvgXml } from "react-native-svg";
import type { Engine } from "@utopia/native/scene3dEngine";
import type { RiveProps } from "@utopia/native/RivePlayer";
import { skiaReady } from "@utopia/native/skiaReady";
import { bindSvg, cleanSvg, drawBlocked, hostName, parseDraw, vegaSpec } from "@utopia/blocks/draw";
import { parseScene, srcBlocked, type Scene, type Tokens } from "@utopia/blocks/scene3d";
import { vegaSvg } from "@utopia/blocks/vega";
import { vegaTheme } from "@utopia/core/chartScale";
import { Guard } from "@utopia/core/Guard";
import type { SceneDoc } from "@utopia/scene";
import { DrawScene, Scene3DBar } from "./scene3dBar";
import { KitHosts, useLoadable } from "@utopia/core/kit";
import { w as tw } from "@utopia/core/host";
import { useReduceMotion } from "@utopia/core/motion";
import type { ComponentRenderer, NodeApi } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";

const RivePlayer = lazy(() => import("@utopia/native/RivePlayer") as Promise<{ default: ComponentType<RiveProps> }>);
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
  const hosts = useContext(KitHosts), [fit, setFit] = useState(0), [w0, h] = size(node, def, 320, 220), w = def.width === undefined && fit ? Math.round(fit) : w0; // no width of its own: fills its box
  const key = JSON.stringify([node.resolve(def.spec), node.resolve(def.data), w, h]), v = useMemo(() => { const [spec, data] = JSON.parse(key); const r = vegaSpec(spec, data, hosts); return r.spec ? { spec: { ...r.spec, config: { ...vegaTheme(theme.color), ...(r.spec.config as object) } } } : r; }, [key, hosts]);
  const [out, setOut] = useState<{ key: string; xml?: string; problem?: string }>({ key: "" });
  useEffect(() => {
    if (!v.spec) return;
    let gone = false;
    vegaSvg(v.spec, w, h, hosts).then((xml) => !gone && setOut({ key, xml }), (e: Error) => !gone && setOut({ key, problem: e.message }));
    return () => { gone = true; };
  }, [key, v, w, h, hosts]);
  const problem = v.problem ?? (out.key === key ? out.problem : undefined), xml = out.key === key ? out.xml : undefined;
  return (
    <View onLayout={(e) => e.nativeEvent.layout.width > 0 && setFit(e.nativeEvent.layout.width)} style={[{ alignItems: "center", minHeight: h }, node.style]} {...node.a11y}>
      {problem ? <Note>{`Chart: ${problem}`}</Note> : xml ? <Markup xml={cleanSvg(xml, hosts)} w={w} h={h} /> : null}
    </View>
  );
};

const SkiaDraw = lazy(() => skiaReady().then(() => import("@utopia/native/SkiaDraw")));
const Skia = Platform.OS === "web" && typeof WebAssembly === "undefined" ? null : SkiaDraw;
/** The tap/drag position inside the canvas, in the drawing's own points. */
export type Point = { currentTarget?: unknown; nativeEvent: { locationX?: number; locationY?: number; clientX?: number; clientY?: number; buttons?: number } };
/** Where a touch or click landed inside the canvas, in the drawing's own points (a phone gives locationX; the web gives the page position); none from a key press. */
export const at = ({ nativeEvent: n, currentTarget }: Point): [number, number] | undefined => {
  if (n.locationX != null) return [Math.round(n.locationX), Math.round(n.locationY ?? 0)];
  const r = (currentTarget as HTMLElement | undefined)?.getBoundingClientRect?.();
  return r && n.clientX != null ? [Math.round(n.clientX - r.left), Math.round((n.clientY ?? 0) - r.top)] : undefined;
};
/** An action with `ctx` added to its event context, so the app's ops read it (a tap's `x` and `y`, a Rive event's name). */
export const withCtx = (action: unknown, ctx: Record<string, unknown>) => {
  const a = action as { event?: { context?: object } };
  return a?.event ? { ...a, event: { ...a.event, context: { ...a.event.context, ...ctx } } } : action;
};

/** Skia: `draw` is a list of commands (rect, circle, oval, line, path, text, image, group, shader); `onTap` and `onDrag` actions get `x` and `y`. */
const SkiaCanvas: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), still = useReduceMotion(), [w, h] = size(node, def);
  const drawKey = JSON.stringify(node.resolve(def.draw) ?? []), cmds = useMemo(() => parseDraw(JSON.parse(drawKey)), [drawKey]);
  const blocked = drawBlocked(cmds, hosts), moved = useRef(false), last = useRef(0);
  if (!Skia) return <Note>{"Skia drawing isn't available here"}</Note>;
  if (blocked.length) return <Note>{`Drawing blocked: ${hostName(blocked[0])} isn't in this app's hosts`}</Note>;
  const drag = (e: Point) => {
    const p = at(e);
    if (def.onDrag && p && (e.nativeEvent.buttons ?? 1) > 0 && Date.now() - last.current > 50) { last.current = Date.now(); moved.current = true; node.dispatch(withCtx(def.onDrag, { x: p[0], y: p[1] })); }
  };
  const pic = <Guard note="Skia drawing isn't available here"><Suspense fallback={null}><Skia cmds={cmds} w={w} h={h} background={def.background ? node.string(def.background) : undefined} still={still} /></Suspense></Guard>;
  const live = def.onTap || def.onDrag;
  // Focusable, so Android TV's arrow keys reach it and Select taps the middle.
  return <View style={[{ width: w, height: h }, node.style]} {...node.a11y}>{live ? (
    <Pressable focusable accessibilityRole="button" aria-label={String(node.a11y["aria-label"] ?? tw("Drawing"))} onPointerMove={drag as never}
      onPressIn={() => { moved.current = false; }}
      onPress={(e) => { if (def.onTap && !moved.current) { const [x, y] = at(e as Point) ?? [w / 2, h / 2]; node.dispatch(withCtx(def.onTap, { x, y })); } }}>
      {pic}
    </Pressable>) : pic}</View>;
};

/** Rive: a .riv file from the app's hosts (or a local one the app holds); `inputs` (state machine inputs) follow app values; `events` maps a Rive event's name to an action. */
const Rive: ComponentRenderer = ({ def, node }) => {
  const ok = useLoadable(), still = useReduceMotion(), [failed, setFailed] = useState(""), [w, h] = size(node, def, 200, 200);
  const url = node.string(def.url), inputs = node.resolve(def.inputs) as Record<string, unknown> | undefined;
  if (!url || !ok(url)) return <Note>{`Animation blocked: ${url ? hostName(url) : "no url"} isn't in this app's hosts`}</Note>;
  if (failed) return <Note>{failed}</Note>;
  const events = (def.events ?? {}) as Record<string, unknown>;
  return (
    <View style={[{ alignItems: "center" }, node.style]} {...node.a11y}>
      <Guard note="Rive animations aren't available here"><Suspense fallback={null}><RivePlayer url={url} machine={def.machine ? node.string(def.machine) : undefined} inputs={inputs ?? {}} size={[w, h]} still={still} onError={setFailed}
        onEvent={(name, data) => events[name] && node.dispatch(withCtx(events[name], { name, ...data }))} /></Suspense></Guard>
    </View>
  );
};
/** The theme colours a scene may name instead of a hex. */
export const tokens = (): Tokens => ({ ...Object.fromEntries(["accent", "accentText", "danger", "good", "warn", "text", "muted", "bg", "surface", "raised", "border", "white", "black"].map((k) => [k, c[k as "accent"]])), ...Object.fromEntries(c.series.map((x, i) => [`series${i}`, x])) });
/** Each node's `onTap` by id, groups' parts included. */
const taps = (list: unknown, out: Record<string, unknown> = {}) => {
  for (const n of Array.isArray(list) ? list : []) if (n && typeof n === "object") { const o = n as Record<string, unknown>; if (o.onTap && typeof o.id === "string") out[o.id] = o.onTap; taps(o.children, out); }
  return out;
};

/** A scene on screen: drag to look around, a tap says which node (or, for a plot, which copy) was hit. Plot3D and Scene3D both draw through it; `fallback` shows where 3D can't run, and `onProblem` hears why. */
export function SceneView({ scene, doc, node, live, tap, fallback, onProblem }: { scene: Scene; /** the scene document (packages/scene) behind the nodes: sounds, physics, what to keep; the native AR view reads it */ doc?: SceneDoc; node: NodeApi; live: boolean; tap: (id: string) => void; fallback?: ReactNode; onProblem?: (message: string) => void }) {
  const hosts = useContext(KitHosts), still = useReduceMotion(), [problem, setProblem] = useState(""), engine = useRef<Engine | null>(null), drag = useRef<[number, number] | null>(null), moved = useRef(false), tapRef = useRef(tap); // XR selects reach the node's action through here
  useEffect(() => { tapRef.current = tap; }); // the newest tap handler, kept out of render
  const move = (e: Point) => {
    const p = at(e), last = drag.current;
    if (p && last && (e.nativeEvent.buttons ?? 1) > 0) { if (p[0] !== last[0] || p[1] !== last[1]) moved.current = true; engine.current?.look(p[0] - last[0], p[1] - last[1]); drag.current = p; }
  };
  const report = (m: string) => { setProblem(m); onProblem?.(m); };
  const view = <DrawScene scene={scene} still={still} fallback={fallback} onEngine={(e) => { engine.current = e; if (e) e.onSelect = (id) => tapRef.current(id); }} onProblem={report} />;
  return (
    <View style={[{ width: scene.width }, node.style]} {...node.a11y}>
      {live ? <Pressable focusable accessibilityRole="button" aria-label={String(node.a11y["aria-label"] ?? tw("3D view"))} onPointerMove={move as never}
        onPressIn={(e) => { moved.current = false; drag.current = at(e as Point) ?? null; }} onPressOut={() => { drag.current = null; }}
        onPress={(e) => { const p = at(e as Point), id = !moved.current && p ? engine.current?.pick(p[0], p[1]) : undefined; if (id) tap(id); }}>{view}</Pressable> : view}
      {problem ? <Note>{problem}</Note> : null}
      <Scene3DBar scene={scene} doc={doc} still={still} hosts={hosts} engine={engine} onProblem={report} onTap={tap} />
    </View>
  );
}

/** Scene3D (ADR 0023): `nodes` (box, sphere, plane, cylinder, text, extrude, model, group), `lights`, a `camera`, an `environment`; a node's `onTap` runs with its `id`. three.js on WebGPU loads on first use. */
const Scene3D: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts);
  const key = JSON.stringify(node.resolve({ width: def.width, height: def.height, background: def.background, camera: def.camera, environment: def.environment, lights: def.lights, nodes: def.nodes, autoRotate: def.autoRotate, vr: def.vr, viewInRoom: def.viewInRoom, planes: def.planes, gestures: def.gestures, images: def.images, scene: def.scene })), scene = useMemo(() => parseScene(JSON.parse(key), tokens()), [key]), doc = useMemo(() => (JSON.parse(key) as { scene?: SceneDoc }).scene, [key]); // `scene`: the scene document (sounds, physics, what to keep) the native AR view reads
  const blocked = srcBlocked(scene.nodes, [], hosts), onTap = useMemo(() => taps(def.nodes), [def.nodes]);
  if (blocked.length) return <Note>{`Model blocked: ${hostName(blocked[0])} isn't in this app's hosts`}</Note>;
  return <SceneView scene={scene} doc={doc} node={node} live={scene.camera.kind !== "fixed" || Object.keys(onTap).length > 0} tap={(id) => onTap[id] && node.dispatch(withCtx(onTap[id], { id }))} />;
};
export const DRAW = { Svg, VegaChart, Skia: SkiaCanvas, Rive, Scene3D };
