// The Board engine's registration with the Games hub: its sealed-game entry and the list of games it plays (games/board/catalog.json, made by build.mjs from games/board/games/*.board.json).
import entry from "./entry.json";
import games from "./catalog.json";
import type { Engine } from "../catalog";

export const board: Engine = { id: "board", name: "Board", entry, games: games as Engine["games"] };
