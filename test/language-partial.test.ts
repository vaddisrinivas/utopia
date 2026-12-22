import { describe, expect, it } from "vitest";
import { PARTIAL_BELOW, wordCoverage } from "../src/shell/strings/tables";
import more from "../src/shell/strings/words/more.json";

describe("language picker Partial mark", () => {
  it("measures coverage from the words catalogs: English is whole, a catalog missing most of more.json is below the line", async () => {
    expect(await wordCoverage("en")).toBe(1);
    expect(more.length).toBeGreaterThan(0);
    const ru = await wordCoverage("ru");
    expect(ru).toBeGreaterThanOrEqual(0);
    expect(ru).toBeLessThan(PARTIAL_BELOW);
  });
});
