// What's new from a data file per version (NEW1/OBS1).
import { describe, expect, it } from "vitest";
import { whatsNew } from "@utopia/device/whatsnew";
import notes from "../packages/device/whatsnew.json";

const data = { "2.7": [{ icon: "a", title: "old", text: "o" }], "2.8.5": [{ icon: "b", title: "new", text: "n" }] };
describe("whatsNew", () => {
  it("picks the newest notes at or before the version, comparing numbers not text", () => {
    expect(whatsNew("2.8.0", data).release).toBe("2.7");
    expect(whatsNew("2.8.5", data).release).toBe("2.8.5");
    expect(whatsNew("2.10.0", { ...data, "2.9": [] }).release).toBe("2.9");
  });
  it("an older build than every key gets the oldest notes, never nothing", () => {
    expect(whatsNew("1.0.0", data).release).toBe("2.7");
  });
  it("every shipped version has 3 or 4 lines, each with an icon, a title and a text", () => {
    for (const [v, items] of Object.entries(notes)) {
      expect(items.length, v).toBeGreaterThanOrEqual(3);
      expect(items.length, v).toBeLessThanOrEqual(4);
      for (const i of items) for (const k of ["icon", "title", "text"] as const) expect(i[k].length, `${v}.${k}`).toBeGreaterThan(2);
    }
  });
});
