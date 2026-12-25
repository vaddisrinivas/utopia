// @no-shell
// A2UI number functions read grouped numbers ("1,200", "1,00,000") as the rest of the app does; everything else is read as before (ADR 0121).
import { expect, it } from "vitest";
import { basicFunctions } from "@utopia/a2ui/functions";
import { amountText } from "@utopia/util/decimal";

const run = (fn: string, args: Record<string, unknown>) => basicFunctions[fn].run(args, { locale: "en-US" } as never);
const shown = (n: number) => new Intl.NumberFormat("en-US").format(n);

it("reads western and Indian grouping", () => {
  for (const x of ["1,234", "1,234.5", "1,234,567", "-1,234", "1,00,000", "12,34,567.5"]) {
    const n = Number(amountText(x));
    expect(run("formatNumber", { value: x }), x).toBe(shown(n));
    expect(run("numeric", { value: x, min: n, max: n }), x).toEqual({ valid: true });
  }
});
it("reads everything else as before", () => {
  for (const x of ["12,50", "1,23", "12,3456", "abc", ""]) {
    expect(run("formatNumber", { value: x }), x).toBe(shown(NaN));
    expect(run("numeric", { value: x }), x).toMatchObject({ code: "NOT_A_NUMBER" });
  }
  expect(run("formatNumber", { value: 1234.5 })).toBe("1,234.5");
});
