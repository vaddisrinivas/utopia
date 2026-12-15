// The one box (home, sidebar, /find): what a typed line finds, in the order it is shown.
import type { UtopiaPackage } from "./package";
import type { find } from "../device/home";
import type { Shelf as Folder } from "../../src/shell/Folders";
import { read } from "../sync/invite";
import { fold, searchApps } from "./search";

export type DataHit = ReturnType<typeof find>["hits"][number];
export type Hit =
  | { kind: "app"; app: UtopiaPackage } // installed: opens
  | { kind: "folder"; folder: Folder } // a home folder, by name: opens its menu
  | { kind: "get"; app: UtopiaPackage } // from Discover, not installed: installs, then opens
  | { kind: "data"; hit: DataHit } // inside an app
  | { kind: "ask" } // hand the text to the assistant
  | { kind: "create" } // hand the text to Create
  | { kind: "go"; to: string; icon: string; label: string } // a suggestion on the empty box
  | { kind: "code"; code: "share" | "sync" | "app" | "live" }; // a pasted Utopia code: join the share, pair sync, or take in the app

const WORD = /[\s\p{P}]+/u;
/** Apps by name, then by what they say they are for; best first. An exact name, a name that starts with it, a word that does, any part of it (any script), then description and category, then typo-tolerant. */
export function matchApps<T extends UtopiaPackage>(apps: T[], q: string, max = 8): T[] {
  const n = fold(q.trim());
  if (!n) return [];
  const rank = (a: UtopiaPackage) => {
    const name = fold(a.name);
    return name === n ? 0 : name.startsWith(n) ? 1 : name.split(WORD).some((w) => w.startsWith(n)) ? 2 : name.includes(n) || fold(a.utopia.id).startsWith(n) ? 3 : fold(`${a.description} ${a.utopia.category ?? ""}`).includes(n) ? 4 : 9;
  };
  const sure = apps.map((a) => [a, rank(a)] as const).filter(([, r]) => r < 9).sort((a, b) => a[1] - b[1]).map(([a]) => a);
  return [...new Set([...sure, ...(searchApps(apps, q) as T[])])].slice(0, max);
}

/** Every row of the box, in order: Apps, Get, In your apps, then Ask and Create with the text. Enter takes the first. */
export function boxHits(q: string, o: { apps: UtopiaPackage[]; store: UtopiaPackage[]; data: DataHit[]; folders?: Folder[]; ask: boolean; create: boolean }): Hit[] {
  if (!q.trim()) return [];
  const code = codeOf(q);
  if (code) return [{ kind: "code", code }]; // a pasted code is only ever that
  const mine = matchApps(o.apps, q), got = matchApps(o.store, q, 4).filter((p) => !o.apps.some((a) => a.utopia.id === p.utopia.id));
  return [
    ...mine.map((app) => ({ kind: "app", app }) as Hit), ...(o.folders ?? []).filter((f) => fold(f.name).includes(fold(q.trim()))).map((folder) => ({ kind: "folder", folder }) as Hit), ...got.map((app) => ({ kind: "get", app }) as Hit), ...o.data.map((hit) => ({ kind: "data", hit }) as Hit),
    ...(o.ask ? [{ kind: "ask" } as Hit] : []), ...(o.create ? [{ kind: "create" } as Hit] : []),
  ];
}

/** A pasted share link, sync pairing, live-play link or code, or app link (same rules as the scanner). */
export const codeOf = (q: string): "share" | "sync" | "app" | "live" | null => {
  const x = q.trim();
  if (x.startsWith("utopia-sync:")) return "sync";
  try { return read(x, 0).transport === "realtime" ? "live" : "share"; } catch { return /^utopia-(share|invite):/.test(x) ? "share" : /^https?:\/\/\S+\/open#\S+$/.test(x) ? "app" : null; } // (now 0: an expired invite is still an invite; joining says it expired)
};
