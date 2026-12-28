// ADR 0068 / L24: what the registry client remembers between runs: the highest index seq and signer epoch it has accepted (so an older index is a rollback), and the signer certs it has seen (so a revoked key stays dead).
import { verifyAgainst, type Cert, type Pin, type SignedIndex } from "../../relay/registry/index";

const PIN = "utopia:registry-pin", CERTS = "utopia:registry-certs";
const get = <T>(k: string, d: T): T => { try { return JSON.parse(globalThis.localStorage?.getItem(k) ?? "") as T; } catch { return d; } };
export const loadPin = (): Pin => get(PIN, { seq: 0, epoch: 0 });

/** Verify a fetched index against the pinned root key and what was stored; on success store the new pin and the signer cert. */
export function acceptIndex(doc: SignedIndex, root: string, now?: number) {
  const certs = get<Cert[]>(CERTS, []), r = verifyAgainst(doc, root, loadPin(), now, certs);
  if (r.ok) {
    globalThis.localStorage?.setItem(PIN, JSON.stringify(r.pin));
    globalThis.localStorage?.setItem(CERTS, JSON.stringify([...certs.filter((c) => c.key !== doc.cert.key), doc.cert]));
  }
  return r;
}
