// The bootstrap system app (ADR 0076): the frozen start screen of this device class (bootstrap/<device>.utopia.json), rendered when the user's own layers can't be.
import { system } from "../capabilities";
import { bootstrap } from "../bootstrap";
import type { Sys } from "./kit";

const made = new Map<string, Sys>();
/** The bootstrap system app of the device class now (read each time it opens, so the manifest check and the class are asked then). */
const now = (): Sys => {
  const b = bootstrap();
  if (!b) throw new Error("No bootstrap passes its check");
  const app = b.app as { utopia: { id: string; capabilities?: string[] } };
  if (!made.has(app.utopia.id)) made.set(app.utopia.id, system(app.utopia.id.replace(/^sys-/, ""), app));
  return made.get(app.utopia.id)!;
};
export const bootstrapApp: Sys = { get app() { return now().app; }, mount: (p) => now().mount!(p), run: (n, a, p) => now().run!(n, a, p), warm: (p) => now().warm?.(p), reset: (p) => now().reset?.(p) };
