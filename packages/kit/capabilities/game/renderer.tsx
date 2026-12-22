// The Game component: a whole game as JSON (docs/guide/games.md). This file is the cheap half the catalog loads at start; the engine, planck and Skia load the first time a screen shows a game.
import { lazy, Suspense, useContext, useMemo } from "react";
import { Text, View } from "react-native";
import { skiaReady } from "@utopia/native/skiaReady";
import { gameProblems, type GameDef } from "@utopia/blocks/gameDef";
import { isWeb } from "@utopia/util/platform";
import { isHaptic, type HapticKind } from "@utopia/util/feel";
import { Guard } from "@utopia/core/Guard";
import { KitHosts, useLoadable } from "@utopia/core/kit";
import { useReduceMotion } from "@utopia/core/motion";
import type { ComponentRenderer } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";
import { withCtx } from "@utopia/kit/components/draw";

const GameView = lazy(() => skiaReady().then(() => import("./GameView")));
/** What a game sound entry may add to its tone or file: a buzz and/or spoken text (ADR 0083 args, ADR 0087). */
const KINDS = ["light", "medium", "heavy", "success", "warning", "error", "select"] as const satisfies readonly HapticKind[]; // test/feel.test.ts checks every one is in the feel table
export type Cue = { haptic?: (typeof KINDS)[number] | number[]; speak?: string | { text: string; lang?: string; rate?: number; pitch?: number } };
export type CueOp = { native: "haptic" | "speak"; args: object };
/** The native ops one sound entry asks for; anything malformed is dropped (a cue must never break a game). */
export function cueOps(s: unknown): CueOp[] {
  const c = (s ?? {}) as Cue, out: CueOp[] = [];
  if (isHaptic(c.haptic)) out.push({ native: "haptic", args: { kind: c.haptic } });
  else if (Array.isArray(c.haptic) && c.haptic.length <= 32 && c.haptic.every((n) => typeof n === "number" && n >= 0)) out.push({ native: "haptic", args: { pattern: c.haptic } });
  const t = typeof c.speak === "string" ? { text: c.speak } : c.speak;
  if (t && typeof t.text === "string" && t.text && t.text.length <= 4000) out.push({ native: "speak", args: t });
  return out;
}
const can = !(isWeb() && typeof WebAssembly === "undefined");
const Note = ({ children }: { children: string }) => <Text style={{ color: theme.color.muted }}>{children}</Text>;

/** Game: `game` is the whole game as data (never resolved as the app's own expressions: its rules run in the game); `score` and `level` are bound to app data, `onEnd` is an action that gets `score`, `outcome`, `level` and `time`. */
const GameBlock: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), ok = useLoadable(), still = useReduceMotion(), w = node.number(def.width) ?? 320;
  const key = JSON.stringify(def.game ?? null), game = useMemo(() => JSON.parse(key) as GameDef, [key]), bad = useMemo(() => gameProblems(game)[0], [game]);
  if (!can) return <Note>{"Games aren't available here"}</Note>;
  if (bad) return <Note>{`Game: ${bad}`}</Note>;
  const label = def.label ? node.string(def.label) : "Game";
  return (
    <View style={[{ width: w }, node.style]} {...node.a11y}>
      <Guard note="Games aren't available here"><Suspense fallback={null}>
        <GameView game={game} w={w} label={label} still={still} hosts={hosts} ok={ok} level={node.number(def.level) ?? 0} autoplay={def.autoplay !== false}
          onScore={(n) => def.score && node.write(def.score, n)} onLevel={(n) => def.level && node.write(def.level, n)}
          onEnd={(e) => def.onEnd && node.dispatch(withCtx(def.onEnd, { score: e.score, outcome: e.outcome, level: e.level, time: e.time }))} />
      </Suspense></Guard>
    </View>
  );
};
export const GAME = { Game: GameBlock };
