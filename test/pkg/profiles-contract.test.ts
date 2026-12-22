// @utopia/profiles contract: every shipped build profile passes the profile validator (scripts/profile.ts), and the shell-hide profile is well formed.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { profileErrors, profileSchema } from "../../scripts/profile";

const presets = readdirSync("profiles").filter((f) => f.endsWith(".json") && f !== "profile.schema.json").sort();
const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));

describe("profiles/*.json", () => {
  it("has presets", () => expect(presets.length).toBeGreaterThan(0));
  for (const f of presets) it(`${f} validates`, () => {
    const p = json(`profiles/${f}`);
    expect(profileErrors(p)).toEqual([]);
    expect(profileSchema.safeParse(p).success).toBe(true);
  });
  it("profile.schema.json parses and describes an object", () => expect(json("profiles/profile.schema.json")).toMatchObject({ type: "object" }));
  it("rejects an unknown key (strict)", () => expect(profileErrors({ nope: 1 })).not.toEqual([]));
});

describe("packages/profiles/slim.json", () => {
  const slim = json("packages/profiles/slim.json");
  it("names itself, says why, and hides screens by id", () => {
    expect(slim.id).toBe("slim");
    expect(typeof slim.about).toBe("string");
    expect(Array.isArray(slim.hide) && slim.hide.every((h: unknown) => typeof h === "string")).toBe(true);
  });
});
