// Connectors as plugins (ADR 0068): a signed `connector` package whose entry is one connector definition (data, no code).
// Installed ones join CONNECTORS (what the host loads as built-ins). A package never carries an OAuth client id: you paste your own in Settings.
import { connectorProblems, type Connector } from "./connector";
import { installRefusal } from "./package";
import { UserError } from "@utopia/util/say";
import { shaHex } from "@utopia/util/hash";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import type { PackageManifest } from "../../spec/v3/package";
import { BUILT_INS as CONNECTORS } from "./builtins";

/** Why a connector package can't be installed, or the connector. `files`: path → text. `dev`: unsigned from a local source. */
export function connectorFromPackage(m: unknown, files: Record<string, string>, opts: { dev?: boolean } = {}): { connector: Connector } | { refusal: string } {
  const why = installRefusal(m, opts);
  if (why) return { refusal: why };
  const p = m as PackageManifest;
  if (p.kind !== "connector") return { refusal: `not a connector package (${p.kind})` };
  for (const f of p.files) {
    const t = files[f.path], b = t === undefined ? undefined : utf8ToBytes(t);
    if (!b || b.length !== f.size || shaHex(b) !== f.sha256) return { refusal: `${f.path} does not match the manifest` };
  }
  let c: Connector;
  try {
    c = JSON.parse(files[p.entry]) as Connector;
  } catch {
    return { refusal: `${p.entry} is not valid JSON` };
  }
  const bad = connectorProblems(c)[0];
  if (bad) return { refusal: bad };
  if (c.id !== p.id.split(".").pop() && c.id !== p.id) return { refusal: `connector id ${c.id} does not match package ${p.id}` };
  const o = c.auth.oauth;
  if (o && o.clientId !== "ask") return { refusal: `${c.name}: a package may not carry an OAuth client id; use "ask"` };
  return { connector: c };
}

/** Installs a connector package: it shows up beside the built-ins. Returns null, or why not. */
export function installConnector(m: unknown, files: Record<string, string>, opts: { dev?: boolean } = {}): string | null {
  const r = connectorFromPackage(m, files, opts);
  if ("refusal" in r) return r.refusal;
  CONNECTORS[r.connector.id] = r.connector;
  return null;
}
export const removeConnector = (id: string) => void delete CONNECTORS[id];

/** The client id to sign in with: the one you pasted in Settings (optional field, so none means no sign-in), never one from the package. */
export const clientIdFor = (c: Connector, pasted?: string): string => {
  const id = pasted?.trim();
  if (!id) throw new UserError(`Paste your own ${c.name} client id in Settings → Connections to sign in`);
  return id;
};
