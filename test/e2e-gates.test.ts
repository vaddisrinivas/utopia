// Every browser spec is run by a gate (npm run e2e, e2e:more, or the `apps` project), or test/e2e/ungated.json says why not.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const scripts = (JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }).scripts;
const names = ["apps", ...[...`${scripts.e2e} ${scripts["e2e:more"]}`.matchAll(/--project='?([\w*-]+)/g)].map((m) => (m[1].startsWith("matrix") ? "journeys" : m[1]))]; // the matrix:<column> projects all run journeys.spec.ts
const gated = (spec: string) => names.some((n) => (n.endsWith("*") ? spec.startsWith(n.slice(0, -1)) : n === spec));
const why = JSON.parse(readFileSync("test/e2e/ungated.json", "utf8")) as Record<string, string>;
const specs = readdirSync("test/e2e").filter((f) => f.endsWith(".spec.ts")).map((f) => f.slice(0, -8));

describe("browser specs and the gates", () => {
  it("each spec is gated or has its reason, never both", () => {
    expect(specs.filter((s) => gated(s) === s in why)).toEqual([]);
  });
  it("names no spec that is gone", () => expect(Object.keys(why).filter((s) => !specs.includes(s))).toEqual([]));
});
