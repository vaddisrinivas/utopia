// The Game component: a whole game as JSON (docs/guide/games.md). This file is the cheap half the catalog loads at start; the engine, planck and Skia load the first time a screen shows a game.
import { lazy, Suspense, useContext, useMemo } from "react";
import { Text, View } from "react-native";
import { skiaReady } from "../../packages/native/skiaReady";
import { gameProblems, type GameDef } from "../../packages/blocks/gameDef";
import { isWeb } from "../../packages/device/platform";
import { Guard } from "./Guard";
import { KitHosts, useLoadable } from "./kit";
import { useReduceMotion } from "./motion";
import type { ComponentRenderer } from "./Surface";
import { theme } from "./theme";
import { withCtx } from "./draw";

const GameView = lazy(() => skiaReady().then(() => import("./GameView")));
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
