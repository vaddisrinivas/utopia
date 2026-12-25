// The question at first use: an update brought something new, the app runs without it, and the person now taps what needs it (row 427). The app's screen shows
// the consent page for just that (src/shellui/AskFirst.tsx); this holds which question is up and hands back the answer.
import { library } from "./device";
import { nameOf } from "@utopia/runtime/perms";
import { tell } from "@utopia/util/changes";

type Question = { id: string; things: string[]; done: (yes?: boolean) => void };
let up: Question | undefined, last: Promise<unknown> = Promise.resolve();
export const question = () => up;
/** The person's answer; none (the screen closed, a tap beside it) is not remembered as a no. */
export const answer = (yes?: boolean) => { const q = up; up = undefined; q?.done(yes); tell(); };

const named = (t: string) => { const [kind, ...rest] = t.split(":"); return kind === "permissions" ? nameOf(rest.join(":")) : rest.join(":"); };
/** Asks for what is still open among `things`: null when the app may go on, else the refusal, to follow its name. A remembered no isn't asked again, but for the check that opens the app's own lock: nobody is shut out by a "Not now". */
export async function mayNow(id: string, things: string[]): Promise<string | null> {
  const open = () => { const all = library.openAsks(id); return things.filter((t) => all.includes(t)); };
  const no = () => { const left = open(); return left.length ? `may not use ${left.map(named).join(", ")}: turn it on in Settings` : null; };
  if (!no()) return null;
  await (last = last.catch(() => undefined).then(async () => {
    const left = open(), ask = left.filter((t) => t === "permissions:biometrics" || !library.saidNo(id).includes(t));
    if (!ask.length || ask.length < left.length) return;
    const yes = await new Promise<boolean | undefined>((done) => { up = { id, things: ask, done }; tell(); });
    if (yes === false) library.sayNo(id, ask);
  }));
  return no();
}
