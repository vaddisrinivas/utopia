// A phone's own catalog files are unsigned, so an app nobody changed is known by its content: one of the files an earlier release shipped (shippedContent.gen.json).
import { library } from "@utopia/device/device";
import { contentOf } from "@utopia/spec/sign";
import { ls } from "@utopia/util/store";

const newer = (id: string) => `utopia:newer:${id}`;
/** An app from an added source never counts as ours, whatever it holds (row 430). Before 2.8.8 no note was kept of where an app came from, so a source that lists the id counts too. */
const fromSource = (id: string) => !!ls().getItem(`utopia:from:${id}`) || library.repo().some((p) => p.utopia.id === id);
/**
 * Whether the unsigned copy of `id` may take this build's newer one: its content is exactly a shipped one. A copy the person changed stays, and is marked so its
 * settings page says a newer version exists. Without the list nothing moves and nothing is marked.
 */
export async function untouched(id: string): Promise<boolean> {
  const pkg = library.get(id);
  if (!pkg || library.signer(id) || fromSource(id)) return false;
  try {
    const known = ((await import("@utopia/device/shippedContent.gen.json")).default as Record<string, string[] | undefined>)[id];
    if (!known) return false;
    const mine = contentOf(pkg), same = known.includes(mine.slice(0, 12));
    if (!same) ls().setItem(newer(id), mine);
    return same;
  } catch { return false; }
}
/** A newer version was found and the copy here, changed since, was left as it is. */
export const stayedBehind = (id: string) => { const p = library.get(id); return !!p && ls().getItem(newer(id)) === contentOf(p); };
