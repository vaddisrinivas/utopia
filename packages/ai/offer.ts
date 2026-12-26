// The app an install or make step would add, got before the person is asked: the approval shows its name and what it may do,
// and that same file is what gets installed. A step is only asked about while someone is there, so nothing installs unwatched.
import { catalog } from "@utopia/runtime/bundled";
import { library } from "@utopia/util/libraryPort";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { forgetAllowed } from "@utopia/runtime/connectors";
import { takesOver } from "@utopia/runtime/toolload";
import { fingerprint, type Signed } from "@utopia/spec/sign";
import { UserError, w } from "@utopia/util/say";
import { freshId } from "./aiedit";
import { brain } from "./brain";
import { describeApp } from "./describe";

/** The permission page's own lines (src/shell/Consent), wired by src/shell/commands: ai must not import the shell. */
export const consent: { asked?: (pkg: UtopiaPackage) => string[]; /** for an app that would go over one's own: asks Replace or Keep both, and says so */ replace?: (pkg: UtopiaPackage) => Promise<(() => string) | undefined> } = {};
export type Kind = "install" | "make";
export type Offer = { pkg: UtopiaPackage; route: string; ask?: () => string };
const getting = new Map<string, Promise<Offer>>(), ready = new Map<string, Offer>(), failed = new Map<string, Error>();
const keyOf = (kind: Kind, arg: string) => `${kind}:${arg}`;

async function get(kind: Kind, arg: string): Promise<Offer> {
  if (kind === "install") {
    const l = (await catalog()).find((x) => x.utopia.id === arg || x.name.toLowerCase() === arg.toLowerCase());
    if (!l) throw new UserError("No app {app} in the catalog", { app: arg });
    const pkg = await library.fetchApp(l);
    return { pkg, route: `/app/${pkg.utopia.id}`, ask: await consent.replace?.(pkg) };
  }
  const ai = brain({ big: true })?.ai; // a big job: the cloud AI when there is one
  if (!ai) throw new UserError("No AI to build with: add a key or a device model in Settings");
  const d = await describeApp(ai, arg), was = d.pkg.utopia.id, id = freshId(was); // never lands on an installed app
  return { pkg: { ...d.pkg, utopia: { ...d.pkg.utopia, id } }, route: d.route.replace(was, id) };
}

/** Fetches or builds it once; the same request gets the same file until it's installed. */
export function offer(kind: Kind, arg: string): Promise<Offer> {
  const key = keyOf(kind, arg);
  let p = getting.get(key);
  if (!p) {
    getting.set(key, (p = get(kind, arg)));
    p.then((o) => ready.set(key, o), (e: Error) => (failed.set(key, e), getting.delete(key)));
  }
  return p;
}
export const offered = (kind: Kind, arg: string) => ready.get(keyOf(kind, arg));

const newKey = (p: UtopiaPackage) => takesOver(p.utopia.id, (p as Signed).signature?.key);
/** Who signed the file, when that isn't the publisher of the app you have: a card says so. */
export const newPublisher = (o?: Offer) => { const key = o && newKey(o.pkg); return key ? w("Signed by publisher {p1}", { p1: fingerprint(key) }) : ""; };

/** The approval's words, once the app is here. */
export function offerText(kind: Kind, arg: string): string | null {
  const o = offered(kind, arg);
  if (!o) return null;
  if (!consent.asked) throw new UserError("It couldn't be shown first, so nothing was installed");
  const list = consent.asked(o.pkg).join("; "), name = o.pkg.name, by = newPublisher(o);
  return `${list ? w("Install {name}? It may: {list}", { name, list }) : w("Install {name}? It asks for nothing extra.", { name })}${by && ` ${by}.`}`;
}

/** A refused card leaves nothing to install. */
export function drop(kind: Kind, arg: string) {
  for (const m of [getting, ready, failed]) m.delete(keyOf(kind, arg));
}

/** Installs what was shown, never anything got after the person answered. */
export function install(kind: Kind, arg: string): Offer {
  const key = keyOf(kind, arg), o = ready.get(key);
  if (!o) throw failed.get(key) ?? new UserError("It couldn't be shown first, so nothing was installed");
  if (o.ask) { drop(kind, arg); throw new UserError("{ask}", { ask: o.ask() }); } const id = o.pkg.utopia.id, other = newKey(o.pkg); // one's own: nothing installs, the question is open
  library.install(o.pkg, undefined, kind === "install"); // only the catalog's own files may take over another app
  if (other) library.revoke(id), forgetAllowed(id); // a new publisher asks for its permissions itself
  drop(kind, arg);
  return o;
}
