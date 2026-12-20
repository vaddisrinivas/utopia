// The two screens that stand in front of an app: what it asks for before first open (ADR 0029), and the lock screen of a locked app. Both take `?id=` (the app) from the frame that mounts them.
import { acceptAssistant } from "../../../packages/ai/layers";
import { scheduleText, whileOpen } from "../../../packages/runner/schedule";
import { canCheck, unlock } from "../../../packages/device/applock";
import { library, STOLEN } from "../../../packages/device/device";
import { schedules } from "../../../packages/runtime/package";
import { Platform } from "react-native";
import { ops, provide, system } from "../capabilities";
import { asked, publisher, summary } from "../Consent";
import { localize, nm, w } from "../strings/localize";
import { tell } from "../undo";
import { tile, lazyApp } from "./kit";
const consentApp = lazyApp("consent");
const lockedApp = lazyApp("locked");

const pkgOf = (p?: Record<string, string>) => { const a = library.get(p?.id ?? ""); return a ? localize(a) : null; };
const lines = (xs: unknown[]) => xs.flatMap((text) => (text ? [{ text: String(text) }] : []));

provide("consent", "What an app asks for before it opens (everything it declares, or only what an update added), who made it, and what it says about itself; /app/<id> with ?id=", (p) => {
  const pkg = pkgOf(p);
  if (!pkg) return {};
  const id = pkg.utopia.id, more = library.addedAsks(id), by = publisher(pkg), a = pkg.utopia.about, sch = more ? [] : schedules(pkg);
  return {
    id, ...tile(pkg), name: nm(pkg), description: pkg.description ? w(pkg.description) : "",
    about: lines([a?.purpose && w("Why: {text}", { text: a.purpose }), a?.doneWhen && w("Done when: {text}", { text: a.doneWhen }), a?.nonGoals?.length && w("Not for: {text}", { text: a.nonGoals.join("; ") }), a?.assumptions?.length && w("It assumes: {text}", { text: a.assumptions.join("; ") })]),
    head: more ? w("This update would also like:") : w("This app would like:"),
    sum: lines(summary(pkg, more)), details: w("Details"),
    asks: lines(asked(pkg, more).map((l) => `• ${l}`)),
    extras: lines([!more && pkg.utopia.shares?.length && w("It lets other apps you approve read: {keys}.", { keys: pkg.utopia.shares!.join(", ") }), ...sch.map((s) => `• ${scheduleText(s)}`), sch.length && whileOpen(), library.stolen(id) && STOLEN]),
    by: by.text, byIcon: by.ok ? "verified-user" : "gpp-maybe", allow: more ? w("Allow the new things & open") : w("Allow & open"),
  };
});
ops("consent", { allow: ["Allow everything the app asked for, and open it", "id:string", (a) => void (library.grant(String(a.id)), (library.get(String(a.id))?.utopia as { assistant?: unknown } | undefined)?.assistant && acceptAssistant(String(a.id)), tell())] });

let can: boolean | null = null, err = "";
const shut = (id: string, name: string) => unlock(id, name).then((ok) => void (err = ok ? "" : w("It didn't open: try again.")), (e: Error) => void (err = e.message));
provide("locked", "A locked app's screen: its name and look, whether this device can check (else where it opens), and the last error; ?id=", (p) => {
  const pkg = pkgOf(p);
  return pkg ? { id: pkg.utopia.id, ...tile(pkg), name: nm(pkg), say: can === false ? w("This app is locked. Open it on your phone or Mac.") : w("This app is locked."), can: can ? [{}] : [], err: err ? [{ text: err }] : [] } : {};
}, { warm: (p) => canCheck().catch(() => false).then((ok) => { can = ok; if (ok && Platform.OS !== "web" && p?.id) return shut(p.id, library.get(p.id)?.name ?? ""); }), reset: () => void ((can = null), (err = "")) }); // a passkey prompt on the web needs a tap
ops("locked", { unlock: ["Check this device (Face ID, Touch ID, passcode or passkey) and open the locked app", "id:string", (a) => shut(String(a.id), library.get(String(a.id))?.name ?? "")] });

export const consent = system("consent", consentApp);
export const locked = system("locked", lockedApp);
