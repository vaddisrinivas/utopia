// H061: the app-file schema (spec 2, bundled) is published at stable versioned URLs, each copy naming itself.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { specFiles } from "../scripts/spec-urls.mjs";
import { bundleV2 } from "../packages/spec/src/validate";

const schema = JSON.stringify(bundleV2()), version = JSON.parse(readFileSync("packages/spec/package.json", "utf8")).version as string;
type F = { path: string; text: string };

describe("schema URLs", () => {
  it("writes v<major>, v<major.minor> and the exact release", () => {
    const [maj, min] = version.split(".");
    const files = specFiles(schema, version, "https://apps.example.com") as F[];
    expect(files.map((f) => f.path)).toEqual([`spec/v${maj}.json`, `spec/v${maj}.${min}.json`, `spec/v${version}.json`]);
    for (const f of files) expect(JSON.parse(f.text)).toMatchObject({ $id: `https://apps.example.com/${f.path}`, "x-version": version, title: expect.any(String) });
  });
  it("without a domain it keeps the schema's own id", () => {
    expect(JSON.parse((specFiles(schema, version) as F[])[0].text).$id).toBe(JSON.parse(schema).$id);
  });
});
