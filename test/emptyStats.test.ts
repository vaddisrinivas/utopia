import { describe, expect, it } from "vitest";
import { emptyFigure } from "../src/renderer/emptyStats";

describe("emptyFigure", () => {
  it("is true for blank and zero figures", () => {
    for (const v of ["", "0", "0/0", "$0.00", "0%", "€ 0,00", "—"]) expect(emptyFigure(v), v).toBe(true);
  });
  it("is false once any digit or word is real", () => {
    for (const v of ["3", "1/0", "$0.50", "10", "12%", "Open"]) expect(emptyFigure(v), v).toBe(false);
  });
});
