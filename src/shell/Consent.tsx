// What an app asks for, one line each, and who made it (ADR 0029): the words of the consent screen (sys/consent.ts), also read by the app's settings page.
import { askLines } from "../../packages/sync/channel";
import { library } from "../../packages/device/device";
import { linkProblems } from "../../packages/device/home";
import { connectorAsks, type UtopiaPackage, type extraAsks } from "../../packages/runtime/package";
import { fingerprint, rev } from "../../packages/sync/sign";
import { STARTERS } from "../../packages/device/bundled";
import { why } from "../../packages/runtime/why";
import { nm, w } from "./strings/localize";

type More = ReturnType<typeof extraAsks>;
const useLabel = (use: string, problem?: string) => {
  const [app, key] = use.split("/");
  return w("Read your {app} › {key}", { app: nm(library.get(app), app), key }) + (problem ? ` (${problem})` : "");
};
/** What the app asks for, one line each: everything it declares, or (`more`) only what an update added. */
export const asked = (pkg: UtopiaPackage, more?: More | null): string[] => {
  const m = pkg.utopia, u: More = more ?? { permissions: m.permissions ?? [], hosts: m.hosts ?? [], connectors: connectorAsks(m), uses: m.uses ?? [], reads: m.reads ?? [], writes: m.writes ?? [], subscribes: m.subscribes ?? [] };
  return [
    ...u.permissions.map((p) => why(p)),
    ...(u.hosts.length ? [w("Load content from {hosts}", { hosts: u.hosts.join(", ") })] : []),
    ...u.connectors.map((c) => w("Use your {c} account (you connect it in Settings → Connections)", { c })),
    ...u.uses.map((x) => useLabel(x, linkProblems(pkg)[x])),
    ...askLines(u),
  ];
};
/** Who made the copy on this device, in one line: signed by a publisher, shipped with Utopia, or not reviewed. */
export const publisher = (pkg: UtopiaPackage) => {
  const id = pkg.utopia.id, signer = library.signer(id), shipped = STARTERS.some((p) => p.utopia.id === id && rev(p) === rev(pkg));
  return { ok: !!signer || shipped, text: signer ? w("Signed by publisher {p1}", { p1: fingerprint(signer) }) : shipped ? w("Comes with Utopia.") : w("Not signed: only open apps you trust.") };
};
