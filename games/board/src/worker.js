// The AI as a Web Worker: it replays the game from its move log and answers with the AI's move. No network, no storage, nothing but the position.
import { chooseMove } from "./ai.js";
import { compile, replay } from "./rules.js";

self.onmessage = (e) => {
  const { id, game, n, seed, moves, level } = e.data;
  self.postMessage({ id, move: chooseMove(replay(compile(game), n, seed, moves), level) });
};
