// The AR gate (native arStart; ARScene in packages/kit/capabilities/ar/renderer.tsx): the permission "ar" and the model size cap. The viewing itself is the one 3D engine (WebXR) or the system viewer (ADR 0049).
import { MAX_MODEL_BYTES } from "@utopia/blocks/scene3d";
import { defineNative, type Call } from "./registry";
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("shell");

/** Asks to show a scene in AR: `models` lists the files it will load (the gate already refused a host the app didn't declare); a remote one over 25 MB is refused. */
defineNative("arStart", { permission: "ar", run: async ({ a }: Call) => {
  for (const m of Array.isArray(a.models) ? a.models.map(String) : []) {
    if (!/^https:/i.test(m)) continue;
    const n = Number((await fetch(m, { method: "HEAD" })).headers.get("content-length"));
    if (n > MAX_MODEL_BYTES) throw new Error(`model ${new URL(m).pathname.split("/").pop()} is ${Math.ceil(n / 1048576)} MB; the limit is 25 MB`);
  }
  return true;
} });
