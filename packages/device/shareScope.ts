// Short codes for a live share of one app: its invite travels under one code (sync/shortcode.ts) or the https link that carries it. Receiving takes the code or
// link back; one made by an older Utopia may carry several apps. A whole workspace has a share of its own (workspaceShare.ts, ADR 0167).
import { staysIn } from "@utopia/net/manage";
import { shareLink, shareText } from "@utopia/runtime/session/shared";
import { putShort, shortLink, shortMail, takeShort } from "@utopia/sync/shortcode";
import { UserError } from "@utopia/util/say";
import { defaultRelay } from "./bundle";
import { library, SameApp } from "./device";
import { webBase } from "./sharing";
import { nameForOthers } from "@utopia/runtime/descriptor";

const relayFor = (relay?: string) => { const r = relay ?? (defaultRelay() || library.syncConfig()?.relay || ""); if (!/^https?:\/\//.test(r)) throw new UserError("Sharing by code needs a relay: add one in Settings, Sync"); return r; };
/** Shares an app (one already shared keeps its share) and returns its code and the https link that carries it. */
export async function shareCode(id: string, relay?: string): Promise<{ code: string; url: string }> {
  const r = relayFor(relay);
  staysIn(id, library.get(id)?.name);
  if (library.shareOf(id) && !library.shareSent(id)) await library.syncShared(id); // started while no relay answered: a code for it would open nothing
  const code = await putShort(shortMail(r), [shareText(library.shareOf(id) ?? (await library.share(id, r, nameForOthers())))]);
  return { code, url: shortLink(new URL(webBase()).host, code) };
}
/** A code or its link, from a typed box, a camera or a scan: joins every share it carries (skipping any this device already shares) and returns the app ids; an app this device has but doesn't share goes to `ask` instead. */
export async function joinCode(text: string, relay?: string, ask: SameApp[] = [], gone?: () => boolean): Promise<string[]> {
  const out: string[] = [];
  for (const t of await takeShort(shortMail(relayFor(relay)), text)) {
    if (gone?.()) break;
    try { out.push((await library.join(t, nameForOthers())).app); } catch (e) { if (e instanceof SameApp) ask.push(e); else if (!(e instanceof UserError && /already share/.test(e.message))) throw e; } // an app this device already shares stays as it is; one it only has waits for a yes (`ask`)
  }
  return out;
}
/** The https link for an app's live share (started on the default public relays if it isn't shared yet): a few hundred characters, so any app fits in a QR. Its data goes with it: only after the person said yes to a live share. */
export async function shareLinkOf(id: string): Promise<string> {
  staysIn(id, library.get(id)?.name);
  if (!library.shareSent(id)) await (library.shareOf(id) ? library.syncShared(id) : library.share(id, "", nameForOthers())); // a link before the first upload would open nothing; when it fails the person hears why, and Sync now tries again
  const c = library.shareOf(id);
  if (!c) throw new UserError("Too large for a QR: share it as a link or a file");
  return shareLink(c, new URL(webBase()).host);
}
