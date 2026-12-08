// App icons against the surface they sit on, in both palettes: tsx scripts/contrast.mts [--list]
// An icon is a rounded square of the app's colour; under 3:1 (WCAG's bar for shapes) its edge fades into the card. Reports; changes nothing.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

// theme.ts asks react-native for the device's scheme when it loads; here only its palettes matter, so it gets a stand-in.
const require = createRequire(import.meta.url);
require.cache[require.resolve("react-native")] = { exports: { Appearance: { getColorScheme: () => null }, Platform: { OS: "node" } }, loaded: true } as NodeJS.Module;
const { contrast, palettes } = await import("../src/renderer/theme");
const ratio = (hex: string, bg: string) => contrast(hex.length < 7 ? `#${[...hex.slice(1, 4)].map((d) => d + d).join("")}` : hex, bg); // #rgb → #rrggbb; alpha ignored

const apps = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => (JSON.parse(readFileSync(`apps/${f}`, "utf8")) as { utopia: { id: string; color?: string } }).utopia);
const hex = apps.filter((a) => /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(a.color ?? ""));
const list = process.argv.includes("--list"), either = new Set<string>();
console.log(`${apps.length} apps: icon colour against the surface, 3:1 needed`);
for (const [mode, p] of Object.entries(palettes)) {
  const low = hex.map((a) => ({ ...a, r: ratio(a.color!, p.surface) })).filter((a) => a.r < 3).sort((a, b) => a.r - b.r);
  low.forEach((a) => either.add(a.id));
  console.log(`${mode} (surface ${p.surface}): ${low.length} under 3:1`);
  if (list) for (const a of low) console.log(`  ${a.r.toFixed(2)}  ${a.color}  ${a.id}`);
}
console.log(`either mode: ${either.size}`);
if (hex.length < apps.length) console.log(`no hex colour (the icon shows the raised colour): ${apps.filter((a) => !hex.includes(a)).map((a) => a.id).join(", ")}`);
