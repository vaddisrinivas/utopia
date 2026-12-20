import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020";
import { describe, expect, it } from "vitest";

const schema = JSON.parse(readFileSync("docs/contracts/app.file/latest.schema.json", "utf8"));
const ok = new (Ajv2020 as unknown as typeof import("ajv").default)({ allErrors: true, strict: false }).compile(schema);
const golden = JSON.parse(readFileSync("contracts/goldens/app.file/2.13.0/assistant.json", "utf8"));
const with_ = (a: unknown) => ({ ...golden, utopia: { ...golden.utopia, assistant: a } });

describe("utopia.assistant (app.file 2.13.0)", () => {
  it("accepts a prompt and skills, and a file without it", () => {
    expect(ok(golden)).toBe(true);
    const { assistant: _a, ...rest } = golden.utopia;
    expect(ok({ ...golden, utopia: rest })).toBe(true);
  });
  it("rejects over-size text, bad names, more than 8 skills and unknown keys", () => {
    expect(ok(with_({ prompt: "a".repeat(4001) }))).toBe(false);
    expect(ok(with_({ skills: [{ name: "Bad Name", body: "x" }] }))).toBe(false);
    expect(ok(with_({ skills: Array.from({ length: 9 }, (_, i) => ({ name: `s${i}`, body: "x" })) }))).toBe(false);
    expect(ok(with_({ extra: 1 }))).toBe(false);
  });
});
