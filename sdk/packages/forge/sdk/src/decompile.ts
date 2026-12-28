// JSON app file -> SDK source: how an existing app moves to TypeScript (`npx tsx packages/forge/sdk/bin/decompile.mts app.utopia.json > app.ts`). compile(result) equals the file.
import { CATALOG_ID } from "@utopia/spec/src/format";
import { ui } from "./index";

const lit = (v: unknown) => JSON.stringify(v);
const V3 = ["modules", "imports", "logic", "components", "slots", "uses", "demo", "tests"]; // tests: v2 root key (ADR 0109), passed through like the v3 ones

export function decompile(file: Record<string, any>, from = "../src/index"): string {
  const L: string[] = [`// Compiled from the app file by the SDK decompiler; edit freely (the JSON is the contract: \`build.mts\` writes it back).`, `import { app, screen, ui, el } from "${from}";`, ""];
  const names: string[] = [];
  for (const m of file.messages as any[]) {
    const s = m.createSurface, id = `s_${String(s.surfaceId).replace(/\W/g, "_")}`;
    names.push(id);
    const extra = [s.dataModel ? `dataModel: ${lit(s.dataModel)}` : "", s.catalogId !== CATALOG_ID ? `catalogId: ${lit(s.catalogId)}` : ""].filter(Boolean);
    L.push(`const ${id} = screen(${lit(s.surfaceId)}, [`);
    for (const { id: cid, component, ...rest } of s.components as any[]) {
      const props = Object.keys(rest).length ? `, ${lit(rest)}` : "";
      L.push(Object.hasOwn(ui, component) ? `  ui.${component}(${lit(cid)}${props}),` : `  el(${lit(component)}, ${lit(cid)}${props}),`);
    }
    L.push(`]${extra.length ? `, { ${extra.join(", ")} }` : ""});`, "");
  }
  L.push("export default app({");
  for (const k of ["$schema", "spec"]) if (file[k] !== undefined) L.push(`  ${k}: ${lit(file[k])},`);
  L.push(`  name: ${lit(file.name)},`, `  description: ${lit(file.description)},`, `  screens: [${names.join(", ")}],`);
  L.push(`  utopia: ${JSON.stringify(file.utopia, null, 1).split("\n").join("\n  ")},`);
  for (const k of V3) if (file[k] !== undefined) L.push(`  ${k}: ${JSON.stringify(file[k], null, 1).split("\n").join("\n  ")},`);
  L.push("});", "");
  return L.join("\n");
}
