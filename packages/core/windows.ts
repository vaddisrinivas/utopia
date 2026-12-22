// Multi-window (ADR 0070, R4): one app in its own window. The desktop apps ask their shell; the web opens a new tab/window on the app's link. Windows of one app share its data through the
// storage adapter, so a change made in one shows in the other without anything here.
import { link } from "@utopia/util/brand";
import { desktop } from "@utopia/sync/desktop";

export const windowUrl = (app: string, base = globalThis.location?.href ?? "") => { try { const u = new URL(base); u.hash = `#/app/${encodeURIComponent(app)}`; return u.toString(); } catch { return link(`app/${encodeURIComponent(app)}`); } };
/** Open `app` in a new window; resolves false when the platform blocked it (a popup blocker), so the caller can fall back to opening in place. */
export async function openWindow(app: string): Promise<boolean> {
  const d = await desktop().catch(() => null);
  if (d?.ops.includes("window")) { try { await d.call("window" as never, { url: link(`app/${encodeURIComponent(app)}`) }); return true; } catch { /* fall through to the page's own window */ } }
  const w = globalThis.open?.(windowUrl(app), "_blank", "popup,width=900,height=700");
  return !!w;
}
