import * as Linking from "expo-linking";
import { router } from "expo-router";
import { Platform } from "react-native";
import { askLines } from "@utopia/sync/channel";
import { readSource, incoming, library, receive, type Choice, type Shared } from "@utopia/device/device";
import { hereDevices, wontWork } from "@utopia/runtime/targets";
import { why } from "@utopia/runtime/why";
import { ops, provide, system } from "../capabilities";
import { howToFix } from "@utopia/util/failure";
import { codeKind, heldFor, openCode } from "../incoming";
import { agree, askOf, dataView, foldQuestion, type Ask } from "@utopia/device/asks";
import { said, w } from "../strings/localize";
import { inviteIn, linkProblem, localFileIn } from "@utopia/runtime/onebox";
import { one, tile, lazyApp } from "./kit";
const app = lazyApp("open");

type Cur = { got?: Shared; ask?: Ask; app?: Choice["app"]; fold?: boolean; warned: boolean; error: string };
let cur: Cur = { warned: false, error: "" };
const what = () => { try { return incoming(cur.got!.pkg); } catch (e) { return e as Error; } };
const stepOf = () => { const x = what(); return x instanceof Error ? "error" : x.kind === "other" && !cur.app ? "app" : x.breaks.length && x.kind !== "other" && !cur.warned ? "breaks" : x.folds.length && cur.fold === undefined ? "fold" : cur.got!.data ? "data" : "go"; };
const finish = (how: Choice) => { try { router.replace({ pathname: "/app/[id]", params: { id: receive(cur.got!, { ...how, fold: cur.fold }) } }); } catch (e) { cur.error = howToFix(e); } };
const advance = () => stepOf() === "go" && finish({ app: cur.app }); // nothing left to ask: take it in

/** `/open?k=…` or `/open#z…`: a shared app before it's taken in; another app on its id asks Replace, Keep both or Cancel, data it carries asks Add, Replace or Ignore. A shared link carries the whole app; nothing is fetched. */
provide("open", "The app being opened (from a link, file, QR or Create), what it asks for, and the one question to answer next", () => {
  const { got } = cur, x = got ? what() : undefined;
  if (cur.ask) return { ask: [askOf(cur.ask)], error: cur.error ? [{ text: cur.error }] : [] };
  if (!got || !x || x instanceof Error) return { msg: [{ text: x instanceof Error ? x.message : cur.error || w("Opening…") }] };
  const { pkg, data } = got, step = stepOf(), have = x.have, more = x.more;
  const asks = [...more.permissions.map((p) => why(p)), ...(more.hosts.length ? [w("Load content from {hosts}", { hosts: more.hosts.join(", ") })] : []), ...more.connectors.map((c) => w("Use your {c} account", { c })), ...more.uses.map((u) => w("Read your {app} › {key}", { app: library.get(u.split("/")[0])?.name ?? u.split("/")[0], key: u.split("/")[1] })), ...askLines(more)];
  return {
    ask: one(step === "fold", foldQuestion(pkg.name, x.folds)),
    head: [{ ...tile(pkg), name: pkg.name, description: pkg.description, wont: wontWork(pkg, hereDevices()).map((text) => ({ text })) }],
    app: one(step === "app" && have, {
      why: x.replace ? w("You already have {name} under the same id, and this isn't an update from its publisher, so it may be a different app.", { name: have?.name }) : w("You have {name} from a publisher, and this isn't from them, so it can't replace it.", { name: have?.name }),
      asks: asks.length ? asks.map((text) => ({ text: `• ${text}` })) : [{ text: w("Nothing more.") }],
      replace: one(x.replace, { label: w("Replace {name}", { name: have?.name }), note: w("Your data stays, and you'll be asked to allow the new app again. History, in the app menu, can bring {name} back.", { name: have?.name }) }),
      bothVariant: x.replace ? "default" : "primary", both: w("Installs it beside yours as {name} {p4}.", { name: pkg.name, p4: x.copy.slice(pkg.utopia.id.length + 1) }),
    }),
    breaks: one(step === "breaks", { lines: x.breaks.map((b) => ({ text: `• ${w(b.gone ? "{key} is no longer shared; read by {apps}" : "{key} loses {fields}; read by {apps}", { key: b.key, fields: b.fields.join(", "), apps: b.apps.join(", ") })}` })) }),
    data: one(step === "data", dataView(data, cur.app === "both" ? undefined : library.data(pkg.utopia.id))),
    error: cur.error ? [{ text: cur.error }] : step === "go" ? [{ text: w("Opening…") }] : [],
  };
}, {
  reset: (p) => { const h = p?.k ? heldFor(p.k) : undefined; cur = { warned: false, error: p?.k && !h ? "Nothing to open: share it again." : "", ...(h && ("pkg" in h ? { got: h } : { ask: h })) }; },
  warm: async () => {
    if (cur.ask) return;
    if (cur.got || cur.error) return void advance();
    try {
      const url = Platform.OS === "web" ? globalThis.location.href : (await Linking.getInitialURL()) ?? "", here = inviteIn(url); const bad = linkProblem(url); if (bad) throw bad; if (/^(share|code|sync|live)$/.test(codeKind(here) ?? "")) return void (await openCode(here, "replace", (a) => { cur.ask = a; }).catch((e: Error) => { cur.error = said(e, false); })); // error-ok: picks the code path; the sentence comes from said(e)
      const file = localFileIn(url); cur.got = await readSource(file ? { kind: "url", input: file } : { kind: "link", input: here });
      advance();
    } catch (e) {
      cur.error = (e as { template?: string }).template || /^This link/.test((e as Error).message) ? said(e, false) : w("This link doesn't contain a valid Utopia app."); // a UserError (too big, ...) says its own limit and next step
    }
  },
});
ops("open", {
  choose: ["Settle what to do about the app already on this id: replace it, or keep both", "how:string", (a) => { if (stepOf() === "fold") cur.fold = false; else cur.app = a.how === "replace" ? "replace" : "both"; advance(); }],
  accept: ["Go on with an update that changes data other apps read", "", async () => {
    const a = cur.ask;
    if (!a) { if (stepOf() === "fold") cur.fold = true; else cur.warned = true; return void advance(); }
    try { const to = await agree(a); if (to) router.replace(to as never); } catch (e) { cur.error = howToFix(e); }
  }],
  data: ["Take the data a link carries in: add, replace or ignore", "how:string", (a) => finish({ app: cur.app, data: a.how as never })],
});
export const open = system("open", app);
