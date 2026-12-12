import { router } from "expo-router";
import { flowRuns, heldFlows, revokeFlow, testFlow, type Flow } from "../../../packages/runner/flows";
import { approve, held, reviewLines, standing } from "../../../packages/runner/guard";
import { scheduleText, whileOpen } from "../../../packages/runner/schedule";
import { summary } from "../../../packages/runner/trace";
import { library } from "../../utopia/device";
import { schedules } from "../../utopia/package";
import { links } from "../../utopia/perms";
import { callable, linksOn } from "../../utopia/runlink";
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
    const runs = flowRuns().slice(0, 20), timed = library.all().flatMap((a) => schedules(a).map((s) => ({ id: a.utopia.id, name: nm(a), sub: scheduleText(s) })));
    return {
      apps: library.all().map((a) => { // a summary; each row opens the app's page, where workflows, reads and links are switched (ADR 0029)
        const u = a.utopia, id = u.id, off = (u.uses ?? []).filter((x) => links.isOff(id, x));
        return {
          id, name: nm(a), ...tile(a), label: w("{name} settings", { name: nm(a) }),
          workflows: library.flows(id) ? w("Workflows can use it") : w("Workflows can't use it"),
          shares: one(u.shares?.length, { text: w("Shares: {keys}", { keys: u.shares?.join(", ") }) }),
          uses: (u.uses ?? []).map((x) => ({ text: `${w("Reads")} ${x.split("/").map((p, i) => (i ? p : nm(library.get(p), p))).join(" › ")}${off.includes(x) ? ` · ${w("off")}` : ""}` })),
          links: one(callable([a]).length, { text: linksOn(id) ? w("Links can run its actions") : w("Links can't run its actions") }),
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
    open: (a) => router.push(`/app/${String(a.id)}/settings?section=${String(a.section || "permissions")}` as never),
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
