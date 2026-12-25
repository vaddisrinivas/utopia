import { buildPolicy } from "./build";
import { verify, type Signature } from "@utopia/spec/sign";
import { ls } from "@utopia/util/store";
import { tryParse } from "@utopia/util/json";

// Managed policy (admin/MDM, H081): one JSON file an organisation puts on a device. No server: the file is read from local storage, where the
// OS's managed config or the admin's script writes it. Each list is an allow-list when present (absent = no limit); `deny` lists permissions
// no app may use. If a policy key is pinned (`utopia:policyKey`), the file must be signed by it (sign.ts); else the file's presence is the trust.
export type Policy = { hosts?: string[]; deny?: string[]; relays?: string[]; ai?: string[]; sources?: string[]; signature?: Signature };
const KEY = "utopia:policy", PIN = "utopia:policyKey", LISTS = ["hosts", "deny", "relays", "ai", "sources"] as const;

/** Why a policy file is not usable, or null. */
export function policyProblem(v: unknown): string | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return "A policy is a JSON object";
  const p = v as Record<string, unknown>;
  for (const k of Object.keys(p)) if (k !== "signature" && !(LISTS as readonly string[]).includes(k)) return `Unknown policy key "${k}"`;
  for (const k of LISTS) if (k in p && !(Array.isArray(p[k]) && (p[k] as unknown[]).every((x) => typeof x === "string" && x))) return `${k}: a list of non-empty strings`;
  return null;
}

/** Pin the key policies must be signed with (or "" to stop requiring it). */
export const pinPolicyKey = (key: string) => (key ? ls().setItem(PIN, key) : ls().removeItem(PIN));

type Lists = (k: "deny" | "hosts" | "ai" | "sources", app?: string) => string[][];
let asked: Lists | undefined;
/** rules.ts puts its lists in when it loads, so what only needs a relay doesn't carry it. Before that, a device with rules kept allows nothing. */
export const setRules = (l: Lists) => void (asked = l);
const waits = () => { const s = ls(); return !asked && Array.from({ length: s?.length ?? 0 }, (_, i) => s.key(i)).some((k) => k?.startsWith("utopia:rules:")); };
const ruleLists: Lists = (k, app) => asked?.(k, app) ?? (waits() ? [[]] : []);

const SHUT: Policy = { hosts: [], relays: [], ai: [], sources: [] }; // and every permission (permAllowed)
let last: { raw: string; pin: string | null; policy: Policy } | undefined;
/** The file in force. Damaged, or changed after it was signed: SHUT, since what it limited can't be known. Checked again whenever its text changes. */
export const policy = (): Policy => {
  const raw = ls()?.getItem(KEY) ?? null, pin = ls()?.getItem(PIN) ?? null;
  if (raw == null) return {};
  if (last?.raw === raw && last.pin === pin) return last.policy;
  const v = tryParse<unknown>(raw, null), good = !policyProblem(v) && (!pin || verify(v as Policy) === pin);
  return (last = { raw, pin, policy: good ? (v as Policy) : SHUT }).policy;
};
export const managed = () => ls().getItem(KEY) != null;
export const policyBroken = () => policy() === SHUT;

const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase(); } catch { return u.toLowerCase(); } };
/** A host (or a URL's) is in the list when it equals an entry or is a subdomain of one. */
const within = (list: string[] | undefined, host: string) => !list || list.some((h) => { const e = hostOf(h.includes("/") ? h : `https://${h}`); return host === e || host.endsWith(`.${e}`); });

// A custom build (build.ts) bakes its own limits in, and a workspace's owner may set some (rules.ts): it, the admin's file and every rule must allow. `app`: who asks, for rules on some apps only.
const both = (k: "hosts" | "sources") => (url: string, app?: string) => [policy()[k], buildPolicy()[k], ...ruleLists(k, app)].every((l) => within(l, hostOf(url)));
export const hostAllowed = both("hosts");
/** No rule limits relays: the next rules come over them. */
export const relayAllowed = (url: string) => within(policy().relays, hostOf(url)) && within(buildPolicy().relays, hostOf(url));
const from = both("sources");
export const sourceAllowed = (url: string) => from(url);
/** Where a request may go (net/fetch.ts runs this first): the build's egress list always; the admin's list for the kind of place (web hosts, a relay, a catalog). */
export type Gate = "hosts" | "relays" | "sources" | "any";
export const allowedFor = (g: Gate, url: string, app?: string) => (g === "any" ? within(buildPolicy().hosts, hostOf(url)) : { hosts: hostAllowed, relays: relayAllowed, sources: sourceAllowed }[g](url, app) && within(buildPolicy().hosts, hostOf(url)));
/** An AI provider by name ("Claude", "OpenAI") or server host. */
export const aiAllowed = (provider: string, app?: string) => [policy().ai, ...ruleLists("ai", app)].every((l) => !l || l.some((x) => x.toLowerCase() === provider.toLowerCase()) || within(l, provider.toLowerCase()));
/** No AI at all, this device's own model included: some list is there and empty. */
export const aiOff = (app?: string) => [policy().ai, ...ruleLists("ai", app)].some((l) => l && !l.length);
export const permAllowed = (perm: string, app?: string) => !policyBroken() && !waits() && !ruleLists("deny", app).some((l) => l.includes(perm)) && !policy().deny?.includes(perm) && !buildPolicy().deny?.includes(perm);
