import type { UtopiaPackage } from "../../utopia/package";
import { fingerprint, type Signed } from "../../utopia/sign";

/** Who signed the file, short: the file's own signature when it has one, else "". */
export const signedBy = (p: UtopiaPackage) => { const k = (p as Signed).signature?.key; return k ? fingerprint(k) : ""; };

/** Installed apps it reads (`uses`, by name) and installed apps that read it, each name once. Pure: pass `mine` = what's installed. */
export function links(p: UtopiaPackage, mine: UtopiaPackage[]) {
  const id = p.utopia.id, name = (a: string) => mine.find((m) => m.utopia.id === a)?.name;
  const reads = [...new Set((p.utopia.uses ?? []).map((u) => name(u.split("/")[0])).filter((n): n is string => !!n))];
  const readBy = [...new Set(mine.filter((m) => m.utopia.id !== id && (m.utopia.uses ?? []).some((u) => u.split("/")[0] === id)).map((m) => m.name))];
  return { reads, readBy };
}
