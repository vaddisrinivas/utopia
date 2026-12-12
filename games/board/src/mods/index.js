// Rule modules: the small named pieces of code behind classic games (ADR 0028: rules that would turn the JSON schema into a programming language live here, once, reviewed).
// A game file names its module and passes options: { "rules": { "module": "chess", "options": {} } }. The JSON keeps everything else (board look, text, theme).
//
// A module is a pure factory: make(options) -> mod. A "core" is the plain JSON-serialisable state (arrays, numbers, strings); a function never mutates its input.
//
//   mod = {
//     cols, rows,                  // the grid the board is drawn on; cell index = y * cols + x, y = 0 is the top row (seat 0 sits at the bottom)
//     style,                       // "squares" | "points" | "pits" | "boxes" | "ultimate": how 2D and 3D draw it
//     init() -> core,
//     seat(core) -> 0 | 1          // who moves (after the game ends: whoever would have moved)
//     moves(core) -> int[][]       // every legal move; [] when the game is over. A move is a list of cell indexes the player picks one after another
//                                  // (a piece then where it goes; a checkers jump is its whole path; a placement is one cell). Pass = [-1]. Never mutated.
//     play(core, move) -> core     // a new core; throws on an illegal move
//     end(core) -> null | { winners: number[], score: number[], why: string }   // winners = both seats for a draw
//     view(core) -> { cells: Cell[cols*rows], last?: int[], check?: int }       // what to draw
//     eval(core, seat) -> number   // heuristic for the AI, higher is better for `seat`; need not handle finished games (the AI asks end() first)
//     text(core, move) -> string   // a short move name for a log, e.g. "e2-e4"
//     pick?(core, prefix) -> string[] | null   // only when the NEXT element of a move after `prefix` is a choice index rather than a cell (chess promotion): its labels
//     ai?: "search" | "mcts"       // which search the AI uses (default "search": alpha-beta; "mcts" for go-like games)
//   }
//   Cell = { k: "sq"|"pt"|"hole"|"dot"|"h"|"v"|"box"|"pit"|"store", c?: 0|1 (square shade, 0 = dark), p?: { s: seat, t: string }, n?: number, o?: seat, hl?: 1 }
//     sq: a square; pt: a point where lines cross (go, morris); hole: nothing here; dot/h/v: dots and boxes (h/v are edges, `o` = the seat that drew it, absent when undrawn);
//     box: a box (`o` = owner); pit: a mancala pit with `n` seeds; store: a mancala store with `n` seeds; p: a piece { s: owner seat, t: kind e.g. "K" "Q" "R" "B" "N" "P" "man" "king" "stone" "disc" "x" "o" }.
import boxes from "./boxes.js";
import chess from "./chess.js";
import draughts from "./draughts.js";
import go from "./go.js";
import mancala from "./mancala.js";
import mnk from "./mnk.js";
import morris from "./morris.js";
import reversi from "./reversi.js";
import ultimate from "./ultimate.js";

export const MODULES = { boxes, chess, draughts, go, mancala, mnk, morris, reversi, ultimate };
export const makeModule = (name, options = {}) => MODULES[name](options);
