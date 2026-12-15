// The app schema has one address (the contract app.file's), so its parts name each other by bundle-local ids and no second domain exists.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bundleV2, validatorV2 } from "../packages/spec/src/validate";

const hosts = (v: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(v)) v.forEach((x) => hosts(x, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if ((k === "$id" || k === "$ref") && typeof x === "string") { const h = /^https?:\/\/([^/]+)/.exec(x)?.[1]; if (h) out.add(h); } else hosts(x, out); }
  return out;
};

describe("app schema ids", () => {
  it("point only at standards or stay inside the bundle", () => {
    const parts = bundleV2() as { $defs: Record<string, unknown> };
    expect([...hosts(parts)].sort()).toEqual(["a2ui.org", "json-schema.org"]); // A2UI's own schemas and the JSON Schema meta-schema
    expect(Object.keys(parts.$defs).filter((k) => k.includes(".") && !/^https:\/\/a2ui\.org\//.test(k)).every((k) => /^[\w.-]+\.(schema|catalog)\.json$/.test(k))).toBe(true);
  });
  it("the published latest schema is the bundle, with its own address as $id", () => {
    const pub = JSON.parse(readFileSync("docs/contracts/app.file/latest.schema.json", "utf8")), { $id: _a, ...rest } = pub, { $id: _b, ...mine } = bundleV2() as { $id: string };
    expect(rest).toEqual(JSON.parse(JSON.stringify(mine)));
  });
  it("a bad file is still refused through the relative references", () => {
    expect(validatorV2()({ spec: "2", name: "x", description: "", messages: [], utopia: { id: "x", permissions: { grants: ["nope"] } } }).join("\n")).toMatch(/permissions/);
  });
});
