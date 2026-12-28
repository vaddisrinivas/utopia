// The two screens that stand in front of an app: what it asks for before first open (ADR 0029), and the lock screen of a locked app. Both take `?id=` (the app) from the frame that mounts them.
import { parseJson } from "@utopia/util/json";
import { acceptAssistant } from "@utopia/ai/layers";
import { whileOpen } from "@utopia/runner/schedule";
import { canCheck, noKeyHere, unlock } from "@utopia/sync/applock";
import { uncover } from "@utopia/device/ownLock";
import { needsCheck } from "@utopia/runtime/shut";
import { library, STOLEN } from "@utopia/device/device";
import { answer, question } from "@utopia/device/askFirst";
import { schedules } from "@utopia/runtime/package";
import { router } from "expo-router";
import { AppState, Platform } from "react-native";
import { ops, provide, system } from "../capabilities";
import { asked, publisher, summary } from "../Consent";
import { localize, nm, w } from "../strings/localize";
import { tell } from "@utopia/util/changes";
import { tile, lazyApp } from "./kit";
const consentApp = lazyApp("consent");
const lockedApp = lazyApp("locked");

/** The things one question over a running app is about (shellui/AskFirst.tsx); undefined: the whole app. */
const onlyOf = (p?: Record<string, string>) => (p?.only ? parseJson<string[]>(p.only) : undefined);
const pkgOf = (p?: Record<string, string>) => { const a = library.get(p?.id ?? ""); return a ? localize(a) : null; };
const lines = (xs: unknown[]) => xs.flatMap((text) => (text ? [{ text: String(text) }] : []));

provide("consent", "What an app asks for before it opens (everything it declares, or only what an update added), who made it, and what it says about itself; /app/<id> with ?id=", (p) => {
  const pkg = pkgOf(p);
  if (!pkg) return {};
  const id = pkg.utopia.id, only = onlyOf(p), more = library.addedAsks(id, only), by = publisher(pkg), a = pkg.utopia.about, sch = more ? more.schedule : schedules(pkg);
  return {
    id, seen: library.asking(id, only), ...tile(pkg), name: nm(pkg), description: pkg.description ? w(pkg.description) : "",
    about: lines([a?.purpose && w("Why: {text}", { text: a.purpose }), a?.doneWhen && w("Done when: {text}", { text: a.doneWhen }), a?.nonGoals?.length && w("Not for: {text}", { text: a.nonGoals.join("; ") }), a?.assumptions?.length && w("It assumes: {text}", { text: a.assumptions.join("; ") })]),
    head: more ? w("This update would also like:") : w("This app would like:"),
    sum: lines(summary(pkg, more)), details: w("Details"),
    asks: lines([...asked(pkg, more).map((l) => `• ${l}`), sch.length && whileOpen()]), // when the runs happen: said under them, in Details
    extras: lines([library.stolen(id) && STOLEN]),
    notNow: w("Not now"),
    by: by.text, byIcon: by.ok ? "verified-user" : "gpp-maybe", allow: more ? w("Allow the new things & open") : w("Allow & open"),
  };
});
/** The yes to the one question over the running app (askFirst.ts), only while it is the question that was shown. */
const yesToOne = (id: string, seen: string) => {
  const q = question();
  if (!q || q.id !== id || seen !== library.asking(id, q.things)) return false;
  q.things.forEach((t) => library.allowOne(id, t));
  answer(true);
  return true;
};
ops("consent", { notnow: ["Leave without allowing anything", "", () => (question() ? answer(false) : router.canGoBack() ? router.back() : router.replace("/"))], allow: ["Allow everything the app asked for, and open it", "id:string seen:string", (a) => { const id = String(a.id), first = !library.addedAsks(id); void (yesToOne(id, String(a.seen)) || library.grantShown(id, String(a.seen)) && first && (library.get(id)?.utopia as { assistant?: unknown } | undefined)?.assistant && acceptAssistant(id), tell()); }] });

let can: boolean | null = null, err = "", turn = 0;
const shutLine = (id: string) => {
  if (noKeyHere(id)) return w("This app is locked, and this device doesn't have its key. Don't remove the app: your entries may still be on this device.");
  if (can !== false) return w("This app is locked.");
  return Platform.OS === "web" || Platform.isTV ? w("This app is locked. Open it on your phone or Mac.") : w("This app is locked. Set a screen lock on this device to open it here.");
};
/** `alone`: the check that comes by itself. One that didn't pass says nothing, as nobody tried yet; what keeps this device from ever opening it is said. */
const shut = (id: string, name: string, alone = false) => (needsCheck(id) ? uncover(id).then(() => true) : unlock(id, name))
  .then((ok) => void (err = ok || alone ? "" : w("It didn't open: try again.")), (e: Error & { template?: string }) => void (err = alone && e.template?.endsWith("the check didn't pass") ? "" : e.message));
/** Once Utopia is in front: an app locks as the phone goes to sleep, and a check asked for then fails before anyone sees it. */
const inFront = () => new Promise<void>((ok) => {
  if (AppState.currentState === "active") return ok();
  const s = AppState.addEventListener("change", (st) => st === "active" && (s.remove(), ok()));
});
provide("locked", "A locked app's screen: its name and look, whether this device can check (else where it opens), and the last error; ?id=", (p) => {
  const pkg = pkgOf(p);
  return pkg ? { id: pkg.utopia.id, ...tile(pkg), name: nm(pkg), say: shutLine(pkg.utopia.id), can: can ? [{}] : [], err: err ? [{ text: err }] : [] } : {};
}, { warm: (p) => canCheck().catch(() => false).then((ok) => { can = ok; if (ok && Platform.OS !== "web" && p?.id && !p.tap) { const id = p.id, mine = ++turn; return inFront().then(() => (mine === turn ? shut(id, library.get(id)?.name ?? "", true) : undefined)); } }), reset: () => void ((can = null), (err = ""), turn++) }); // a passkey prompt on the web needs a tap
ops("locked", { unlock: ["Check this device (Face ID, Touch ID, passcode or passkey) and open the locked app", "id:string", (a) => shut(String(a.id), library.get(String(a.id))?.name ?? "")] });

export const consent = system("consent", consentApp);
export const locked = system("locked", lockedApp);
