import { approveFlow, cantRun, flowRuns, heldFlows, revokeFlow, sendsLocked, testFlow, waits, type Flow } from "@utopia/runner/flows";
import { reviewLines, standing } from "@utopia/net/guard";
import { webhookHost } from "@utopia/runtime/connectors";
import { scheduleText, whileOpen } from "@utopia/runner/schedule";
import { summary } from "@utopia/runner/trace";
import { library } from "@utopia/device/device";
import { schedules } from "@utopia/runtime/package";
import { links } from "@utopia/runtime/perms";
import { callable, linksOn } from "@utopia/runtime/runlink";
import { one, tile, lazyApp } from "./kit";
import { ops, provide, system } from "../capabilities";

import { w, nm } from "../strings/localize"; import { plain } from "@utopia/util/say";
import { locale } from "../strings";
const app = lazyApp("flows");
const tried: Record<string, string> = {}; // each rule's last dry run, shown under it
const rules = () => ((library.data("workflows")?.flows ?? []) as Flow[]).filter((f) => f && typeof f === "object");

/** `/data`: where your data flows (what each app shares, reads from others, and whether workflows and links may use it), your workflow rules with a dry-run Test each, your apps' schedules, and the last runs. */
provide("flows", "What each app shares and reads, your workflow rules with their dry runs, apps' schedules and the last runs", () => {
    const runs = flowRuns().slice(0, 20), timed = library.all().flatMap((a) => schedules(library.narrow(a)).map((s) => ({ id: a.utopia.id, name: nm(a), sub: scheduleText(s) })));
    return {
      apps: library.all().map((a) => { // a summary; each row opens the app's page, where workflows, reads and links are switched (ADR 0029)
        const u = a.utopia, id = u.id, reads = (u.uses ?? []).filter((x) => x.includes("/")), off = reads.filter((x) => links.isOff(id, x)); // a tool id there (data.filter) is an offline function, not an app
        return {
          id, name: nm(a), ...tile(a),
          workflows: library.flows(id) ? w("Workflows can use it") : w("Workflows can't use it"),
          shares: one(u.shares?.length, { text: w("Shares: {keys}", { keys: u.shares?.join(", ") }) }),
          uses: one(reads.length, { text: w("Reads from {apps}", { apps: [...new Set(reads.map((x) => x.split("/")[0]))].map((p) => nm(library.get(p), p.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()))).join(", ") }) + (off.length ? ` · ${w("{n} off", { n: off.length })}` : "") }), // one plain line, the app names (never ids or arrows); each read is switched on the app's own page
          links: one(callable([a]).length, { text: linksOn(id) ? w("Links can run its actions") : w("Links can't run its actions") }),
        };
      }),
      rules: [...rules(), ...heldFlows().filter((f) => !rules().some((r) => r.id === f.id))].map((f) => ({ id: f.id, name: f.name || f.alias || f.id, tried: [waits(f) ? w("Waiting for your review: it doesn't run until you approve.") : "", cantRun(f), sendsLocked(f), ...reviewLines(f as never, webhookHost), tried[f.id] ?? ""].filter(Boolean).join("\n"), review: one(waits(f), { id: f.id }), allowed: one(standing(f as never) && reviewLines(f as never).some((l) => l.startsWith("Can't")), { id: f.id }) })), noRules: one(!rules().length && !heldFlows().length, {}),
      timed, whileOpen: one(timed.length, { text: whileOpen() }),
      runs: runs.map((r) => ({ title: `${r.ok ? "" : `${w("Failed")} · `}${r.flow}${r.item ? ` · ${r.item}` : ""}`, sub: [`${r.text} · ${new Date(r.at).toLocaleString(locale())}${r.by ? ` · ${w("started by: {by}", { by: r.by })}` : ""}`, summary(r.trace)].filter(Boolean).map((x) => plain(x)).join("\n"), failed: one(!r.ok, {}) })),
      noRuns: one(!runs.length, {}), anyRuns: one(runs.length, {}),
    };
});
ops("flows", {
  test: ["Dry-run a workflow rule; the result shows under it", "id:string", (a) => {
      const f = rules().find((r) => r.id === a.id);
      if (!f) return;
      const r = testFlow(f);
      tried[f.id] = r.ok ? r.text : w("Would fail: {why}", { why: r.text });
  }],
  approve: ["Approve a held workflow", "id:string", (a) => approveFlow(String(a.id))],
  revoke: ["Revoke a workflow", "id:string", (a) => revokeFlow(String(a.id))],
  refresh: ["Read everything again", "", () => undefined],
});
export const flows = system("flows", app);
