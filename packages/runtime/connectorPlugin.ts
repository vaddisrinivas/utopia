// Connectors as plugins (ADR 0068): a signed `connector` package whose entry is one connector definition (data, no code).
// Installed ones join CONNECTORS (what the host loads as built-ins). A package never carries an OAuth client id: you paste your own in Settings.
import { boundTo, connectorProblems, type Connector } from "./connector";
import { cred, myServers, setCred } from "./connectors";
import { installRefusal } from "./package";
import { isObj } from "@utopia/util/obj";
import { shaHex } from "@utopia/util/hash";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import type { PackageManifest } from "../../spec/v3/package";
import { BUILT_INS as CONNECTORS } from "./builtins";
import { ls, readJson } from "@utopia/util/store";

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

/** Installed packages by connector id, as they came (ADR 0191): checked again at every start. */
const KEPT = "utopia:connectors";
type Kept = Record<string, { m: PackageManifest; files: Record<string, string>; dev?: true }>;
const kept = (): Kept => { const k = readJson<unknown>(KEPT, {}); return isObj(k) ? (k as Kept) : {}; };
const keep = (k: Kept) => (Object.keys(k).length ? ls().setItem(KEPT, JSON.stringify(k)) : ls().removeItem(KEPT));

const inUse = (id: string) => (Object.hasOwn(CONNECTORS, id) ? CONNECTORS[id] : undefined);
/** Why this publisher can't have the id. */
function takenId(id: string, publisher: string): string | undefined {
  if (id.startsWith("mcp-") || myServers().some((s) => s.id === id)) return `the id ${id} is for a server you add yourself`;
  const was = kept()[id], old = inUse(id);
  return (was || old) && was?.m?.publisher !== publisher ? `another publisher's ${old?.name ?? "connector"} is installed under the id ${id}` : undefined;
}
/** A key given for another address than `c`'s, or for one nobody noted, isn't sent until you connect again (connectors.ts runAs). */
function bindKey(c: Connector) {
  const key = cred(c.id), old = inUse(c.id), to = old ? boundTo(old) : "unknown";
  if (key && !key.to && to !== boundTo(c)) setCred(c.id, { ...key, to });
}
/** Installs a connector package: it shows up beside the built-ins, also after a restart. Returns null, or why not. */
export function installConnector(m: unknown, files: Record<string, string>, opts: { dev?: boolean } = {}): string | null {
  const r = connectorFromPackage(m, files, opts);
  if ("refusal" in r) return r.refusal;
  restoreConnectors();
  const c = r.connector, taken = takenId(c.id, (m as PackageManifest).publisher);
  if (taken) return taken;
  keep({ ...kept(), [c.id]: { m: m as PackageManifest, files, ...(opts.dev && { dev: true }) } });
  bindKey(c);
  CONNECTORS[c.id] = c;
  return null;
}
/** At start: what was installed is there again; one that no longer passes the check stays stored and out of use. */
export function restoreConnectors() {
  for (const [id, x] of Object.entries(kept())) {
    const r = connectorFromPackage(x?.m, x?.files ?? {}, { dev: x?.dev });
    if ("connector" in r && r.connector.id === id) CONNECTORS[id] ??= r.connector;
  }
}
export const removeConnector = (id: string) => { const { [id]: _, ...rest } = kept(); keep(rest); delete CONNECTORS[id]; };
