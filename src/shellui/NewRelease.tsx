// The web: a newer release's service worker takes over open tabs at once (public/sw.js), but their page stays the old one until a reload. Say so.
import { useSyncExternalStore } from "react";
import { w } from "@utopia/core/host";
import { Btn } from "@utopia/core/ui";

let newer = false;
const heard = new Set<() => void>(), sw = globalThis.navigator?.serviceWorker; // none on phones
if (sw) {
  let had = !!sw.controller; // the first worker taking a page is the install, not an update
  sw.addEventListener("controllerchange", () => {
    if (had) { newer = true; heard.forEach((f) => f()); }
    had = true;
  });
  // a tab left open never navigates, so the browser never looks for a new release by itself
  globalThis.document?.addEventListener("visibilitychange", () => void (document.visibilityState === "visible" && sw.getRegistration().then((r) => r?.update()).catch(() => undefined)));
}
const subscribe = (f: () => void) => (heard.add(f), () => void heard.delete(f));

export function NewRelease() {
  const show = useSyncExternalStore(subscribe, () => newer, () => false);
  return show ? <Btn label={w("A new version is ready. Reload")} onPress={() => location.reload()} /> : null;
}
