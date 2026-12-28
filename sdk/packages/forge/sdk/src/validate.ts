// Validate a compiled app file the way utopia-check does: the spec 2 part with check(), the spec 3 fields with spec/v3/app.schema.json, modules against libraries.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { validatePackage } from "@utopia/runtime/package";
import { checkLogic } from "@utopia/runtime/logic/check";
import { needsProblem } from "@utopia/spec/src/needs";
import { moduleProblems, type Lib } from "@utopia/spec/src/modules";

const V3 = ["modules", "imports", "logic", "components", "slots", "uses", "demo"];
const schemaUrl = new URL("../../../../spec/v3/app.schema.json", import.meta.url);
let v3check: ReturnType<Ajv2020["compile"]> | undefined;

export function validateFile(file: Record<string, unknown>, libs: Lib[] = []): string[] {
  const out: string[] = [];
  if (String(file.spec) === "3") {
    const fields = Object.fromEntries(V3.filter((k) => file[k] !== undefined).map((k) => [k, file[k]]));
    v3check ??= new Ajv2020({ allErrors: true, strict: false }).compile(JSON.parse(readFileSync(fileURLToPath(schemaUrl), "utf8")));
    if (!v3check(fields)) out.push(...(v3check.errors ?? []).map((e) => `spec 3 ${e.instancePath || "/"}: ${e.message}`));
    out.push(...moduleProblems(file, libs), ...checkLogic(file.logic));
    file = { ...Object.fromEntries(Object.entries(file).filter(([k]) => !V3.includes(k))), spec: "2" };
  }
  return [...out, ...validatePackage(file).errors, ...needsProblem(file)];
}
