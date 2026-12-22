import type { Input } from "@utopia/spec/src/format";
import { gameProblems } from "@utopia/blocks/gameDef";
import { defineCapability } from "../types";

/** The input a game's bindings read from (`from`: tap, drag, swipe:left, tilt:x, key:ArrowLeft, pad:button:0). */
const inputOf = (from: string): Input => (from.startsWith("tilt") ? "tilt" : from.startsWith("key:") ? "keyboard" : from.startsWith("pad:") ? "gamepad" : "touch");

export default defineCapability({
  name: "game",
  order: 10,
  components: {
    Game: {
      doc: "A whole game as data: `game` holds `world` (size, background, gravity, camera follow), `entities` (sprite shape, glyph, path, svg or image; position, velocity, size, `tags`, a physics `body`, `values`), `templates`, `levels`, `input` bindings (tap, swipe, drag, tilt, keys, gamepad) and `rules` (`every` tick or seconds, `on` collide or input, `when` a condition) whose effects set values, spawn, remove, play a sound, add score, win, lose or go to a level. Rules are the app's own expressions, no code. `score` and `level` are bound to app data, `onEnd` gets `score`, `outcome`, `level` and `time` (keep scores in a list). Paused when hidden; pause and restart buttons; `label` is the accessible name. Physics is planck.js, loaded on first use.",
      prompt: "Game(game, width, label, score, level, onEnd) a whole game as data: entities, physics, input, rules, sounds (read the developer skill's Games section; original designs only, no code).",
      after: "Skia",
      canvas: true,
      noRefs: ["game"], // a game's rules read the game's own state (/self, /v/…), not the app's data
      check: (def, { at, suggest }) => gameProblems(def.game, suggest).map((m) => `${at}: game ${m}`), // rules and entities are the game's own data (gameDef.ts), not paths into the app's
    },
  },
  renderer: { from: "packages/kit/capabilities/game/renderer", export: "GAME" },
  skill: "skill.md",
  when: "\\b(games?|arcade|platformer|maze|shooter|racing)\\b|tilt (to|game)|physics",
  fallback: "Games need WebAssembly in the browser; without it the game shows a one-line note instead",
  targets: (def) => {
    const g = def.game as { input?: { from?: unknown }[] } | undefined;
    return { input: [...new Set((Array.isArray(g?.input) ? g.input : []).map((b) => inputOf(String(b?.from ?? ""))))] };
  },
});
