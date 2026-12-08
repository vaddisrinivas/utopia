import { Platform } from "react-native";
import { library, type Listing } from "../../utopia/device";
import type { UtopiaPackage } from "../../utopia/package";

const full = new Map<string, Promise<UtopiaPackage>>();
/** The whole file behind a listing, downloaded once: the sheet reads its hosts and links, and Get installs that same copy. */
export const details = (p: Listing) => {
  const k = `${p.utopia.id}@${p.utopia.rev ?? ""}@${p.url ?? ""}`;
  let got = full.get(k);
  if (!got) full.set(k, (got = library.fetchApp(p)));
  got.catch(() => full.delete(k)); // a failed download is tried again, not remembered
  return got;
};

let pub: Promise<string> | undefined;
/** The fingerprint the web catalog's index says signs it (the index entries themselves carry none). */
export const indexPublisher = () =>
  (pub ??= Platform.OS !== "web" ? Promise.resolve("") : fetch(`${process.env.EXPO_BASE_URL ?? ""}/catalog/index.json`).then((r) => r.json()).then((j) => (typeof j?.publisher === "string" ? j.publisher : "")).catch(() => ""));
