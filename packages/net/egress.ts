import { buildPolicy } from "./build";
import { verify, type Signature } from "@utopia/spec/sign";

// Managed policy (admin/MDM, H081): one JSON file an organisation puts on a device. No server: the file is read from local storage, where the
// OS's managed config or the admin's script writes it. Each list is an allow-list when present (absent = no limit); `deny` lists permissions
// no app may use. If a policy key is pinned (`utopia:policyKey`), the file must be signed by it (sign.ts); else the file's presence is the trust.
export type Policy = { hosts?: string[]; deny?: string[]; relays?: string[]; ai?: string[]; sources?: string[]; signature?: Signature };
const KEY = "utopia:policy", PIN = "utopia:policyKey", LISTS = ["hosts", "deny", "relays", "ai", "sources"] as const;
const ls = () => globalThis.localStorage;

/** Why a policy file is not usable, or null. */
function policyProblem(v: unknown): string | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return "A policy is a JSON object";
  const p = v as Record<string, unknown>;
  for (const k of Object.keys(p)) if (k !== "signature" && !(LISTS as readonly string[]).includes(k)) return `Unknown policy key "${k}"`;
  for (const k of LISTS) if (k in p && !(Array.isArray(p[k]) && (p[k] as unknown[]).every((x) => typeof x === "string" && x))) return `${k}: a list of non-empty strings`;
  return null;
}

/** Install a policy (text or object), or clear it with null. Returns the problem, or "" when it is in force. */
export function setPolicy(raw: string | object | null): string {
  if (raw === null) return ls().removeItem(KEY), "";
  let v: unknown;
  try {
    v = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return "The policy isn't valid JSON";
  }
  const bad = policyProblem(v);
  if (bad) return bad;
  const pin = ls().getItem(PIN);
  if (pin && verify(v as Policy) !== pin) return "The policy isn't signed by this device's policy key";
  ls().setItem(KEY, JSON.stringify(v));
  return "";
}
/** Pin the key policies must be signed with (or "" to stop requiring it). */
export const pinPolicyKey = (key: string) => (key ? ls().setItem(PIN, key) : ls().removeItem(PIN));

export const policy = (): Policy => {
  try {
    const v = JSON.parse(ls().getItem(KEY) ?? "");
    return policyProblem(v) ? {} : v;
  } catch {
    return {};
  }
};
export const managed = () => !!ls().getItem(KEY);

const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase(); } catch { return u.toLowerCase(); } };
/** A host (or a URL's) is in the list when it equals an entry or is a subdomain of one. */
const within = (list: string[] | undefined, host: string) => !list || list.some((h) => { const e = hostOf(h.includes("/") ? h : `https://${h}`); return host === e || host.endsWith(`.${e}`); });

// A custom build (build.ts) bakes its own limits in: both it and the admin's file must allow.
const both = (k: "hosts" | "relays" | "sources") => (url: string) => within(policy()[k], hostOf(url)) && within(buildPolicy()[k], hostOf(url));
export const hostAllowed = both("hosts");
export const relayAllowed = both("relays");
export const sourceAllowed = both("sources");
/** Where a request may go (net/fetch.ts runs this first): the build's egress list always; the admin's list for the kind of place (web hosts, a relay, a catalog). */
export type Gate = "hosts" | "relays" | "sources" | "any";
export const allowedFor = (g: Gate, url: string) => (g === "any" ? within(buildPolicy().hosts, hostOf(url)) : { hosts: hostAllowed, relays: relayAllowed, sources: sourceAllowed }[g](url) && within(buildPolicy().hosts, hostOf(url)));
/** An AI provider by name ("Claude", "OpenAI") or server host. */
export const aiAllowed = (provider: string) => { const l = policy().ai; return !l || l.some((x) => x.toLowerCase() === provider.toLowerCase()) || within(l, provider.toLowerCase()); };
export const permAllowed = (perm: string) => !policy().deny?.includes(perm) && !buildPolicy().deny?.includes(perm);
