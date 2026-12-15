// Skia drawing as data (the Skia component): a list of commands → @shopify/react-native-skia elements. Loaded only when an app draws (draw.tsx).
import { Canvas, Circle, Fill, Group, Image, ImageSVG, Line, LinearGradient, Oval, Path, RadialGradient, Rect, RoundedRect, Shader, Skia, Text, useImage, useTypeface, vec, type SkFont } from "@shopify/react-native-skia";
import { Asset } from "expo-asset";
import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import type { Cmd } from "../../packages/blocks/draw";

const n = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const pt = (v: unknown, d: [number, number] = [0, 0]) => (Array.isArray(v) ? vec(n(v[0], d[0]), n(v[1], d[1])) : vec(...d));
type Fills = Record<string, unknown>;
type Fonts = (size: number) => SkFont | null;
/** `fill`/`stroke` is a colour, or {linear:{from,to,colors,pos}} / {radial:{c,r,colors,pos}}: a gradient child of the shape. */
function paint(spec: unknown, key: string): { color?: string; child?: ReactElement } {
  if (typeof spec === "string") return { color: spec };
  const g = spec as { linear?: Fills; radial?: Fills } | undefined, l = g?.linear, r = g?.radial;
  if (l && Array.isArray(l.colors)) return { child: <LinearGradient key={key} start={pt(l.from)} end={pt(l.to, [100, 0])} colors={l.colors as string[]} positions={l.pos as number[] | undefined} /> };
  if (r && Array.isArray(r.colors)) return { child: <RadialGradient key={key} c={pt(r.c)} r={n(r.r, 50)} colors={r.colors as string[]} positions={r.pos as number[] | undefined} /> };
  return {};
}
/** The shape's look: `fill` (black unless it only strokes), `stroke` + `width`, `opacity`. */
function look(c: Cmd, key: string) {
  const f = paint(c.fill, `${key}f`), s = paint(c.stroke, `${key}s`), strokeOnly = c.stroke !== undefined && c.fill === undefined;
  return {
    base: { opacity: n(c.opacity, 1), style: strokeOnly ? ("stroke" as const) : ("fill" as const), strokeWidth: n(c.width, 1), color: (strokeOnly ? s.color : f.color) ?? "black", strokeCap: c.cap as "round" | undefined, strokeJoin: c.join as "round" | undefined },
    kids: strokeOnly ? s.child : f.child,
  };
}

