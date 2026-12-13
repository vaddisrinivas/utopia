import { router } from "expo-router";
import { Platform } from "react-native";
import { passkeyOn, setPasskeyOn, webPasskeySupported } from "../../../packages/native/webPasskey";
import { hasCode, lockedApp, lockTo, showAll } from "../../utopia/lock";
import app from "../../../apps/system/lock.utopia.json";
import { apps } from "./kit";
import { ops, provide, system } from "../capabilities";
import { w } from "../strings/localize";

const hello = { ok: null as boolean | null }; // the web's Touch ID / Windows Hello check: null where there's none

/** Settings › One app only (the lock screen itself is the app frame's). */
provide("lock", "The app Utopia is locked to now (with whether an exit code is on) and the web's device-auth option", () => {
  const one = apps().find((a) => a.id === lockedApp());
  return { current: one ? [{ ...one, code: hasCode() ? w(" · exit code on") : "" }] : [], keeps: !!one && hasCode(), hello: hello.ok ? [{ on: passkeyOn() }] : [] };
}, { warm: () => (Platform.OS === "web" ? webPasskeySupported().then((ok) => void (hello.ok = ok)) : undefined) });
ops("lock", {
  lockTo: ["Lock Utopia to one app, with an optional exit code, and open it", "app:string pin?:string", (a) => (lockTo(String(a.app ?? ""), String(a.pin ?? "")), router.replace(`/app/${String(a.app)}` as never))],
  showAll: ["Unlock: show every app again", "", () => (showAll(), router.canDismiss() && router.dismissAll(), router.replace("/"))],
  passkey: ["Turn the web's device-auth unlock on or off", "on?:boolean", (a) => setPasskeyOn(!!a.on)],
});
export const lock = system("lock", app, () => ({ pick: lockedApp() ?? "" })); // the picker starts on the app shown now
