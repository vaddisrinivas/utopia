// First run of a fork's build (brand.json "bundle", docs/guide/fork.md): its starters, AI server, and one-app or kiosk mode.
import { router } from "expo-router";
import { log } from "@utopia/net/log";
import { BRAND } from "@utopia/util/brand";
import { catalog, loadStarters } from "@utopia/runtime/bundled";
import { library, readPackage, type Listing } from "./device";
import { lockTo } from "./lock";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { showAsOne } from "./solo";

const b = BRAND.bundle ?? {};

/** First run: the brand's starters, AI server, and one-app or kiosk mode. Errors are logged, never thrown: the app still opens. */
export async function firstRun() {
  if (b.ai?.url && !library.aiUrl()) globalThis.localStorage.setItem("utopia:ai-url", b.ai.url);
  if (b.ai?.model && !library.model()) globalThis.localStorage.setItem("utopia:model", b.ai.model);
  if (!b.starters && !b.solo && !b.lock) return;
  const want = new Set([...(b.starters ?? []), ...(b.solo ? [b.solo] : []), ...(b.lock ? [b.lock] : [])]);
  const shipped = new Map((await loadStarters()).map((p) => [p.utopia.id, p]));
  const list = [...want].some((id) => !shipped.has(id)) ? await catalog() : [];
  for (const id of want) {
    if (library.get(id)) continue;
    const l: Listing | undefined = shipped.get(id) ?? list.find((x) => x.utopia.id === id);
    if (!l) { console.warn(`brand.json bundle: no app "${id}" in apps/`); continue; }
    try {
      library.install(l.url ? await readPackage(l.url) : (l as UtopiaPackage), undefined, true);
    } catch (e) {
      log(id, "save", `brand.json bundle couldn't install ${id} (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  const one = b.solo && library.get(b.solo);
  if (one) showAsOne(one);
  if (b.lock && library.get(b.lock)) lockTo(b.lock), router.replace(`/app/${b.lock}` as never);
}
