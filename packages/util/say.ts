/** The shell's words and locale for the runtime and runner, which must not import the shell (the check tool and the headless runner load them without expo). The app sets `hook` once at start (app/_layout.tsx); until then English and the device locale. */
type Vars = Record<string, string | number | undefined>;
export const hook = {
  w: (s: string, v: Vars = {}) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? "")),
  locale: (): string | undefined => undefined,
  t: (key: string): string => key,
  speechTag: (): string => "en-US",
  replyIn: (): string => "",
  nm: (p?: { name?: string } | null, or = "") => p?.name ?? or,
};
export const w = (s: string, v?: Vars) => hook.w(s, v);
/** Developer wording that must never reach a person: capability checks ("nav.go is not declared…", "No capability x.y"). */
const DEV = /\bNo capability\b|is not declared in this app's capabilities|is only for Utopia's own apps|\bis not an op\b/;
/** How the error of a send ends. Kept in English, because code looks for it (net/fetch.ts); a person reads it through `plain`. */
export const UNSURE = "it may have been done already, so it wasn't sent again", LEFT = "it failed and isn't tried again by itself";
/** A line for a person: developer-only text becomes one plain sentence, and those endings are in their language; everything else is unchanged. */
export const plain = (m: string): string => (DEV.test(m) ? w("This app can't do that here.") : [UNSURE, LEFT].reduce((t, s) => t.replaceAll(s, w(s)), m));
export const locale = () => hook.locale();
/** A moment as the person's language writes it. */
export const moment = (at: number | string) => new Date(at).toLocaleString(locale());
/** A size or other decimal as the person's language writes it, at most two places, at least `least`. */
export const decimal = (n: number, least = 0) => new Intl.NumberFormat(locale(), { minimumFractionDigits: least, maximumFractionDigits: least || 2 }).format(n);
export const speechTag = () => hook.speechTag();
export const replyIn = () => hook.replyIn();
/** A shell string by its key (src/shell/strings/en.ts). */
export const t = (key: string) => hook.t(key);
export const nm = (p?: { name?: string } | null, or = "") => hook.nm(p, or);
/** The device or the browser said no to Utopia: what to switch on. `what` is one of the nouns the consent screen uses. */
export const notAllowed = (what: string) => Object.assign(new UserError("Allow this for Utopia in your device or browser settings: {what}.", { what: w(what) }), { name: "Refused" });
/** An error a person reads: the English template and its values travel with it; the shell renders it through w() where it shows it (`said`, src/shell/strings/localize.ts). `message` is the filled English, so logs and tests read it as before. */
export class UserError extends Error {
  constructor(readonly template: string, readonly values: Vars = {}) {
    super(template.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? "")));
  }
}
/** A failure as a person reads it: its sentence in their language. `message` stays English, for logs. */
export const inWords = (e: unknown): string => (e instanceof UserError ? w(e.template, e.values) : (e as Error).message);
