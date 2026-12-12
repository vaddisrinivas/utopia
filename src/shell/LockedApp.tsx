// A locked app (applock.ts): its screen while shut, and its rows in the long-press menu.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Platform, ScrollView } from "react-native";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Banner, Btn, H, Muted, page, toast, type MenuItem } from "../renderer/ui";
import { AppIcon } from "./AppIcon";
import { canCheck, canLockHere, isLocked, isShut, onLocks, relock, unlock } from "../utopia/applock";
import { library } from "../utopia/device";
import type { UtopiaPackage } from "../utopia/package";

import { w } from "./strings/localize";
/** True while the app is locked and not open: redraws on unlock, relock and a sync's locks. */
export const useShut = (id: string) => useSyncExternalStore(onLocks, () => isShut(id), () => isShut(id));

/** The lock screen. Phones ask at once; the web only with passkeys on (or in the Mac app): else it says where it opens. */
export function LockedApp({ id, pkg }: { id: string; pkg: UtopiaPackage }) {
  const [can, setCan] = useState<boolean | null>(null), [err, setErr] = useState("");
  const go = useCallback(() => void unlock(id, pkg.name).then((ok) => setErr(ok ? "" : w("It didn't open: try again."))).catch((e: Error) => setErr(e.message)), [id, pkg.name]);
  useEffect(() => void canCheck().catch(() => false).then((ok) => (setCan(ok), ok && Platform.OS !== "web" && go())), [go]); // a passkey prompt needs a tap
  return (
    <ScrollView contentContainerStyle={[page, { alignItems: "center", paddingTop: 48 }]}>
      <AppIcon app={pkg} size={88} />
      <H>{pkg.name}</H>
      {glyph("lock", 28, theme.color.muted)}
      <Muted>{can === false ? w("This app is locked. Open it on your phone or Mac.") : w("This app is locked.")}</Muted>
      {can && <Btn label={w("Unlock")} icon="lock-open" kind="primary" onPress={go} />}
      {err ? <Banner>{err}</Banner> : null}
    </ScrollView>
  );
}

const lost = () => w("Then only this device's own check opens it: Face ID, Touch ID or its passcode. Your other devices get its key through sync. If every device holding the key is lost, its data is gone for good: nobody can recover it.");
const said = (p: Promise<unknown>) => void p.catch((e: Error) => toast(e.message));
const shut = (name: string) => (canLockHere() ? w("{name} didn't open: the check didn't pass", { name }) : w("This app is locked. Open it on your phone or Mac."));
/** "Lock this app"; once locked, "Unlock" or "Lock now", and "Turn off lock" (after the check, its data is stored in the clear again). */
export function lockItems(a: UtopiaPackage): MenuItem[] {
  const id = a.utopia.id;
  if (!isLocked(id)) return canLockHere() ? [{ label: w("Lock this app"), icon: "lock", ask: { title: w("Lock {name}?", { name: a.name }), note: lost(), yes: w("Lock") }, onPress: () => said(library.setLock(id, true).then(() => toast(w("Locked {name}", { name: a.name })))) }] : [];
  return [
    isShut(id) ? { label: w("Unlock"), icon: "lock-open", onPress: () => said(unlock(id, a.name).then((ok) => ok || toast(shut(a.name)))) } : { label: w("Lock now"), icon: "lock", onPress: () => relock(id) },
    { label: w("Turn off lock"), icon: "no-encryption", ask: { title: w("Turn off the lock on {name}?", { name: a.name }), note: w("Its data is stored and synced in the clear again."), yes: w("Turn off") }, onPress: () => said(library.setLock(id, false).then((ok) => toast(ok ? w("{name} isn't locked now", { name: a.name }) : shut(a.name)))) },
  ];
}
