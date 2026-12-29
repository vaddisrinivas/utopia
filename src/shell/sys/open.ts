import { isShut } from "@utopia/runtime/shut";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { readSource, incoming, library, receive, type Choice, type Shared } from "@utopia/device/device";
import { hereDevices, wontWork } from "@utopia/runtime/targets";
import { ops, provide, system } from "../capabilities";
import { howToFix } from "@utopia/util/failure";
import { codeKind, heldFor, openCode } from "../incoming";
import { agree, askOf, dataView, foldQuestion, type Ask } from "@utopia/device/asks";
import { said, w } from "../strings/localize";
import { asked } from "../Consent";
import { inviteIn, linkProblem, localFileIn } from "@utopia/runtime/onebox";
import { one, tile, lazyApp } from "./kit";
import { isWeb } from "@utopia/util/platform";
const app = lazyApp("open");

type Cur = { got?: Shared; ask?: Ask; app?: Choice["app"]; fold?: boolean; warned: boolean; error: string };
let cur: Cur = { warned: false, error: "" };
const what = () => { try { return incoming(cur.got!.pkg, cur.got!.doubt); } catch (e) { return e as Error; } };
const stepOf = () => { const x = what(); return x instanceof Error ? "error" : x.kind === "other" && !cur.app ? "app" : x.breaks.length && x.kind !== "other" && !cur.warned ? "breaks" : x.folds.length && cur.fold === undefined ? "fold" : cur.got!.data ? "data" : "go"; };
const finish = (how: Choice) => { try { router.replace({ pathname: "/app/[id]", params: { id: receive(cur.got!, { ...how, fold: cur.fold }) } }); } catch (e) { cur.error = howToFix(e); cur.app = undefined; } }; // refused: the question is there again, with Keep both
const advance = () => stepOf() === "go" && finish({ app: cur.app }); // nothing left to ask: take it in

// The last link handed to a running app: getInitialURL only ever gives the one that launched it, and none on an iPhone where Utopia already ran in the background (Background.swift): there Expo has it.
let tapped: string | undefined;
const came = async () => (isWeb() ? globalThis.location.href : tapped ?? (await Linking.getInitialURL()) ?? Linking.getLinkingURL() ?? "");
if (!isWeb() && "addEventListener" in Linking) Linking.addEventListener("url", (e) => void (tapped = e.url));

/** A UserError (too big, ...) says its own limit and next step; the file checker's list is for a file, not a link. */
const saysItself = ({ message, template }: Error & { template?: string }) => (!!template && !template.startsWith("This app file has problems")) || /^This link/.test(message);
/** What an app holds here, to compare with; nothing of one that is locked or closed. */
const shownOf = (id: string) => (isShut(id) ? undefined : library.data(id));
/** `/open?k=…` or `/open#z…`: a shared app before it's taken in; another app on its id asks Replace, Keep both or Cancel, data it carries asks Add, Replace or Ignore. A shared link carries the whole app; nothing is fetched. */
provide("open", "The app being opened (from a link, file, QR or Create), what it asks for, and the one question to answer next", () => {
  const { got } = cur, x = got ? what() : undefined;
  if (cur.ask) return { ask: [askOf(cur.ask)], error: cur.error ? [{ text: cur.error }] : [] };
  if (!got || !x || x instanceof Error) return { msg: [{ text: x instanceof Error ? x.message : cur.error || w("Opening…") }] };
  const { pkg, data } = got, step = stepOf(), have = x.have, more = x.more;
  const asks = asked(pkg, more); // the consent screen's own words: an app they don't have is never "your" app
  return {
    ask: one(step === "fold", foldQuestion(pkg.name, x.folds)),
    head: [{ ...tile(pkg), name: pkg.name, description: pkg.description, wont: wontWork(pkg, hereDevices()).map((text) => ({ text })) }],
    app: one(step === "app" && have, {
      why: x.replace ? w("You already have {name} under the same id, and this isn't an update from its publisher, so it may be a different app.", { name: have?.name }) : w("You have {name} from a publisher, and this isn't from them, so it can't replace it.", { name: have?.name }),
      asks: asks.length ? asks.map((text) => ({ text: `• ${text}` })) : [{ text: w("Nothing more.") }],
      replace: one(x.replace, { label: w("Replace {name}", { name: have?.name }), note: w("The new app gets your entries, and has to ask again for what it may do. You may not be able to get {name} back with your entries. Keep both leaves {name} and its entries as they are.", { name: have?.name }) }),
      bothVariant: x.replace ? "default" : "primary", both: w("Installs it beside yours as {name} {p4}.", { name: pkg.name, p4: x.copy.slice(pkg.utopia.id.length + 1) }),
    }),
    breaks: one(step === "breaks", { lines: x.breaks.map((b) => ({ text: `• ${w(b.gone ? "{key} is no longer shared; read by {apps}" : "{key} loses {fields}; read by {apps}", { key: b.key, fields: b.fields.join(", "), apps: b.apps.join(", ") })}` })) }),
    data: one(step === "data", dataView(data, cur.app === "both" ? undefined : shownOf(pkg.utopia.id))),
    error: cur.error ? [{ text: cur.error }] : step === "go" ? [{ text: w("Opening…") }] : [],
  };
}, {
  reset: (p) => { const h = p?.k ? heldFor(p.k) : undefined; cur = { warned: false, error: p?.k && !h ? w("Nothing to open: share it again.") : "", ...(h && ("pkg" in h ? { got: h } : { ask: h })) }; },
  warm: async () => {
    if (cur.ask) return;
    if (cur.got || cur.error) return void advance(); const mine = cur; // leaving (reset) makes a new `cur`: what is still being read is then dropped
    try {
      const url = await came(), here = inviteIn(url); const bad = linkProblem(url); if (mine !== cur) return; if (bad) throw bad; if (/^(share|code|sync|live)$/.test(codeKind(here) ?? "")) return void (await openCode(here, "replace", (a) => { mine.ask = a; }, () => mine !== cur).catch((e: Error) => { mine.error = said(e, false); })); // error-ok: picks the code path; the sentence comes from said(e)
      const file = localFileIn(url); mine.got = await readSource(file ? { kind: "url", input: file } : { kind: "link", input: here });
      if (mine === cur) advance();
    } catch (e) {
      mine.error = saysItself(e as Error) ? said(e, false) : w("This link doesn't contain a valid Utopia app.");
    }
  },
});
ops("open", {
  choose: ["Settle what to do about the app already on this id: replace it, or keep both", "how:string", (a) => { cur.error = ""; if (stepOf() === "fold") cur.fold = false; else cur.app = a.how === "replace" ? "replace" : "both"; advance(); }],
  accept: ["Go on with an update that changes data other apps read", "", async () => {
    const a = cur.ask;
    if (!a) { if (stepOf() === "fold") cur.fold = true; else cur.warned = true; return void advance(); }
    try { const to = await agree(a); if (to) router.replace(to as never); } catch (e) { cur.error = howToFix(e); }
  }],
  data: ["Take the data a link carries in: add, replace or ignore", "how:string", (a) => finish({ app: cur.app, data: a.how as never })],
});
export const open = system("open", app);
