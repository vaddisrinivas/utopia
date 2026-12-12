import { router } from "expo-router";
import { flowRuns, heldFlows, revokeFlow, testFlow, type Flow } from "../../../packages/runner/flows";
import { approve, held, reviewLines, standing } from "../../../packages/runner/guard";
import { scheduleText, whileOpen } from "../../../packages/runner/schedule";
import { summary } from "../../../packages/runner/trace";
import { library } from "../../utopia/device";
import { schedules } from "../../utopia/package";
import { links } from "../../utopia/perms";
import { callable, linksOn, setLinks } from "../../utopia/runlink";
import { link } from "../../brand";
import app from "../../../apps/system/flows.utopia.json";
import { tile, type Sys } from "./kit";

import { w, nm } from "../strings/localize";
import { locale } from "../strings";
const tried: Record<string, string> = {}; // each rule's last dry run, shown under it
const one = <T>(on: unknown, x: T) => (on ? [x] : []);
const rules = () => ((library.data("workflows")?.flows ?? []) as Flow[]).filter((f) => f && typeof f === "object");

/** `/data`: where your data flows (what each app shares, reads from others, and whether workflows and links may use it), your workflow rules with a dry-run Test each, your apps' schedules, and the last runs. */
export const flows: Sys = {
  app,
  state: () => {
    const runs = flowRuns().slice(0, 20), timed = library.all().flatMap((a) => schedules(a).map((s) => ({ name: nm(a), sub: scheduleText(s) })));
    return {
      apps: library.all().map((a) => {
        const u = a.utopia, id = u.id;
        return {
          id, name: nm(a), ...tile(a), on: library.flows(id), label: w("Workflows can use {name}", { name: nm(a) }),
          shares: one(u.shares?.length, { text: w("Shares: {keys}", { keys: u.shares?.join(", ") }) }),
          uses: (u.uses ?? []).map((x) => {
            const [src, key] = x.split("/"), from = nm(library.get(src), src);
            return { id, x, title: `${from} › ${key}`, sub: library.granted(id) ? w("{name} reads it", { name: nm(a) }) : w("not allowed yet"), on: !links.isOff(id, x), label: w("{name} reads {from} {key}", { name: nm(a), from, key }) };
          }),
          links: one(callable([a]).length, { id, on: linksOn(id), sub: link(`run/${id}/…`), label: w("Links can run {name}'s actions", { name: nm(a) }) }),
        };
      }),
      rules: [...rules(), ...heldFlows().filter((f) => !rules().some((r) => r.id === f.id))].map((f) => ({ id: f.id, name: f.name || f.alias || f.id, tried: [held(f as never) ? w("Waiting for your review: it doesn't run until you approve.") : "", ...reviewLines(f as never), tried[f.id] ?? ""].filter(Boolean).join("\n"), review: one(held(f as never), {}), allowed: one(standing(f as never) && reviewLines(f as never).some((l) => l.startsWith("Can't")), {}) })), noRules: one(!rules().length && !heldFlows().length, {}),
      timed, whileOpen: one(timed.length, { text: whileOpen() }),
      runs: runs.map((r) => ({ title: `${r.ok ? "" : "Failed · "}${r.flow}${r.item ? ` · ${r.item}` : ""}`, sub: [`${r.text} · ${new Date(r.at).toLocaleString(locale())}${r.by ? ` · ${w("started by: {by}", { by: r.by })}` : ""}`, summary(r.trace)].filter(Boolean).join("\n"), failed: one(!r.ok, {}) })),
      noRuns: one(!runs.length, {}), anyRuns: one(runs.length, {}),
    };
  },
  ops: {
    publish: () => router.push("/publish"),
    flows: (a) => library.setFlows(String(a.id), !!a.on),
    uses: (a) => links.set(String(a.id), String(a.x), !!a.on),
    links: (a) => setLinks(String(a.id), !!a.on),
    test: (a) => {
      const f = rules().find((r) => r.id === a.id);
      if (!f) return;
      const r = testFlow(f);
      tried[f.id] = r.ok ? r.text : `Would fail: ${r.text}`;
    },
    approve: (a) => { const f = heldFlows().find((r) => r.id === a.id); if (f) approve(f as never, true); },
    revoke: (a) => revokeFlow(String(a.id)),
    refresh: () => undefined, // every op reads /$sys again
  },
};
