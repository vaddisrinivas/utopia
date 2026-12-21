import { router } from "expo-router";
import { readSource, incoming, library, receive, type Shared } from "@utopia/device/device";
import { joinCode } from "@utopia/device/shareScope";
import { newId } from "@utopia/util/id";
import { read } from "@utopia/runtime/session/invite";
import { codeOf, findCode } from "@utopia/runtime/onebox";

/** Shared things waiting on /open?k=…: kept in memory, never in the URL. */
const held = new Map<string, Shared>();
export const heldFor = (k: string) => held.get(k);

/** Every way an app arrives (link, file, QR, Create): opens at once when there's nothing to ask, else asks on /open. */
export function take(s: Shared, nav: "push" | "replace" = "push", ask = nav) {
  const w = incoming(s.pkg);
  if (!s.data && w.kind !== "other" && !w.breaks.length) return router[nav]({ pathname: "/app/[id]", params: { id: receive(s) } });
  const k = newId();
  held.set(k, s);
  router[ask]({ pathname: "/open", params: { k } });
}

/** What a pasted or scanned Utopia code is (the one box uses the same rule). */
export const codeKind = codeOf;
/** Acts on a Utopia code from the scanner or the one box: joins the share, pairs sync, joins a live game as a controller, or takes in the app. False when it isn't one. */
export async function openCode(text: string, nav: "push" | "replace" = "push"): Promise<boolean> {
  const x = findCode(text)?.code ?? text.trim(), kind = codeKind(x);
  if (kind === "sync") {
    library.setSync(JSON.parse(x.slice(12))); void library.sync().catch(() => undefined);
    router[nav]("/settings/storage" as never);
  } else if (kind === "share") {
    const c = await library.join(x); router[nav]({ pathname: "/app/[id]", params: { id: c.app } });
  } else if (kind === "live") {
    const l = read(x); router[nav]({ pathname: "/play/[code]", params: { code: l.session, ...(l.relay ? { relay: l.relay } : {}) } } as never);
  } else if (kind === "code") { const ids = await joinCode(x); router[nav](ids.length === 1 ? { pathname: "/app/[id]", params: { id: ids[0] } } : "/");
  } else if (kind === "app") take(await readSource({ kind: "qr", input: x }), nav);
  return !!kind;
}
