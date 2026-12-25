// The whole library of the released 2.8.7 (packages/device/device.ts and all it uses), built from git: what a person's device really ran before it was updated.
// It asks this version's test doubles for the disk, the secrets and the folder; the words and starter apps it carries are left out.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

type Lib = typeof import("@utopia/device/device") & { applock: typeof import("@utopia/sync/applock"); backup: typeof import("@utopia/device/backup") };
const OURS = ["@utopia/net/secrets", "@utopia/sync/store", "@utopia/sync/storage", "@utopia/ai/here"];
/** One copy of it per name: a device each, as they share no memory. `load` gives one started anew (after `vi.resetModules()`), `done` removes the files. */
export async function library287(...names: string[]) {
  const src = mkdtempSync(join(tmpdir(), "v287-")), out = mkdtempSync(join(import.meta.dirname, ".v287-"));
  try {
    execFileSync("tar", ["-x", "-C", src], { input: execFileSync("git", ["archive", "v2.8.7", "packages", "src", "apps", "spec", "brand.json", "assets", "app.config.ts", "package.json", "catalog", "bootstrap"], { maxBuffer: 1 << 30 }) });
    writeFileSync(join(src, "entry.ts"), 'export * from "./packages/device/device";\nexport * as applock from "./packages/sync/applock";\nexport * as backup from "./packages/device/backup";\n');
    await build({
      entryPoints: names.map((n) => ({ in: join(src, "entry.ts"), out: n })), outdir: out, outExtension: { ".js": ".mjs" }, bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], logLevel: "error", jsx: "automatic",
      alias: { "@utopia": join(src, "packages"), "@": join(src, "src") }, loader: { ".png": "dataurl", ".ttf": "empty", ".html": "text" },
      plugins: [{ name: "ours", setup(b) {
        b.onResolve({ filter: /^[^./]/ }, (a) => ((a.path.startsWith("@utopia/") && !OURS.includes(a.path)) || a.path.startsWith("@/") || a.kind === "entry-point" ? undefined : { path: a.path, external: true }));
        b.onLoad({ filter: /strings\/words\/\w+\.json$/ }, () => ({ contents: "{}", loader: "json" }));
      } }],
    });
    const load = (n: string) => import(/* @vite-ignore */ join(out, `${n}.mjs`)) as Promise<Lib>;
    return { libs: await Promise.all(names.map(load)), load, done: () => rmSync(out, { recursive: true, force: true }) };
  } catch (e) { rmSync(out, { recursive: true, force: true }); throw e; } finally { rmSync(src, { recursive: true, force: true }); }
}
