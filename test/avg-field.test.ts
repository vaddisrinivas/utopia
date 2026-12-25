// @no-shell
// Whether an average of a number means anything is said by the field, not guessed from its name.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compose, type Variant } from "../scripts/lib/familygen.mjs";

const spec = JSON.parse(readFileSync("specs/apps/stamp-album.spec.json", "utf8")) as { variant: Variant; extras?: object };
const has = (field: object) => {
  const s = JSON.parse(JSON.stringify(spec)) as { variant: Variant; extras?: object };
  delete s.extras;
  Object.assign(s.variant.fields.find((f) => f.type === "number")!, { avg: undefined }, field);
  return JSON.stringify(compose(s.variant)).includes('"st_avg"');
};

describe("average tile", () => {
  it("goes by the field's avg, whatever its name", () => {
    expect(has({ key: "year" })).toBe(true);
    expect(has({ key: "year", avg: false })).toBe(false);
    expect(has({ key: "score", avg: false })).toBe(false);
  });
});
