// app.json holds everything but who the app is; brand.json says that (packages/util/brand.ts, docs/guide/fork.md). Expo calls this with app.json's config.
import type { ConfigContext, ExpoConfig } from "expo/config";
import { readFileSync } from "node:fs";
// @ts-expect-error -- Node runs this file directly, so the import names the .ts file
import { OPS_2_8 } from "./packages/native/registry.ts";
// @ts-expect-error -- Node runs this file directly, so the import names the .ts file (as the scripts do)
import { brandErrors, type Brand } from "./packages/util/brandErrors.ts";

const b: Brand = JSON.parse(readFileSync(`${__dirname}/brand.json`, "utf8"));

const bad = brandErrors(b);
if (bad.length) throw new Error(`brand.json:\n- ${bad.join("\n- ")}`);

type Plugin = string | [string, Record<string, unknown>];

export default ({ config }: ConfigContext): ExpoConfig => {
  const drop = JSON.parse(process.env.UTOPIA_DROP ?? "[]") as string[]; // plugins a custom build leaves out (profiles/, scripts/custom.mts)
  const plugins = (config.plugins as Plugin[] | undefined)?.filter((p) => !drop.includes(Array.isArray(p) ? p[0] : p)).map((p): Plugin => (Array.isArray(p) && p[0] === "expo-widgets" ? [p[0], { ...p[1], groupIdentifier: `group.${b.id}` }] : Array.isArray(p) && p[0] === "expo-build-properties" && process.env.UTOPIA_HEADSET === "1" ? [p[0], { ...p[1], android: { ...(p[1].android as object), minSdkVersion: 34 } }] : p)); // UTOPIA_HEADSET=1: the Android XR build (ADR 0056) needs API 34
  const filters = config.android?.intentFilters?.map((f) => ({ ...f, data: (Array.isArray(f.data) ? f.data : f.data ? [f.data] : []).map((d) => (d.host === "run" ? { ...d, scheme: b.scheme } : d)) }));
  return {
    ...config,
    name: b.name,
    slug: b.slug,
    scheme: [b.scheme, b.id], // the app id too: Google sends phones back to it after sign-in (packages/runtime/session/googleNative.ts)
    ios: { ...config.ios, bundleIdentifier: b.id, associatedDomains: [`applinks:${b.domain}`] }, // a share link (https://<domain>/open#…) opens the app where installed
    android: { ...config.android, package: b.id, intentFilters: [...(filters ?? []), { action: "VIEW", autoVerify: true, category: ["BROWSABLE", "DEFAULT"], data: [{ scheme: "https", host: b.domain, pathPrefix: "/open" }, { scheme: "https", host: b.domain, pathPrefix: "/app/" }] }] },
    plugins,
    extra: {
      ...config.extra,
      googleClientId: b.google,
      nativeOps: Object.keys(OPS_2_8), // the 2.8 native ops (ADR 0084)
      ...(b.pushProjectId && { eas: { ...(config.extra?.eas as object), projectId: b.pushProjectId } }),
    },
  };
};
