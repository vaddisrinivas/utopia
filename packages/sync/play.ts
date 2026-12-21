// Play logic moved out of the shell (ADR 0079): the value most games share, and joining a live game from a scanned link.
// src/shell/sys/play.ts keeps the screens' state and ops.
import { relay } from "../../src/games/store";
import { w } from "../../src/shell/strings/localize";
import { parseLive } from "@utopia/sync/live";

/** The value most games share: a row shows only what differs from it (the page says what all of them do), so a catalog of games that all run in 2D, 3D, AR and VR doesn't repeat that on every row. */
export const common = <T>(xs: T[]): T | undefined => [...new Set(xs)].sort((a, b) => xs.filter((x) => x === b).length - xs.filter((x) => x === a).length)[0];

/** The code and relay a controller joins with, or the words saying why it can't. */
export const joining = (p: { code?: string; relay?: string }): { code: string; relay: string } | string => {
  const l = parseLive(`utopia-live:${p.code}`), where = /^https?:\/\/\S+$/.test(p.relay ?? "") ? p.relay! : relay();
  return !l ? w("That isn't a live game code") : !where ? w("Playing together needs a relay: set up Sync in Settings first") : { code: l.code, relay: where };
};
