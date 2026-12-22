// ADR 0048: schemas the shell validates with at boot are precompiled (scripts/validators-build.mjs), because the web CSP has no 'unsafe-eval' and Ajv's runtime compile is `new Function`.
// The precompiled validators must answer exactly as runtime Ajv does, over every contract golden and some broken copies.
import { readdirSync, readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import * as pre from "../packages/util/validators.gen.js";
import { SCHEMAS, build } from "../scripts/validators-build.mjs";
import { ed25519 } from "@noble/curves/ed25519.js";
import { manifestProblems, signManifest } from "@utopia/runtime/package";
import { validateScene } from "@utopia/scene";

const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const goldens: [string, unknown][] = readdirSync("contracts/goldens").flatMap((id) => readdirSync(`contracts/goldens/${id}`).filter((v) => /^\d/.test(v)).flatMap((v) => readdirSync(`contracts/goldens/${id}/${v}`).map((f) => [`${id}@${v}/${f}`, read(`contracts/goldens/${id}/${v}/${f}`)] as [string, unknown])));
const manifest = signManifest({ id: "demo.hello", kind: "app", version: "1.0.0", pluginApi: 1, entry: "app.json", files: [{ path: "app.json", sha256: "a".repeat(64), size: 2 }] }, ed25519.utils.randomSecretKey());
const scene = { version: 1, mode: "3d", entities: [{ id: "a", kind: "shape", shape: "box", transform: { position: [0, 1, 0] } }, { id: "b", kind: "group" }] };
const good: [string, unknown][] = [["a manifest", manifest], ["a scene", scene]];
const broken = (d: unknown): unknown[] => d && typeof d === "object" ? [{}, [], null, { ...(d as object), version: 99, kind: "nope", entities: "x" }, { ...(d as object), extra: 1 }] : [d];

describe("precompiled validators (no eval)", () => {
  it("packages/util/validators.gen.js is current: run `node scripts/validators-build.mjs`", () => expect(readFileSync("packages/util/validators.gen.js", "utf8")).toBe(build()));
  it("contains no code that evals at run time", () => expect(readFileSync("packages/util/validators.gen.js", "utf8").replace(/^\/\/.*$/gm, "")).not.toMatch(/new Function|\beval\(|require\(/));
  for (const [name, file] of Object.entries(SCHEMAS) as [keyof typeof pre, string][]) {
    it(`${name}: same verdict and same errors as runtime Ajv on every golden and broken copy of each`, () => {
      const runtime = new Ajv2020({ allErrors: true, strict: false }).compile(read(file));
      const docs = [...good, ...goldens].flatMap(([n, d]) => [[n, d], ...broken(d).map((b, i) => [`${n} broken ${i}`, b])] as [string, unknown][]);
      expect(docs.length).toBeGreaterThan(100);
      let accepted = 0;
      for (const [n, d] of docs) {
        const a = runtime(d), b = (pre[name] as (x: unknown) => boolean)(d);
        expect(b, n).toBe(a);
        if (a) accepted++;
        else expect((pre[name] as { errors: unknown }).errors, n).toEqual(runtime.errors);
      }
      expect(accepted, "a good document is accepted").toBeGreaterThan(0);
    });
  }
  it("the scene and manifest checks the app calls use them", () => {
    expect(validateScene(scene).ok).toBe(true);
    expect(validateScene({ ...scene, mode: "nope" }).ok).toBe(false);
    expect(manifestProblems(manifest)).toEqual([]);
    expect(manifestProblems({})).not.toEqual([]);
  });
});
