// @no-shell
// The app's bundled catalog (packages/ai/family.gen.ts) matches catalog/: run `npx tsx scripts/family-gen.mts` after editing a part or template.
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { render, renderWords } from "../scripts/family-gen.mjs";

it("family.gen.ts is up to date", () => { expect(readFileSync("packages/ai/family.gen.ts", "utf8") === render()).toBe(true); });
it("family.words.gen.ts is up to date", () => { expect(readFileSync("packages/ai/family.words.gen.ts", "utf8") === renderWords()).toBe(true); });
it("app-spec.schema.json is up to date", async () => { const { renderSchema } = await import("../scripts/family-gen.mjs"); expect(readFileSync("packages/spec/app-spec.schema.json", "utf8") === renderSchema()).toBe(true); });
