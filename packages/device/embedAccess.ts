// ADR 0129: what `Embed {app}` may draw of another app: the lists the embedding app may read, by the one rule every read follows (channel.ts `can`: its `uses`/`reads`, the other app's `shares`, your yes).
import { useSyncExternalStore } from "react";
import { onAccess } from "@utopia/runtime/perms";
import { mayShow, onOwn } from "@utopia/runtime/shut";
import { onLocks } from "@utopia/sync/applock";
import { DATA_VERSION } from "@utopia/runtime/package";
import { library } from "./device";
import { linked } from "./home";

/** The data as JSON text (a stable value to key the embed's runtime on), "locked", or "" when this app may not read the other one. */
const access = (host: string, app: string): string => {
  const reader = library.get(host), lists = reader ? (linked(reader) as Record<string, object>)[app] : undefined;
  if (!lists) return ""; // nothing of the other app was read
  const data = library.data(app);
  return data?.$locked || !mayShow(app, `app:${host}`) ? "locked" : JSON.stringify({ ...lists, [DATA_VERSION]: data?.[DATA_VERSION] });
};

/** Read again when a list is saved, a sync lands a permission changes or a lock opens or shuts, so taking it away clears an embed that is on screen. */
const subscribe = (f: () => void) => {
  const offs = [library.onSave?.(f), library.onSynced?.(f), onAccess(f), onLocks(f), onOwn(f)];
  return () => offs.forEach((off) => off?.());
};

export const useEmbedData = (host: string, app: string): string => useSyncExternalStore(subscribe, () => access(host, app), () => access(host, app));
