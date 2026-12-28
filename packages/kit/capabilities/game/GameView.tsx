// The Game component's screen half (loaded on first use with Skia and planck: game.tsx). The engine is packages/blocks/game.ts; this file only feeds it input, runs its fixed-step loop
// while the screen shows, and draws each Frame with Skia. A 3D renderer plugs in the same way: read `Game.frame()` (utopia/gameDef.ts Frame) and draw it.
import { Canvas, Fill, Group, ImageSVG, Skia } from "@shopify/react-native-skia";
import { device, type SoundPlayer } from "@utopia/native/registry";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState, Pressable, Text, View } from "react-native";
import { cleanSvg } from "@utopia/blocks/draw";
import { isWeb } from "@utopia/util/platform";
import { Game, type GameEvent } from "@utopia/blocks/game";
import { frameCmds, gesture, toneUri, type GameDef } from "@utopia/blocks/gameDef";
import { Scene, useSizes } from "@utopia/native/SkiaDraw";
import { at, type Point } from "@utopia/kit/components/draw";
import { theme } from "@utopia/theme/theme";
import { cueOps } from "./renderer";

const c = theme.color;
type EndInfo = { score: number; outcome: "won" | "lost"; level: number; time: number };
type Props = { game: GameDef; w: number; label: string; still: boolean; hosts: readonly string[]; level: number; autoplay: boolean; ok: (url: string) => boolean; onScore: (n: number) => void; onLevel: (n: number) => void; onEnd: (e: EndInfo) => void };

/** True while the screen shows: the app is in front and, on the web, the tab is visible. */
function useShown() {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setShown(s === "active"));
    const doc = isWeb() ? (globalThis as unknown as { document?: Document }).document : undefined;
    const vis = () => setShown(doc?.visibilityState !== "hidden");
    doc?.addEventListener("visibilitychange", vis);
    return () => { sub.remove(); doc?.removeEventListener("visibilitychange", vis); };
  }, []);
  return shown;
}
const Sprite = ({ s, hosts }: { s: ReturnType<typeof frameCmds>["svgs"][number]; hosts: readonly string[] }) => {
  const svg = useMemo(() => Skia.SVG.MakeFromString(cleanSvg(s.xml, hosts)), [s.xml, hosts]);
  return svg ? <Group transform={[{ translateX: s.x }, { translateY: s.y }, { rotate: s.angle }]}><ImageSVG svg={svg} x={-s.w / 2} y={-s.h / 2} width={s.w} height={s.h} /></Group> : null;
};
const Btn = ({ label, onPress, strong }: { label: string; onPress: () => void; strong?: boolean }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ paddingVertical: theme.space(2), paddingHorizontal: theme.space(4), borderRadius: theme.radius, backgroundColor: strong ? c.accent : c.surface, borderWidth: 1, borderColor: c.border }}>
    <Text style={{ color: strong ? c.accentText : c.text, fontWeight: "600" }}>{label}</Text>
  </Pressable>
);

