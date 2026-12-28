// Where the person is, for the assistant: the screen, the app on it, and a form they have started. It reads this so an answer aims at finishing the job
// (fill the form, finish the task) instead of opening something new. Nothing leaves the device but what the AI request already carries, and field values only
// when the person has typed them into a draft.
import { shutToAi } from "./ai";
import { hasLocked } from "@utopia/runtime/shut";
import { library } from "@utopia/util/libraryPort";

export type Here = { path: string; app?: string; stack?: string[]; draft?: Record<string, unknown> }; // stack: the screens the app is on (resume.ts)
const HOME: Here = { path: "/" };
let here: () => Here = () => HOME;
/** The app on screen, if one is. */
export const appOnScreen = () => here().app;
/** The screen on top says where it is (read when the assistant asks, so a form typed into since is seen). */
export const setHere = (h: () => Here) => void (here = h);
/** With `h`: only if `h` is still the screen on top (one that goes away late must not clear the one that replaced it). */
export const clearHere = (h?: () => Here) => void ((!h || here === h) && (here = () => HOME));
const filled = (d: Record<string, unknown> | undefined) => Object.entries(d ?? {}).filter(([, v]) => v !== "" && v != null && !(Array.isArray(v) && !v.length));
/** One paragraph for the assistant's instructions; empty on Home or the chat itself. */
export function hereText(h: Here = here()): string {
  if (!h.app && (h.path === "/" || h.path.startsWith("/chat"))) return "";
  const name = h.app ? library.get(h.app)?.name ?? h.app : "", draft = h.app && (shutToAi(h.app) || hasLocked(h.app, library.data(h.app))) ? [] /* it can be a locked entry's words */ : filled(h.draft);
  return `The person is on ${h.app ? `the ${name} app (${h.app})` : h.path}.${draft.length ? ` They have started a form there: ${draft.map(([k, v]) => `${k}: ${JSON.stringify(v).slice(0, 80)}`).join("; ")}. Help them finish it (fill what is missing, check it) rather than opening something else; do not submit it unless they ask.` : " Answer for what they are doing there."}`;
}
/** The screens the open app `id` is on, innermost last; nothing if another screen is on top. */
export const stackOf = (id: string) => { const h = here(); return h.app === id ? h.stack : undefined; };
/** A task screen (an app) is open: nothing suggested, no summary banner, until the person is done (docs/guide/notifications.md). */
export const working = () => !!here().app;
