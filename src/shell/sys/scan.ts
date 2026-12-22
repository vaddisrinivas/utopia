import { ops, provide, system } from "../capabilities";
import { tell } from "@utopia/util/changes";
import { lazyApp } from "./kit";
const app = lazyApp("scan");

/** What the camera bridge (src/app/scan.tsx, which draws only the camera frame) tells the screen drawn over it. */
export const camera: { granted: boolean | null; note: string; ask: () => void } = { granted: null, note: "Point at a Utopia code: an app, shared data, or a sync pairing.", ask: () => undefined };
export const lookAt = (note: string) => (camera.note = note, tell());

/** `/scan`: one scanner for everything Utopia puts in a QR: an app, an app with its data (many codes in a loop), a sync pairing, or a shared app to join. */
provide("scan", "The scanner's hint line (or what it read), and whether it still needs the camera allowed", () => ({ note: camera.granted ? [{ text: camera.note }] : [], needs: camera.granted === false ? [{}] : [] }), { reset: () => void (camera.note = "Point at a Utopia code: an app, shared data, or a sync pairing.") });
ops("scan", { allow: ["Ask for the camera", "", () => camera.ask()] });
export const scan = system("scan", app);