export default function GameView({ game, w, label, still, hosts, level, autoplay, ok, onScore, onLevel, onEnd }: Props) {
  const g = useMemo(() => { const x = new Game(game, { still }); if (level > 0) x.restart(level); if (autoplay && !still) x.start(); return x; }, [game, still]); // eslint-disable-line react-hooks/exhaustive-deps -- the saved level is only the starting level
  const shown = useShown(), font = useSizes();
  const [frame, setFrame] = useState(() => g.frame()), [status, setStatus] = useState(g.status), [line, setLine] = useState(() => g.describe());
  const cb = useRef({ onScore, onLevel, onEnd, ok });
  useEffect(() => { cb.current = { onScore, onLevel, onEnd, ok }; });
  const players = useRef(new Map<string, SoundPlayer>());
  const binds = (Array.isArray(game.input) ? game.input : []).map((b) => b.from);
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);

  const sound = (name: string) => {
    const s = game.sounds?.[name] as { hz?: number; uri?: string } | undefined;
    for (const op of cueOps(s)) void import("@utopia/native/device").then((m) => m.native(op.native, op.args), () => undefined); // a buzz or a spoken line the sound carries; failing is silent
    try {
      const p = players.current.get(name);
      if (p) { void p.seekTo(0); p.play(); return; }
      const uri = s?.uri !== undefined ? (cb.current.ok(s.uri) ? s.uri : "") : s?.hz ? toneUri(s as never) : "";
      if (!uri) return;
      void device.player(uri).then((n) => { players.current.set(name, n); void n.seekTo(0); n.play(); }, () => undefined);
    } catch { /* a sound that can't play is just silent */ }
  };
  const flush = () => {
    for (const e of g.drain() as GameEvent[]) {
      if (e.k === "sound") sound(e.name);
      else if (e.k === "score") cb.current.onScore(e.score);
      else if (e.k === "level") cb.current.onLevel(e.level);
      else cb.current.onEnd({ score: e.score, outcome: e.outcome, level: e.level, time: e.time });
    }
    setStatus(g.status);
    setLine(g.describe());
  };
  useEffect(() => () => players.current.forEach((p) => p.remove()), []);
  useEffect(() => { if (!shown && g.status === "playing") { g.pause(); setStatus(g.status); } }, [shown, g]); // hidden: paused, resumed by the person

  const playing = status === "playing" && shown;
  useEffect(() => { // the loop: fixed ticks inside, drawn at most 30 times a second (15 with reduced motion) and only while playing
    if (!playing) return;
    let raf = 0, last = 0, paint = 0;
    const gap = still ? 66 : 33, pads = binds.some((b) => b.startsWith("pad:"));
    const nav = globalThis as unknown as { navigator?: { getGamepads?: () => ({ buttons: { pressed: boolean }[]; axes: number[] } | null)[] } };
    const frameLoop = (t: number) => {
      raf = requestAnimationFrame(frameLoop);
      const dt = last ? (t - last) / 1000 : 0;
      last = t;
      const pad = pads ? nav.navigator?.getGamepads?.()[0] : undefined;
      if (pad) { pad.buttons.forEach((b, i) => g.feed(`pad:button:${i}`, b.pressed ? 1 : 0)); pad.axes.forEach((a, i) => g.feed(`pad:axis:${i}`, a)); }
      g.advance(dt);
      if (t - paint >= gap || g.status !== "playing") { paint = t; setFrame(g.frame()); flush(); }
    };
    raf = requestAnimationFrame(frameLoop);
    return () => cancelAnimationFrame(raf);
  }, [playing, g, still]); // eslint-disable-line react-hooks/exhaustive-deps -- flush and binds only read refs and the fixed game
  useEffect(() => { // keys (web) and tilt
    if (!playing) return;
    const off: (() => void)[] = [];
    if (isWeb()) {
      const keys = new Set(binds.filter((b) => b.startsWith("key:")).map((b) => b.slice(4)));
      const on = (down: boolean) => (e: KeyboardEvent) => {
        const el = e.target as HTMLElement | null;
        if (!keys.has(e.key) || el?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName ?? "") || (down && e.repeat)) return;
        e.preventDefault();
        g.feed(`key:${e.key}`, down ? 1 : 0);
      };
      const d = on(true), u = on(false), win = globalThis as unknown as Window;
      win.addEventListener("keydown", d); win.addEventListener("keyup", u);
      off.push(() => { win.removeEventListener("keydown", d); win.removeEventListener("keyup", u); });
      if (binds.some((b) => b.startsWith("tilt:"))) {
        const m = (e: DeviceMotionEvent) => { const a = e.accelerationIncludingGravity; if (a) { g.feed("tilt:x", (a.x ?? 0) / 9.81); g.feed("tilt:y", (a.y ?? 0) / 9.81); } };
        win.addEventListener("devicemotion", m);
        off.push(() => win.removeEventListener("devicemotion", m));
      }
    } else if (binds.some((b) => b.startsWith("tilt:"))) {
      let stop: (() => void) | undefined, gone = false;
      void device.accelerometer(33, ({ x, y }) => { g.feed("tilt:x", x); g.feed("tilt:y", y); }).then((s) => { if (gone) s(); else stop = s; }, () => undefined);
      off.push(() => { gone = true; stop?.(); });
    }
    return () => { off.forEach((f) => f()); binds.forEach((b) => g.feed(b, 0)); }; // let go while paused: nothing stays held
  }, [playing, g]); // eslint-disable-line react-hooks/exhaustive-deps

  const at2 = (e: unknown) => at(e as Point) ?? [0, 0];
  const world = (e: unknown) => g.toWorld(at2(e)[0], at2(e)[1], w);
  const down = (e: unknown) => {
    if (g.status === "ready" || g.status === "paused") { g.start(); setStatus(g.status); return; }
    const [x, y] = at2(e);
    touch.current = { x, y, t: Date.now() };
    const p = world(e);
    g.point("drag", p[0], p[1]); g.feed("drag", 1);
  };
  const move = (e: unknown) => { if (touch.current) { const p = world(e); g.point("drag", p[0], p[1]); } };
  const up = (e: unknown) => {
    const t = touch.current;
    touch.current = null;
    g.feed("drag", 0);
    if (!t) return;
    const [x, y] = at2(e), d = gesture(x - t.x, y - t.y, Date.now() - t.t);
    if (d) g.pulse(d, world(e));
  };
  const restart = () => { g.restart(); g.start(); setFrame(g.frame()); flush(); cb.current.onScore(0); };
  const toggle = () => {
    if (status === "won" || status === "lost") return restart();
    if (status === "playing") g.pause(); else g.start();
    setStatus(g.status);
  };

  const scale = w / frame.w, { cmds, svgs } = useMemo(() => frameCmds(frame, ok), [frame, ok]);
  const word = status === "ready" ? "Play" : status === "playing" ? "Pause" : status === "paused" ? "Resume" : "Play again";
  return (
    <View style={{ width: w }}>
      <View accessible accessibilityRole="image" accessibilityLabel={`${label}. ${line}`} style={{ width: w, height: Math.round(frame.h * scale), borderRadius: theme.radius, overflow: "hidden" }}
        {...({ onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up } as object)}>
        <Canvas style={{ width: w, height: Math.round(frame.h * scale) }} pointerEvents="none">
          <Fill color={frame.background} />
          <Group transform={[{ scale }, { translateX: -frame.camera[0] }, { translateY: -frame.camera[1] }]}>
            <Scene cmds={cmds} font={font} />
            {svgs.map((s) => <Sprite key={s.id} s={s} hosts={hosts} />)}
          </Group>
        </Canvas>
      </View>
      <View style={{ flexDirection: "row", gap: theme.space(2), alignItems: "center", paddingTop: theme.space(2) }}>
        <Btn label={word} onPress={toggle} strong />
        <Btn label="Restart" onPress={restart} />
        <Text importantForAccessibility="no-hide-descendants" aria-hidden style={{ color: c.muted, flex: 1 }}>{g.brief()}</Text>
        <Text accessibilityLiveRegion="polite" numberOfLines={1} /* unwrapped: in a 1 px box it would stand a letter a line */ style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", opacity: 0 }}>{line}</Text>
      </View>
    </View>
  );
}
