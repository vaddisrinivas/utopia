import { router } from "expo-router";
import { Platform } from "react-native";
import { passkeyOn, setPasskeyOn, webPasskeySupported } from "../../../packages/native/webPasskey";
import { hasCode, lockedApp, lockTo, showAll } from "../../utopia/lock";
import app from "../../../apps/system/lock.utopia.json";
import { apps, seeded, type Sys } from "./kit";
import { w } from "../strings/localize";

const hello = { ok: null as boolean | null }; // the web's Touch ID / Windows Hello check: null where there's none

/** Settings › One app only. */
export const lock: Sys = {
  get app() { return seeded(app, { pick: lockedApp() ?? "" }); }, // the picker starts on the app shown now
  warm: () => (Platform.OS === "web" ? webPasskeySupported().then((ok) => void (hello.ok = ok)) : undefined),
  state: () => {
    const one = apps().find((a) => a.id === lockedApp());
    return { current: one ? [{ ...one, code: hasCode() ? w(" · exit code on") : "" }] : [], keeps: !!one && hasCode(), hello: hello.ok ? [{ on: passkeyOn() }] : [] };
  },
  ops: {
    lockTo: (a) => (lockTo(String(a.app ?? ""), String(a.pin ?? "")), router.replace(`/app/${String(a.app)}` as never)),
    showAll: () => (showAll(), router.canDismiss() && router.dismissAll(), router.replace("/")),
    passkey: (a) => setPasskeyOn(!!a.on),
  },
};
