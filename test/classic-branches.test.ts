// The SVG svgBoard() draws today, every branch: tiny boards, one element per line.
import { describe, expect, it, vi } from "vitest";
import { svgBoard } from "../games/board/src/classic.js";

vi.mock("board:worker", () => ({ default: "" })); // made by the game's build

type O = Record<string, any>;
const NONE = { sel: -1, targets: [], origins: [], colors: ["#ffffff", "#000000"] };
/** The elements after the fixed <svg> and <defs> head and the two backgrounds, one per line. */
const draw = (mod: O, view: O, over: { module?: string; game?: O; ui?: O } = {}): string[] => {
  const out: string = svgBoard(mod, view, { name: "G", rules: { module: over.module ?? "m" }, players: {}, ...over.game }, { ...NONE, ...over.ui });
  return out.slice(out.indexOf("</defs>") + 7, -"</svg>".length).replaceAll("><", ">\n<").split("\n");
};
const squares = (cells: O[], over: O = {}) => ({ cells, last: [], check: -1, ...over });

describe("svgBoard", () => {
  it("the frame: size, escaped name, the look's colours", () => {
    const view = squares([{ k: "hole", c: 0 }]);
    const svg = (style: string, look?: O) => (svgBoard({ cols: 1, rows: 1, style }, view, { name: `A<&>"`, rules: { module: "m" }, players: {}, look }, NONE) as string).replace(/<defs>.*<\/defs>/, "\n").replaceAll("><", ">\n<");
    for (const style of ["squares", "pits", "boxes", "points"]) expect(svg(style)).toMatchSnapshot(style);
    expect(svg("boxes", { squares: ["#111111", "#222222"], frame: "#333333", accent: "#444444" })).toMatchSnapshot("own look");
  });

  it("squares: shades, hints, lines and file letters", () => {
    const view = squares([{ c: 0, hl: true }, { c: 1 }]);
    expect(draw({ cols: 2, rows: 1, style: "squares" }, view)).toMatchSnapshot("plain");
    expect(draw({ cols: 2, rows: 1, style: "squares" }, view, { module: "mnk" })).toMatchSnapshot("ruled");
    expect(draw({ cols: 2, rows: 1, style: "squares" }, view, { module: "reversi" })).toMatchSnapshot("reversi ruled");
    expect(draw({ cols: 3, rows: 3, style: "ultimate" }, view)).toMatchSnapshot("ultimate");
    expect(draw({ cols: 2, rows: 1, style: "squares" }, view, { module: "chess" }).filter((l) => l.startsWith("<text"))).toMatchSnapshot("letters");
  });

  it("pieces of every kind, the selected one raised", () => {
    const kinds = ["P", "R", "B", "N", "Q", "K", "man", "king", "stone", "disc", "x", "o", "nah"];
    const view = squares(kinds.map((t, i) => ({ c: 0, p: { t, s: i % 2 } })));
    expect(draw({ cols: 13, rows: 1, style: "squares" }, view, { ui: { sel: 0 } })).toMatchSnapshot("squares");
    expect(draw({ cols: 1, rows: 1, style: "squares" }, squares([{ c: 0, p: { t: "disc", s: 0 } }]), { module: "reversi" }).filter((l) => l.includes("<circle"))).toMatchSnapshot("reversi disc");
  });

  it("points: morris and go lines, dots", () => {
    const view = squares([{ k: "pt" }, { k: "pt", hl: true }, { k: "no" }]);
    expect(draw({ cols: 3, rows: 1, style: "points" }, view, { module: "morris" })).toMatchSnapshot("morris");
    expect(draw({ cols: 3, rows: 1, style: "points" }, view)).toMatchSnapshot("go");
  });

  it("pits and stores with their seeds", () => {
    const view = squares([{ k: "store", n: 2, o: 1 }, { k: "pit", n: 1 }, { k: "pit" }, { k: "store", o: 0 }, { k: "no" }]);
    expect(draw({ cols: 2, rows: 3, style: "pits" }, view)).toMatchSnapshot();
    const full = draw({ cols: 1, rows: 1, style: "pits" }, squares([{ k: "pit", n: 40 }]));
    expect([full.filter((l) => l.includes('fill="#efe3c8"')).length, full.filter((l) => l.includes('r="7"')).length]).toEqual([36, 36]);
  });

  it("boxes: taken boxes, edges, dots", () => {
    const view = squares([{ k: "box", o: 0 }, { k: "box", o: 1 }, { k: "box" }, { k: "h", o: 0 }, { k: "v" }, { k: "dot" }]);
    expect(draw({ cols: 6, rows: 1, style: "boxes" }, view, { game: { players: { names: ["<ann"] } } })).toMatchSnapshot("names");
    expect(draw({ cols: 1, rows: 1, style: "boxes" }, squares([{ k: "box", o: 0 }])).filter((l) => l.startsWith("<text"))).toMatchSnapshot("no names");
  });

  it("marks: last move, check, selection, origins, targets, won sub-boards", () => {
    const view = squares([{ c: 0, p: { t: "x", s: 0 } }, { c: 1 }], { last: [-1, 9, 1], check: 0, boards: [-1, 0, 1, 2] });
    for (const style of ["squares", "points", "boxes"]) expect(draw({ cols: 2, rows: 1, style }, view, { ui: { sel: 1, origins: [0], targets: [0, 1] } })).toMatchSnapshot(style);
    expect(draw({ cols: 1, rows: 1, style: "squares" }, { cells: [], check: -1 })).toEqual([expect.stringContaining("<rect")]);
  });
});
