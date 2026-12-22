// Secrets for a headless host (the `utopia` command, scripts/utopia.mts): the same secret()/setSecret() as packages/native/secrets.ts,
// kept in one JSON file the owner's user alone can read (0600), written atomically. Phones use the Keychain; a Pi has none, so this is
// the file to protect like a device. Its path: UTOPIA_SECRETS, else secrets.json beside the store.
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Secret } from "@utopia/net/secrets";
import { parseJson } from "@utopia/util/json";

const path = () => process.env.UTOPIA_SECRETS ?? join(dirname(process.env.UTOPIA_STORE ?? "utopia-data/store.json"), "secrets.json");
let mem: Record<string, string> | null = null;
const load = (): Record<string, string> => {
  if (mem) return mem;
  let raw: string;
  try { raw = readFileSync(path(), "utf8"); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return (mem = {});
    throw e; // unreadable: do not pretend it is empty
  }
  try { mem = parseJson<Record<string, string>>(raw); } catch (e) {
    // corrupt: keep the bytes recoverable, never overwrite them with a one-key file
    renameSync(path(), `${path()}.bad-${Date.now()}`);
    throw new Error(`secrets file corrupt, moved aside: ${(e as Error).message}`); // error-ok: headless host console, names the real cause
  }
  return mem;
};

/** "" when there is none. */
export const secret = (n: Secret): string => load()[n] ?? "";

/** "" removes it. */
export function setSecret(n: Secret, v: string) {
  const all = { ...load() };
  if (v) all[n] = v;
  else delete all[n];
  const p = path();
  mkdirSync(dirname(p), { recursive: true, mode: 0o700 });
  writeFileSync(`${p}.tmp`, JSON.stringify(all), { mode: 0o600 });
  renameSync(`${p}.tmp`, p);
  chmodSync(p, 0o600);
  mem = all;
}
