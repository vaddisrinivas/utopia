import { ops, provide, system } from "../capabilities";
import { tell } from "@utopia/util/changes";
import { w } from "../strings/localize";
import { Linking } from "react-native";
import { lazyApp } from "./kit";
const app = lazyApp("scan");

/** What the camera bridge (src/app/scan.tsx, which draws only the camera frame) tells the screen drawn over it. */
export const camera: { granted: boolean | null; note: string; ask: () => void } = { granted: null, note: "", ask: () => undefined };
export const lookAt = (note: string) => (camera.note = note, tell());

/** `/scan`: one scanner for everything Utopia puts in a QR: an app, an app with its data (many codes in a loop), a sync pairing, or a shared app to join. */
provide("scan", "The scanner's hint line (or what it read), and whether it still needs the camera allowed", () => ({ note: camera.granted ? [{ text: camera.note || w("Point the camera at the code.") }] : [], needs: camera.granted === false ? [{}] : [] }), { reset: () => void (camera.note = "") });
ops("scan", { allow: ["Ask for the camera", "", async () => {
  const p = await (await import("expo-camera")).Camera.getCameraPermissionsAsync();
  return p.granted || p.canAskAgain || !("openSettings" in Linking) ? camera.ask() : void Linking.openSettings(); // after a no a phone asks only once: its settings are the one place left; a browser has none to open
}] });
export const scan = system("scan", app);
