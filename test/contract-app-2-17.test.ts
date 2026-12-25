// app.file 2.17.0 (ADR 0154) adds the names of 24 device actions and `utopia.look` (ADR 0155), nothing else: an app that uses none of them is the same file as before, and one that uses them can say so to an older Utopia.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { autofix } from "@utopia/ai/autofix";
import { check, parsePackage } from "@utopia/runtime/package";
import { LATER_OPS, listNeeds, needsProblem } from "@utopia/spec/src/needs";
import { v1to2, v2to1 } from "@utopia/spec/src/v1to2";
// @ts-expect-error tsx-only script path
import { buildSpec } from "../scripts/spec-build.mts";
// @ts-expect-error tsx-only script path
import { breaks } from "../scripts/contracts.mts";

const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const schema = (v: string) => read(`docs/contracts/app.file/${v}.schema.json`);
const fits = (v: string, doc: unknown) => new Ajv2020({ strict: false }).compile(schema(v))(doc);
const plain = read("contracts/goldens/app.file/2.16.0/sample.json"), using = read("contracts/goldens/app.file/2.17.0/device-actions.json");
/** Every list of allowed action names in a schema. */
const names = (v: string) => schema(v).$defs["actions.schema.json"].$defs.step.$defs.native.properties.name.enum as string[];

describe("app.file 2.17.0", () => {
  it("only adds: nothing 2.16.0 allows is gone, renamed or stricter, and the new names are the device actions", () => {
    expect(breaks(schema("2.16.0"), schema("2.17.0"))).toEqual([]);
    const old = names("2.16.0"), now = names("2.17.0");
    expect(old.filter((n) => !now.includes(n))).toEqual([]);
    expect(now.filter((n) => !old.includes(n)).sort()).toEqual(LATER_OPS);
  });
  it("an app that uses none of them asks for nothing new and still fits 2.16.0, also once saved again", () => {
    const again = v1to2(parsePackage(plain) as never) as { utopia: { needs?: unknown }; $schema?: string };
    expect(again.utopia.needs).toBeUndefined();
    for (const f of [plain, again]) { expect(fits("2.16.0", f)).toBe(true); expect(fits("2.17.0", f)).toBe(true); expect(JSON.stringify(f)).not.toContain("2.17"); }
  });
  it("an app that uses them opens here and needs 2.17.0", () => { expect(check(using)).toEqual([]); expect(fits("2.17.0", using)).toBe(true); expect(fits("2.16.0", using)).toBe(false); });
  it("an app with its own page colours opens here and asks for nothing: an older Utopia draws it with the usual colours", () => {
    const coloured = read("contracts/goldens/app.file/2.17.0/own-colours.json"), again = v1to2(parsePackage(coloured) as never) as { utopia: { look?: unknown; needs?: unknown } };
    expect(check(coloured)).toEqual([]);
    expect(again.utopia.look).toEqual(coloured.utopia.look);
    expect([again.utopia.needs, needsProblem(coloured)]).toEqual([undefined, []]);
    for (const f of [coloured, again]) expect(fits("2.17.0", f)).toBe(true);
    expect(fits("2.17.0", { ...coloured, utopia: { ...coloured.utopia, look: { light: { bg: "red" } } } })).toBe(false);
  });
  it("a Utopia without the action an app needs says that it is too old, and nothing else", () => expect(check({ ...using, utopia: { ...using.utopia, needs: ["native:fromTheFuture"] } })).toEqual(["This app needs a newer Utopia: it uses native:fromTheFuture"]));
});

describe("an app names the later actions it uses in utopia.needs", () => {
  const app = (utopia: object = {}) => ({ ...using, utopia: { ...using.utopia, needs: undefined, ...utopia } });
  const says = 'utopia.needs must list "native:alarmSet", "native:graphLayout", "native:trackStart", so an older Utopia can say what this app lacks';
  it("one sentence names what is missing; `needs` or `wants` satisfies it", () => {
    expect(needsProblem(app())).toEqual([says]);
    expect(needsProblem(app({ needs: ["native:alarmSet"], wants: ["native:graphLayout"] }))).toEqual(['utopia.needs must list "native:trackStart", so an older Utopia can say what this app lacks']);
    expect(needsProblem(using)).toEqual([]);
    expect(needsProblem(plain)).toEqual([]);
  });
  it("every one of the 24 is asked for, in both shapes a file can have", () => { for (const n of LATER_OPS) for (const op of [{ op: "native", name: n }, { native: n }]) expect(needsProblem({ utopia: { actions: { a: [op] } } })[0], n).toContain(`"native:${n}"`); });
  it("utopia-check refuses the file with that sentence, and takes it once listed", () => {
    const dir = mkdtempSync(join(tmpdir(), "needs-")), run = (x: unknown) => { const f = join(dir, "a.utopia.json"); writeFileSync(f, JSON.stringify(x)); const r = spawnSync("node_modules/.bin/tsx", ["packages/tools/bin/utopia-check.mts", "--json", f], { encoding: "utf8" }); return { code: r.status, errors: (JSON.parse(r.stdout) as { level: string; message: string }[]).filter((m) => m.level === "error").map((m) => m.message) }; };
    expect(run(app())).toEqual({ code: 1, errors: [says] });
    expect(run(using)).toEqual({ code: 0, errors: [] });
  }, 60000);
  it("the app maker's repair writes the entries, keeps those there, and leaves other apps alone", () => {
    const made = autofix(v2to1(app({ needs: ["component:Gauge"] })) as { utopia: { needs?: string[] } });
    expect(made.pkg.utopia.needs).toEqual(["component:Gauge", "native:alarmSet", "native:graphLayout", "native:trackStart"]);
    expect(made.fixes.join()).toContain("utopia/needs");
    expect(listNeeds(structuredClone(plain))).toEqual([]);
  });
  it("the family generator writes them", () => {
    const spec = read("specs/apps/thought-records.spec.json"), x = spec.extras ?? {}, wake = [{ native: "alarmSet", args: { title: "Wake", at: "07:30" } }];
    const ringing = { ...spec, extras: { ...x, actions: { ...x.actions, wake }, permissions: [...(x.permissions ?? []), "notify"], known: [...(x.known ?? []), "action wake: no button triggers it"] } };
    expect(JSON.parse(buildSpec(ringing)).utopia.needs).toEqual(["native:alarmSet"]);
    expect(JSON.parse(buildSpec(spec)).utopia.needs).toBeUndefined();
  });
});
