// A live update is text, so an app file written as code was compiled at its first read: about 4 of the 5 seconds the first Search took. Updates carry the app files as JSON text instead (scripts/app-json.js).
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, expect, it } from "vitest";

type Out = { output: { data: { code: string } }[] };
type Transformer = { code(v: unknown): string; transform(c: object, root: string, file: string, data: Buffer, o: object): Promise<Out> };
const load = createRequire(`${process.cwd()}/test/`), { code, transform } = load("../scripts/app-json.js") as Transformer;
const argv = process.argv;
afterEach(() => void (process.argv = argv));
const config = (...flags: string[]) => {
  process.argv = [...argv, ...flags];
  delete load.cache[load.resolve("../metro.config.js")];
  return load("../metro.config.js") as { transformerPath: string; transformer: object };
};
const read = (js: string) => { const m = { exports: {} as unknown }; new Function("module", js)(m); return m.exports; };

it("every shipped app reads the same from an update as from its file", () => {
  const files = (readdirSync("apps", { recursive: true }) as string[]).filter((f) => f.endsWith(".utopia.json"));
  expect(files.length).toBeGreaterThan(900);
  const differs = files.filter((f) => { const text = readFileSync(`apps/${f}`, "utf8"); return JSON.stringify(read(code(JSON.parse(text)))) !== JSON.stringify(JSON.parse(text)); }); // text, not toEqual: the order of the keys counts too
  expect(differs).toEqual([]);
});

it("keeps quotes, backslashes and line separators", () => {
  const v = { a: `it's "x" \\ \\' \n \u2028 é 😀`, 'k"\'': [null, 1.5] };
  expect(read(code(v))).toEqual(v);
});

it("only an update's phone bundle carries them so: not an installer, and not the web", async () => {
  expect(config("--no-bytecode").transformerPath).toBe(load.resolve("../scripts/app-json.js"));
  const c = config();
  expect(c.transformerPath).not.toContain("app-json");
  const made = async (file: string, platform: string) => (await transform(c.transformer, process.cwd(), file, readFileSync(file), { dev: false, minify: true, platform, type: "module", customTransformOptions: {}, unstable_transformProfile: "default" })).output[0].data.code;
  expect(await made("apps/notes.utopia.json", "ios")).toContain("JSON.parse('{");
  expect(await made("apps/notes.utopia.json", "android")).toContain("JSON.parse('{");
  expect(await made("apps/notes.utopia.json", "web")).not.toContain("JSON.parse(");
  expect(await made("brand.json", "ios")).not.toContain("JSON.parse(");
});
