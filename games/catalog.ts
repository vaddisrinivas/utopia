// The one catalog of every game from every engine (docs: games/README.md). The Games hub reads ENGINES; an engine adds itself with one line here.
import { board } from "./board/catalog";
import { party } from "./party/catalog";

export type Kind = "2D" | "3D" | "AR" | "VR";
/** One playable game: a Board game file, a Tap game, and so on. `players.min` 1 means it can be played alone (against the AI or for a score). */
export type CatalogGame = {
  id: string; name: string; tagline: string; kinds: Kind[];
  players: { min: number; max: number };
  online: boolean;
  /** a colour for the game's card */
  accent?: string;
};
/** An engine is a sealed web game (ADR 0026) that plays many games. `entry` is its games/<engine>/entry.json; the hub opens it with `?pick=<game id>`, which the engine reads from its save slot. */
export type Engine = { id: string; name: string; entry: { name: string; repo: string }; games: CatalogGame[] };

export const ENGINES: Engine[] = [board, party];
