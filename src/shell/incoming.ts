import { router } from "expo-router";
import { readSource, incoming, receive, type Shared } from "@utopia/device/device";
import { followCode, routeTo, type Ask } from "@utopia/device/asks";
import { newId } from "@utopia/util/id";
import { read } from "@utopia/runtime/session/invite";
import { codeOf, findCode } from "@utopia/runtime/onebox";

/** Shared things waiting on /open?k=…: kept in memory, never in the URL. */
const held = new Map<string, Shared | Ask>();
export const heldFor = (k: string) => held.get(k);
const hold = (x: Shared | Ask) => { const k = newId(); held.set(k, x); return k; };

/** Every way an app arrives (link, file, QR, Create): opens at once when there's nothing to ask, else asks on /open. */
export function take(s: Shared, nav: "push" | "replace" = "push", ask = nav) {
  const w = incoming(s.pkg, s.doubt);
  if (!s.data && w.kind !== "other" && !w.breaks.length && !w.folds.length) return router[nav]({ pathname: "/app/[id]", params: { id: receive(s) } });
  router[ask]({ pathname: "/open", params: { k: hold(s) } });
}

/** What a pasted or scanned Utopia code is (the one box uses the same rule). */
export const codeKind = codeOf;
/** Acts on a Utopia code from the scanner or the one box: joins the share, pairs sync, joins a live game as a controller, or takes in the app. False when it isn't one. A code that would change what is here only asks (`ask`: /open). */
export async function openCode(text: string, nav: "push" | "replace" = "push", ask = (a: Ask) => router[nav]({ pathname: "/open", params: { k: hold(a) } }), gone = () => false): Promise<boolean> { // gone: whoever asked has left, so join, install and show nothing
  const x = findCode(text)?.code ?? text.trim(), kind = codeKind(x);
  if (kind === "sync" || kind === "share" || kind === "code") {
    const r = await followCode(kind, x, gone);
    if (gone()) return true; else if (r.ask) ask(r.ask); else router[nav](routeTo(r.ids) as never);
  } else if (kind === "live") {
    const l = read(x); router[nav]({ pathname: "/play/[code]", params: { code: l.session, ...(l.relay ? { relay: l.relay } : {}) } } as never);
  } else if (kind === "app") await readSource({ kind: "qr", input: x }).then((s) => void (gone() || take(s, nav)));
  return !!kind;
}
