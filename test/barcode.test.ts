// @no-shell
import { describe, expect, it } from "vitest";
import { barcode } from "@utopia/blocks/barcode";
import { utopiaFunctions as U } from "@utopia/runtime/functions";

describe("barcodes", () => {
  it("draws 1D and 2D codes as SVG", () => {
    for (const kind of ["code128", "ean13", "ean8", "upca", "code39", "itf", "qr", "datamatrix", "pdf417", "aztec"]) {
      const v = { ean13: "5901234123457", ean8: "96385074", upca: "036000291452", itf: "1234567890" }[kind] ?? "ABC-123";
      expect(barcode(kind, v), kind).toMatch(/^<svg[\s>]/);
    }
  });
  it("is deterministic and the text option adds the printed value", () => {
    expect(barcode("code128", "ABC-123")).toBe(barcode("code128", "ABC-123"));
    expect(barcode("code128", "ABC-123", true).length).toBeGreaterThan(barcode("code128", "ABC-123").length);
    expect(barcode("QR", "https://example.com")).toContain("<path");
  });
  it("answers an empty string for an unknown kind, no value, or a value the kind can't hold", () => {
    expect(barcode("nope", "x")).toBe("");
    expect(barcode("qr", "")).toBe("");
    expect(barcode("ean13", "not digits")).toBe("");
    expect(barcode("ean13", "5901234123450")).toBe(""); // wrong check digit
  });
  it("is a formula for the Svg component", () => expect(U.barcode.run({ kind: "code128", value: "X1" }, {} as never)).toMatch(/^<svg/));
});
