// Reading and writing keeps what it doesn't understand (U063): extension keys and unknown keys survive every tool that rewrites an app file.
import { compile } from "../scripts/lib/catalog";
import { readFileSync, readdirSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canonical, rename } from "../packages/spec/src/refactor";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { parsePack } from "../packages/device/pack";
import { isExtensionKey } from "../packages/runtime/authoring";

const jobs = compile(JSON.parse(readFileSync("apps/client-jobs.utopia.json", "utf8")));
const ext = fc.stringMatching(/^x-[a-z]{1,6}-[a-z]{1,8}$/), dns = fc.stringMatching(/^[a-z]{2,6}\.[a-z]{2,6}\.[a-z]{2,8}$/);
const json = fc.jsonValue({ maxDepth: 3 }).map((v) => JSON.parse(JSON.stringify(v))); // as a file holds it (-0 is 0)
const pack = { id: "p", name: "P", icon: "box", description: "d", apps: ["habits"], folder: "F", rules: [] };

describe("round trips keep unknown and extension keys", () => {
  it("extension keys: x-<vendor>-name and reverse-DNS are recognised, plain words are not", () => {
    fc.assert(fc.property(ext, dns, (a, b) => isExtensionKey(a) && isExtensionKey(b)));
    ["permision", "x-", "x-acme", "com", "Mixed"].forEach((k) => expect(isExtensionKey(k)).toBe(false));
  });
  it("an app with extension keys anywhere in utopia stays valid and survives parse, canonical and a rename unchanged", () => {
    fc.assert(fc.property(fc.array(fc.tuple(fc.oneof(ext, dns), json), { minLength: 1, maxLength: 4 }), (extra) => {
      const app = { ...jobs, utopia: { ...jobs.utopia, ...Object.fromEntries(extra) } }, kept = Object.fromEntries(Object.entries(app.utopia).filter(([k]) => isExtensionKey(k)));
      expect(check(app)).toEqual([]);
      expect(JSON.parse(JSON.stringify(parsePackage(app)))).toEqual(app);
      const c = canonical(app) as typeof app, r = rename(app, { kind: "action", from: Object.keys(jobs.utopia.actions)[0], to: "renamedOne" }).app as typeof app;
      for (const out of [c, r]) expect(Object.fromEntries(Object.entries(out.utopia).filter(([k]) => isExtensionKey(k)))).toEqual(JSON.parse(JSON.stringify(kept)));
      expect(canonical(c)).toEqual(c);
    }), { numRuns: 40 });
  });
  it("every app in apps/ is unchanged by canonical → JSON → canonical, in content", () => {
    for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json")).slice(0, 120)) {
      const a = JSON.parse(readFileSync(`apps/${f}`, "utf8"));
      expect(JSON.parse(JSON.stringify(canonical(a))), f).toEqual(a);
    }
  });
  it("a pack keeps its own keys, without warnings, and still drops and says so for plain unknown ones", () => {
    const { pack: p, warnings } = parsePack({ ...pack, "x-acme-tier": { gold: true }, "com.acme.note": 1, mood: "x" }, "p");
    expect(p.ext).toEqual({ "x-acme-tier": { gold: true }, "com.acme.note": 1 });
    expect(warnings).toEqual([expect.stringContaining('"mood"')]);
    expect(parsePack(pack, "p").pack.ext).toBeUndefined();
  });
});
