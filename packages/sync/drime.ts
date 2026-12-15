// Drime (drime.cloud) as your folder. Off until you paste your own access token in Settings; the token stays on this
// device with the other secrets (secrets.ts). The client and store (packages/drime) load only once Drime is used.
// Phones only: Drime's API sends CORS headers for its own origins alone (checked 2026-12-07), so browsers and the Mac app
// (a web view) can't reach it; Settings offers it on phones.
import type { Store } from "./folder";
import { secret, setSecret } from "../../packages/native/secrets";

const memo: { folder?: number } = {};
const load = () => import("../../packages/drime/store");

export const drimeOn = () => !!secret("drime");
export const forgetDrime = () => (delete memo.folder, drimeOn() && setSecret("drime", ""));

/** Settings' Connect: checks the token with Drime first, so a wrong one is never kept. Its first round has no base, so nothing reads as deleted. */
export async function connectDrime(token: string) {
  const t = token.trim();
  if (!t) throw new Error("Paste an access token from Drime (Account settings → Developers)");
  await (await load()).drimeUser(t);
  forgetDrime();
  setSecret("drime", t);
  const ls = globalThis.localStorage;
  ls.setItem("utopia:folderName", "Drime");
  ls.removeItem("utopia:folderBase");
  return "Drime";
}

/** Drime for one sync round, or null when it isn't on. */
export async function openDrime(): Promise<Store | null> {
  const t = secret("drime");
  return t ? (await load()).drimeStore(t, memo) : null;
}
