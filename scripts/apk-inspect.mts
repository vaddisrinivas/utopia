// npm run apk:inspect -- <release.apk>: proof that a release APK resists reverse engineering (docs/contributor/release.md).
// Reads only the zip listing and the first bytes of the JS bundle: no source maps or sources shipped, and the JS is Hermes bytecode, not text.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** Hermes bytecode files start with this magic (0x1F1903C103BC1FC6, little endian). */
export const HERMES_MAGIC = [0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f];
const BUNDLE = "assets/index.android.bundle";

/** Problems with an APK, from its entry names and the first bytes of its JS bundle. Empty = passes. */
export function problems(entries: string[], bundleHead: number[] | undefined): string[] {
  const out: string[] = [];
  const maps = entries.filter((e) => /\.map$/.test(e));
  if (maps.length) out.push(`source maps shipped: ${maps.slice(0, 3).join(", ")}`);
  const src = entries.filter((e) => /\.(kt|java|ts|tsx|mts)$/.test(e));
  if (src.length) out.push(`source files shipped: ${src.slice(0, 3).join(", ")}`);
  if (!entries.some((e) => /^classes\d*\.dex$/.test(e))) out.push("no classes.dex: not an Android release APK");
  if (!entries.includes(BUNDLE)) out.push(`no ${BUNDLE}`);
  else if (!bundleHead || HERMES_MAGIC.some((b, i) => bundleHead[i] !== b)) out.push("JS bundle is readable text, not Hermes bytecode");
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const apk = process.argv[2];
  if (!apk) { console.error("usage: apk:inspect <release.apk>"); process.exit(2); }
  const entries = execFileSync("unzip", ["-Z1", apk], { encoding: "utf8" }).split("\n").filter(Boolean);
  const head = entries.includes(BUNDLE) ? [...execFileSync("unzip", ["-p", apk, BUNDLE], { maxBuffer: 1 << 28 }).subarray(0, 8)] : undefined;
  const bad = problems(entries, head);
  if (bad.length) { console.error(`apk:inspect: ${apk}\n- ${bad.join("\n- ")}`); process.exit(1); }
  console.log(`apk:inspect: ${entries.length} entries; no maps or sources, JS is Hermes bytecode`);
}
