import { createHash } from "node:crypto";

const sum = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
/** The folder as 2.8.9 left it: the merge's file with every question readable (`wire`: the same content as a device sends it), and an index that names it. */
export function asBefore(files: Map<string, string>, wire: { v: number; crdt: unknown }) {
  const index = JSON.parse(files.get("utopia.json")!) as { sums: Record<string, string> };
  files.set("utopia.crdt.json", `${JSON.stringify(wire, null, 1)}\n`);
  files.set("utopia.json", `${JSON.stringify({ ...index, sums: { ...index.sums, "utopia.crdt.json": sum(wire) } }, null, 1)}\n`);
}
