import { manifest as validateManifest } from "@utopia/util/validators.gen.js"; // precompiled at build time (ADR 0048): no `new Function` under the web CSP
import { ed25519 } from "@noble/curves/ed25519.js";
import { canon } from "@utopia/util/json";
import { b64, unb64 } from "@utopia/util/bytes";
import { satisfies } from "@utopia/spec/src/modules";
import type { PackageManifest } from "../../spec/v3/package";

// ---- ADR 0068: one package format (manifest, ed25519 signature, plugin API) ----

/** The plugin API range this host runs (integer, separate from any package version). */
export const PLUGIN_API = { min: 1, max: 1 };

/** Problems with a manifest: schema, then semver ranges in `requires`. Empty means valid. */
export function manifestProblems(input: unknown): string[] {
  if (validateManifest(input)) {
    const m = input as unknown as PackageManifest;
    return [
      ...Object.entries(m.requires ?? {}).filter(([, r]) => satisfies("0.0.0", r) === undefined).map(([id, r]) => `requires.${id}: bad range ${r}`),
      ...(m.files.some((f) => f.path === m.entry) ? [] : [`entry ${m.entry} is not in files`]),
    ];
  }
  return (validateManifest.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message}`);
}

/** The bytes that are signed: the canonical manifest without its signature. */
export const manifestBytes = ({ signature: _, ...m }: PackageManifest): Uint8Array => new TextEncoder().encode(canon(m));

/** Publisher id for a public key: its base64. */
export const publisherId = (publicKey: Uint8Array): string => b64(publicKey);

/** Signs a manifest (everything but `signature`); `publisher` is set to the key's id. */
export function signManifest(m: Omit<PackageManifest, "signature" | "publisher">, secret: Uint8Array): PackageManifest {
  const body = { ...m, publisher: publisherId(ed25519.getPublicKey(secret)) } as PackageManifest;
  return { ...body, signature: b64(ed25519.sign(manifestBytes(body), secret)) };
}

/** True when the signature is valid and made by the key the manifest names as publisher. */
export function verifyManifest(m: PackageManifest): boolean {
  try { return ed25519.verify(unb64(m.signature), manifestBytes(m), unb64(m.publisher)); } catch { return false; }
}

/** Why a package may not be installed, or null. Unsigned packages pass only with `dev` (local source). */
export function installRefusal(input: unknown, opts: { dev?: boolean; api?: { min: number; max: number } } = {}): string | null {
  const api = opts.api ?? PLUGIN_API;
  const bad = manifestProblems(input);
  if (bad.length && !(opts.dev && typeof (input as { signature?: unknown })?.signature !== "string" && bad.every((p) => p.includes("signature") || p.includes("publisher")))) return `invalid manifest: ${bad[0]}`;
  const m = input as PackageManifest;
  if (m.pluginApi > api.max) return "update Utopia: this package needs a newer plugin API";
  if (m.pluginApi < api.min) return "package targets a plugin API this Utopia no longer supports";
  if (typeof m.signature !== "string" || !m.signature) return opts.dev ? null : "unsigned package";
  return verifyManifest(m) ? null : "bad signature";
}
