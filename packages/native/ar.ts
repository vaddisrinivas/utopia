// In-app AR (native arStart; ARScene in src/renderer/ar.tsx): the camera is the permission "ar". Phones with ARKit or ARCore only; the web and the desktop shells say so.
import { MAX_MODEL_BYTES } from "../../src/utopia/scene3d";
import { defineNative, type Call } from "./registry";

const unavailable = async () => {
  const { pick } = await import("../../src/utopia/platform");
  if (!pick({ ios: true, android: true }, false)) return "AR needs the phone app on a phone with ARKit or ARCore";
  const ok = await import("./arSupport").then((m) => m.arSupported()).catch(() => false);
  return ok ? null : "This phone doesn't support AR (it needs ARKit or ARCore)";
};

/** Asks to start an AR session: `models` lists the files it will load (the gate already refused a host the app didn't declare); a remote one over 25 MB is refused. */
defineNative("arStart", { permission: "ar", available: unavailable, run: async ({ a }: Call) => {
  for (const m of Array.isArray(a.models) ? a.models.map(String) : []) {
    if (!/^https:/i.test(m)) continue;
    const n = Number((await fetch(m, { method: "HEAD" })).headers.get("content-length"));
    if (n > MAX_MODEL_BYTES) throw new Error(`model ${new URL(m).pathname.split("/").pop()} is ${Math.ceil(n / 1048576)} MB; the limit is 25 MB`);
  }
  return true;
} });
