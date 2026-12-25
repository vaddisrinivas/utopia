import { existsSync, readdirSync, readFileSync } from "node:fs";
import { compose, type Variant } from "../../scripts/lib/familygen.mjs";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";

await loadTypes(); // the money functions, as an open app has them
const J = (f: string) => JSON.parse(readFileSync(f, "utf8"));
/** A family's app is a spec (`variant` inside) or a file of its own in catalog/variants, where the use cases run on it. */
export const variantOf = (id: string): Variant => { const own = readdirSync("catalog/variants").map((f) => `catalog/variants/${f}/${id}.json`).find((f) => existsSync(f)); return own ? J(own) : J(`specs/apps/${id}.spec.json`).variant; };
export const make = (v: Variant) => compose(v);
export const shipped = (id: string): UtopiaPackage => parsePackage(J(`apps/${id}.utopia.json`));
export type Row = Record<string, unknown> & { id: string };
export function open(pkg: UtopiaPackage, saved?: object, save?: (data: object) => void) {
  const said: string[] = [], native: [string, unknown][] = [], rt = new AppRuntime(pkg, saved as never, { toast: (m: string) => said.push(m), failed: () => undefined, save, native: async (k: string, a: unknown) => void native.push([k, a]) } as never);
  const at = <T = unknown>(p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], rt.data) as T;
  return { rt, said, native, at, rows: (l: string) => at<Row[]>(l) ?? [], set: (p: string, to: unknown) => rt.run([{ set: p, to } as never], {}), act: (name: string, context: object = {}) => rt.onAction({ version: "1.0", action: { name, surfaceId: rt.current, sourceComponentId: "t", timestamp: "", context } } as never) };
}
