// policy@1 (CFG1, ADR 0096 draft): the numbers an operator may change without a rebuild, as a signed JSON beside the app.
// Pure: no fetch, no storage. A loader fetches the file, calls accept(), and keeps the last good result; absent policy = LIMITS as compiled.
// SAFETY values (depth, scriptMs, scriptKB) are never settable: the file may only tighten them (`tighten`), clamped to the code floor.
// Backward compatibility: new module, no format or contract change; a higher `policy` major is refused, so an old build keeps its defaults.
import { verify, type Signature } from "../sign";
import { LIMITS } from "./format";

export const POLICY_VERSION = 1;
/** Config class: any positive whole number up to the ceiling (a runaway-loop bound stays in code). */
export const CONFIG_CEIL = { fileKB: 1_048_576, bridgeKB: 1_048_576, actions: 10_000, functions: 1_000 } as const;
/** Safety class: the code floor; a policy can only go below it. */
export const FLOOR = { depth: LIMITS.depth, scriptMs: LIMITS.scriptMs, scriptKB: LIMITS.scriptKB } as const;
export type ConfigKey = keyof typeof CONFIG_CEIL;
export type SafetyKey = keyof typeof FLOOR;

export type PolicyDoc = {
  policy: typeof POLICY_VERSION;
  /** Monotonic: a lower version than the stored one is a rollback and is refused. */
  version: number;
  /** Epoch ms after which the file is refused (a stale policy must not outlive its operator's intent). */
  notAfter?: number;
  limits?: Partial<Record<ConfigKey, number>>;
  tighten?: Partial<Record<SafetyKey, number>>;
  signature?: Signature;
};
export type Effective = { limits: Record<ConfigKey | SafetyKey, number>; notes: string[] };

const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** What is wrong with the shape of a policy file, or "" when it is fine. */
export function policyProblem(v: unknown): string {
  if (!plain(v)) return "the policy is not an object";
  if (v.policy !== POLICY_VERSION) return `policy ${String(v.policy)} is not understood by this build (policy@${POLICY_VERSION})`;
  if (!whole(v.version)) return "policy.version must be a positive whole number";
  if (v.notAfter !== undefined && typeof v.notAfter !== "number") return "policy.notAfter must be a time in ms";
  for (const [group, keys] of [["limits", CONFIG_CEIL], ["tighten", FLOOR]] as const) {
    const g = v[group];
    if (g === undefined) continue;
    if (!plain(g)) return `policy.${group} must be an object`;
    for (const [k, n] of Object.entries(g)) {
      if (!(k in keys)) return `policy.${group}.${k} is not a setting${group === "limits" && k in FLOOR ? " (a safety limit can only be tightened: use tighten)" : ""}`;
      if (!whole(n)) return `policy.${group}.${k} must be a positive whole number`;
    }
  }
  return "";
}

/** The numbers in force: the compiled LIMITS, then the policy's config values (up to the ceiling), then its tightened safety values (never above the floor). */
export function effective(doc?: PolicyDoc | null): Effective {
  const limits = { fileKB: LIMITS.fileKB, bridgeKB: LIMITS.bridgeKB, actions: LIMITS.actions, functions: LIMITS.functions, ...FLOOR } as Effective["limits"];
  const notes: string[] = [];
  if (!doc) return { limits, notes };
  for (const [k, n] of Object.entries(doc.limits ?? {}) as [ConfigKey, number][]) {
    limits[k] = Math.min(n, CONFIG_CEIL[k]);
    if (n > CONFIG_CEIL[k]) notes.push(`limits.${k} ${n} is above the ceiling ${CONFIG_CEIL[k]}; using the ceiling`);
  }
  for (const [k, n] of Object.entries(doc.tighten ?? {}) as [SafetyKey, number][]) {
    limits[k] = Math.min(n, FLOOR[k]);
    if (n > FLOOR[k]) notes.push(`tighten.${k} ${n} is above the safety floor ${FLOOR[k]}; using the floor`);
  }
  return { limits, notes };
}

export type Context = {
  /** The pinned operator key; a signed file must verify to it. */
  pinned?: string;
  /** Dev and localhost builds only: accept a file with no signature. */
  allowUnsigned?: boolean;
  now: number;
  /** The version of the last accepted policy (none yet = 0). */
  stored?: number;
};
export type Verdict = { ok: true; doc: PolicyDoc; effective: Effective } | { ok: false; why: string };

/** Parse -> shape -> signature -> not rolled back -> not expired. The caller keeps its last good policy on `ok: false` (the app never fails to start for policy). */
export function accept(input: unknown, ctx: Context): Verdict {
  const bad = policyProblem(input);
  if (bad) return { ok: false, why: bad };
  const doc = input as PolicyDoc;
  const signer = verify(doc);
  if (signer === false) return { ok: false, why: "the policy's signature does not match its content" };
  if (signer === null ? !ctx.allowUnsigned : !!ctx.pinned && signer !== ctx.pinned) return { ok: false, why: signer === null ? "the policy is not signed" : "the policy is signed by another key than the pinned one" };
  if (doc.version < (ctx.stored ?? 0)) return { ok: false, why: `policy version ${doc.version} is older than ${ctx.stored} already in use` };
  if (doc.notAfter !== undefined && doc.notAfter < ctx.now) return { ok: false, why: "the policy has expired" };
  return { ok: true, doc, effective: effective(doc) };
}
