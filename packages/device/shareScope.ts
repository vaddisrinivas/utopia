// One share flow for an app, a workspace and Personal: every app in the scope is shared on the relay (the existing live share and its invite), and the invites
// travel under one short code (sync/shortcode.ts) or its https link. Receiving takes the same code or link back. Stored formats are unchanged: only the code is new.
import { shareLink, shareText } from "@utopia/runtime/session/shared";
import { putShort, shortLink, shortMail, takeShort } from "@utopia/sync/shortcode";
import { UserError } from "@utopia/util/say";
import { defaultRelay } from "./bundle";
import { library, SameApp } from "./device";
import { webBase } from "./sharing";
import { PERSONAL, holds } from "./workspace";

export type Scope = { kind: "app"; id: string } | { kind: "workspace"; id: string } | { kind: "personal" };
/** The apps a scope covers. */
export const appsIn = (s: Scope) => (s.kind === "app" ? [s.id] : library.ids().filter((a) => holds(a, s.kind === "personal" ? PERSONAL : s.id)));
const relayFor = (relay?: string) => { const r = relay ?? (defaultRelay() || library.syncConfig()?.relay || ""); if (!/^https?:\/\//.test(r)) throw new UserError("Sharing by code needs a relay: add one in Settings, Sync"); return r; };
/** Shares everything in the scope (apps already shared keep their share) and returns its code and the https link that carries it. */
export async function shareScope(s: Scope, relay?: string): Promise<{ code: string; url: string; apps: string[] }> {
  const r = relayFor(relay), apps = appsIn(s);
  if (!apps.length) throw new UserError("There is nothing to share here yet");
  const texts: string[] = [];
  for (const id of apps) texts.push(shareText(library.shareOf(id) ?? (await library.share(id, r, ""))));
  const code = await putShort(shortMail(r), texts);
  return { code, url: shortLink(new URL(webBase()).host, code), apps };
}
/** A code or its link, from a typed box, a camera or a scan: joins every share it carries (skipping any this device already shares) and returns the app ids; an app this device has but doesn't share goes to `ask` instead. */
export async function joinCode(text: string, relay?: string, ask: SameApp[] = []): Promise<string[]> {
  const out: string[] = [];
  for (const t of await takeShort(shortMail(relayFor(relay)), text)) {
    try { out.push((await library.join(t)).app); } catch (e) { if (e instanceof SameApp) ask.push(e); else if (!(e instanceof UserError && /already share/.test(e.message))) throw e; } // an app this device already shares stays as it is; one it only has waits for a yes (`ask`)
  }
  return out;
}
/** The https link for an app's live share (started on the default public relays if it isn't shared yet): a few hundred characters, so any app fits in a QR. */
export async function shareLinkOf(id: string): Promise<string> {
  let c = library.shareOf(id);
  if (!c) { // the share is registered before its first upload, so the link is valid at once; the upload gets 5 s here and goes on in the background
    const first = library.share(id, "", ""), wait = new Promise<"slow">((r) => setTimeout(() => r("slow"), 5000));
    try { if ((await Promise.race([first, wait])) === "slow") first.catch(() => undefined); } catch (e) { if (e instanceof UserError && !library.shareOf(id)) throw e; } // a failed first upload leaves the share registered: its link works and sync retries
    c = library.shareOf(id);
    if (!c) throw new UserError("Too large for a QR: share it as a link or a file");
  }
  return shareLink(c, new URL(webBase()).host);
}
