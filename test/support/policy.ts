import { policyProblem } from "@utopia/net/egress";
import { verify, type Signature } from "@utopia/spec/sign";

/** Puts an admin's policy file where the OS's managed config writes it (`utopia:policy`), as the admin's own tool does: checked first, null takes it away. The app itself only reads it. */
export function putPolicy(raw: string | object | null): string {
  if (raw === null) return localStorage.removeItem("utopia:policy"), "";
  let v: unknown;
  try { v = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return "The policy isn't valid JSON"; }
  const bad = policyProblem(v), pin = localStorage.getItem("utopia:policyKey");
  if (bad) return bad;
  if (pin && verify(v as { signature?: Signature }) !== pin) return "The policy isn't signed by this device's policy key";
  localStorage.setItem("utopia:policy", JSON.stringify(v));
  return "";
}