/** Seconds since mount while `on` (a shader's `animate`); still at 0 otherwise. */
function useClock(on: boolean) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t0 = Date.now(), id = setInterval(() => setT((Date.now() - t0) / 1000), 33);
    return () => clearInterval(id);
  }, [on]);
  return t;
}
const Pic = ({ c }: { c: Cmd }) => {
  const img = useImage(String(c.url ?? ""));
  return img ? <Image image={img} x={n(c.x)} y={n(c.y)} width={n(c.w, img.width())} height={n(c.h, img.height())} fit={(c.fit as "cover") ?? "contain"} opacity={n(c.opacity, 1)} /> : null;
};
const Words = ({ c, font }: { c: Cmd; font: Fonts }) => {
  const size = n(c.size, 16), f = useMemo(() => font(size), [font, size]);
  return f ? <Text x={n(c.x)} y={n(c.y, n(c.size, 16))} text={String(c.text ?? "")} font={f} color={typeof c.fill === "string" ? c.fill : "black"} opacity={n(c.opacity, 1)} /> : null;
};
/** SkSL source → an effect; null (nothing drawn) when it doesn't compile. */
const Frag = ({ c, time }: { c: Cmd; time: number }) => {
  const effect = useMemo(() => Skia.RuntimeEffect.Make(String(c.src ?? "")), [c.src]);
  if (!effect) return null;
  const uniforms = { ...(c.uniforms as Record<string, number | number[]>), ...(c.animate ? { iTime: time } : {}), iResolution: [n(c.w, 100), n(c.h, 100)] };
  return <Rect x={n(c.x)} y={n(c.y)} width={n(c.w, 100)} height={n(c.h, 100)}><Shader source={effect} uniforms={uniforms} /></Rect>;
};
function Cmds({ cmds, font, time, path = "" }: { cmds: Cmd[]; font: Fonts; time: number; path?: string }) {
  return <>{cmds.map((c, i) => {
    const k = `${path}${i}`, { base, kids } = look(c, k);
    switch (c.t) {
      case "rect": return <RoundedRect key={k} x={n(c.x)} y={n(c.y)} width={n(c.w, 100)} height={n(c.h, 100)} r={n(c.r)} {...base}>{kids}</RoundedRect>;
      case "circle": return <Circle key={k} cx={n(c.x)} cy={n(c.y)} r={n(c.r, 10)} {...base}>{kids}</Circle>;
      case "oval": return <Oval key={k} x={n(c.x)} y={n(c.y)} width={n(c.w, 100)} height={n(c.h, 50)} {...base}>{kids}</Oval>;
      case "line": return <Line key={k} p1={vec(n(c.x1), n(c.y1))} p2={vec(n(c.x2), n(c.y2))} {...base} style="stroke">{kids}</Line>;
      case "path": return <Path key={k} path={String(c.d ?? "")} {...base}>{kids}</Path>;
      case "text": return <Words key={k} c={c} font={font} />;
      case "image": return <Pic key={k} c={c} />;
      case "shader": return <Frag key={k} c={c} time={time} />;
      case "group": return <Group key={k} transform={c.transform as never} opacity={n(c.opacity, 1)}><Cmds cmds={(c.draw as Cmd[]) ?? []} font={font} time={time} path={`${k}.`} /></Group>;
    }
  })}</>;
}
const animated = (cmds: Cmd[]): boolean => cmds.some((c) => (c.t === "shader" && !!c.animate) || (c.t === "group" && animated(c.draw as Cmd[])));

/** The commands as Skia elements: in a Canvas on screen, and drawn off screen for a picture (picture.ts). */
/** @public loaded on demand by packages/native/picture.tsx */
export const Scene = ({ cmds, font, time = 0 }: { cmds: Cmd[]; font: Fonts; time?: number }) => <Cmds cmds={cmds} font={font} time={time} />;
/** @public loaded on demand by packages/native/picture.tsx */
export const SvgScene = ({ xml, w, h }: { xml: string; w: number; h: number }) => {
  const svg = useMemo(() => Skia.SVG.MakeFromString(xml), [xml]);
  return svg ? <ImageSVG svg={svg} x={0} y={0} width={w} height={h} /> : <Fill color="transparent" />;
};
/** Any size of the one bundled typeface (Liberation Sans). */
/** @public loaded on demand by game.tsx (GameView) */
export function useSizes(): Fonts {
  const face = useTypeface(require("../../assets/fonts/LiberationSans-Regular.ttf"));
  return useCallback((size: number) => (face ? Skia.Font(face, size) : null), [face]);
}

/** The same fonts without a hook, for drawing a picture off screen (picture.tsx). */
export async function loadFonts(): Promise<Fonts> {
  const a = await Asset.fromModule(require("../../assets/fonts/LiberationSans-Regular.ttf")).downloadAsync();
  const face = Skia.Typeface.MakeFreeTypeFaceFromData(await Skia.Data.fromURI(a.localUri ?? a.uri));
  return (size) => Skia.Font(face ?? undefined, size);
}

export default function SkiaDraw({ cmds, w, h, background, still }: { cmds: Cmd[]; w: number; h: number; background?: string; still: boolean }) {
  const font = useSizes(), time = useClock(!still && animated(cmds));
  return <Canvas style={{ width: w, height: h }}>{background ? <Fill color={background} /> : null}<Scene cmds={cmds} font={font} time={time} /></Canvas>;
}
