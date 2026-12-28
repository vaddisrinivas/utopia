// The one box (home, sidebar, /find): what a typed line finds, in the order it is shown.
import type { HomeFolder } from "@utopia/util/homeFolder";
import type { UtopiaPackage } from "./package";
import { read, shortOf } from "./session/invite";
import { UserError } from "@utopia/util/say";
import { fold } from "@utopia/util/text";
import { searchApps } from "./search";
import { findCode } from "@utopia/runtime/session/findcode";
type Folder = HomeFolder & { list: UtopiaPackage[] }; // a home folder with its apps (src/shell/Folders.ts)
export { findCode }; // re-exported so shell callers take one import (src must not grow)

/** A match inside an app's list (device/home.ts `find`). */
export type DataHit = { app: UtopiaPackage; key: string; text: string; id?: string };
export type Hit =
  | { kind: "app"; app: UtopiaPackage } // installed: opens
  | { kind: "folder"; folder: Folder } // a home folder, by name: opens its menu
  | { kind: "get"; app: UtopiaPackage } // from Discover, not installed: installs, then opens
  | { kind: "data"; hit: DataHit } // inside an app
  | { kind: "ask" } // hand the text to the assistant
  | { kind: "create" } // hand the text to Create
  | { kind: "go"; to: string; icon: string; label: string } // a suggestion on the empty box
  | { kind: "code"; code: "share" | "sync" | "app" | "live" | "code" }; // a pasted Utopia code: join the share, pair sync, or take in the app

const WORD = /[\s\p{P}]+/u;
/** A name as compared with the typed text: case, accents and extra spaces do not count. */
const tidy = (s: string) => fold(s).trim().replace(/\s+/g, " ");

/** Apps by name, then by what they say they are for; best first. An exact name, a name that starts with it, a word that does, any part of it (any script), then description and category, then typo-tolerant. */
export function matchApps<T extends UtopiaPackage>(apps: T[], q: string, max = 8, typos = true): T[] {
  const n = tidy(q);
  if (!n) return [];
  const rank = (a: UtopiaPackage) => {
    const name = tidy(a.name);
    return name === n ? 0 : name.startsWith(n) ? 1 : name.split(WORD).some((w) => w.startsWith(n)) ? 2 : name.includes(n) || fold(a.utopia.id).startsWith(n) ? 3 : fold(`${a.description} ${a.utopia.category ?? ""}`).includes(n) ? 4 : 9;
  };
  const sure = apps.map((a) => [a, rank(a)] as const).filter(([, r]) => r < 9).sort((a, b) => a[1] - b[1]).map(([a]) => a);
  return [...new Set([...sure, ...(searchApps(apps, q, 8, typos) as T[])])].slice(0, max);
}

/** Every row of the box, in order: an app named exactly as typed (installed, then Get), Apps, Get, In your apps, Settings and Add actions (go), then Ask and Create with the text. Enter takes the first. */
export function boxHits(q: string, o: { apps: UtopiaPackage[]; store: UtopiaPackage[]; data: DataHit[]; folders?: Folder[]; go?: Hit[]; ask: boolean; create: boolean }): Hit[] {
  if (!q.trim()) return [];
  const code = codeOf(q);
  // two five-letter words joined by a dash are shaped like a short code: unless typed in capitals or as a link, they also stay a search
  const f = findCode(q), words = code === "code" && !!f && !f.link && /[a-z]/.test(f.code);
  if (code && !words) return [{ kind: "code", code }]; // a pasted code is only ever that
  const exact = (name: string) => tidy(name) === tidy(q), typos = ![...o.apps, ...o.store].some((a) => exact(a.name)); // a name typed in full needs no guesses
  const mine = matchApps(o.apps, q, 8, typos), got = matchApps(o.store, q, 4, typos).filter((p) => !o.apps.some((a) => a.utopia.id === p.utopia.id));
  const rows: Hit[] = [
    ...mine.map((app) => ({ kind: "app", app }) as Hit), ...(o.folders ?? []).filter((f) => fold(f.name).includes(fold(q.trim()))).map((folder) => ({ kind: "folder", folder }) as Hit), ...got.map((app) => ({ kind: "get", app }) as Hit),
  ];
  const named = (h: Hit) => Number((h.kind === "app" || h.kind === "get") && exact(h.app.name));
  const go = o.go ?? [], sorted = rows.sort((a, b) => named(b) - named(a)), later = (h: Hit) => go.length > 0 && h.kind === "get" && !named(h); // a setting beats an app not installed yet
  const hand: Hit[] = [...(o.ask ? [{ kind: "ask" } as Hit] : []), ...(o.create ? [{ kind: "create" } as Hit] : [])];
  const found = [...sorted.filter((h) => !later(h)), ...(go.length ? [...go, ...sorted.filter(later)] : []), ...o.data.map((hit) => ({ kind: "data", hit }) as Hit), ...(code ? [{ kind: "code", code } as Hit] : [])];
  return q.trim().split(WORD).length >= 4 && !sorted.some(named) ? [...hand, ...found] : [...found, ...hand]; // a sentence is something to ask, not a name
}

/** A pasted share link, sync pairing, live-play link or code, or app link (same rules as the scanner). */
export const codeOf = (q: string): "share" | "sync" | "app" | "live" | "code" | null => {
  const x = findCode(q)?.code ?? q.trim(); // a code inside a sentence counts (findcode.ts)
  if (/(^|#)[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/.test(x) && shortOf(x)) return "code"; // ABCDE-FGHJK (the dash keeps a 10-letter word a search), or its https link // error-ok: returns a code kind, not a sentence
  if (x.startsWith("utopia-sync:")) return "sync";
  try { return read(x, 0).transport === "realtime" ? "live" : "share"; } catch { return /^utopia-(share|invite):/.test(x) ? "share" : /^https?:\/\/\S+\/open#\S+$/.test(x) ? "app" : null; } // (now 0: an expired invite is still an invite; joining says it expired) // error-ok: returns a code kind, not a sentence
};

/** A link from a chat app carries the invite after `#` on /join or /open: that is the code. */
export const inviteIn = (url: string) => /#(utopia-(?:invite|share|sync|live):.+)$/.exec(url)?.[1] ?? url;

/** `/open?url=<file>`: the address of an app file on this machine (localhost, 127.0.0.1, [::1] over http or https), for `npm run dev <file>` and a port in progress (ADR 0106). Any other host is ignored: a link must not make Utopia fetch from the network. */
export const localFileIn = (link: string): string | undefined => {
  try {
    const raw = new URL(link).searchParams.get("url");
    const u = raw ? new URL(raw) : undefined;
    return u && /^https?:$/.test(u.protocol) && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) ? u.href : undefined;
  } catch { return undefined; } // error-ok: not a URL, so not a local file link
};

/** What is wrong with a /join link before anything is tried: no code after `#`, or something that is not a Utopia code. Null when the code looks right (or the link is not /join). */
export const linkProblem = (url: string): UserError | null => {
  const m = /^[^#]*\/join\/?(?:\?[^#]*)?(?:#(.*))?$/.exec(url.trim());
  if (!m) return null;
  if (!m[1]) return new UserError("This link needs its code: ask the sender to send the whole link again, or paste it into the box in Utopia.");
  return /^utopia-(invite|share|sync|live):/.test(m[1]) ? null : new UserError("Couldn't find a Utopia link or app code in this link: ask the sender for a new one, or paste it into the box in Utopia."); // error-ok: one UserError per cause, not a collapse
};
