/**
 * Ordered download origins for the tool pack and the catalog: the home site first, then mirrors (brand.json `mirrors`, or EXPO_PUBLIC_MIRRORS, comma-separated).
 * A mirror is only a place to get the same bytes: the signed index and each file's sha256 are checked whatever origin served them, so a lying mirror is skipped.
 */
import brand from "../../brand.json";
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("catalog");

export const extraMirrors = (): string[] =>
  [...((brand as { mirrors?: string[] }).mirrors ?? []), ...(process.env.EXPO_PUBLIC_MIRRORS?.split(",") ?? [])].map((m) => m.trim().replace(/\/$/, "")).filter(Boolean);

/** Fetches `path` from each base in order; the first that answers ok and passes `check` (throws to reject) wins. Throws the first failure when none does. */
export async function fetchFirst(bases: string[], path: string, check?: (res: Response, base: string) => Promise<void> | void, fresh = false): Promise<{ res: Response; base: string }> {
  let first: unknown;
  for (const base of bases) {
    try {
      const res = await fetch(`${base}${path}`, fresh ? { cache: "no-cache" } : undefined); // no-cache: revalidate (a 304 costs nothing), never serve a stale copy from the HTTP cache
      if (!res.ok) throw new Error(`${res.status}`);
      await check?.(res.clone(), base);
      return { res, base };
    } catch (e) { first ??= e; }
  }
  throw first ?? new Error("no origin");
}
