import { router } from "expo-router";
import { flowRuns, testFlow, type Flow } from "../../../packages/runner/flows";
import { scheduleText, WHILE_OPEN } from "../../../packages/runner/schedule";
import { library } from "../../utopia/device";
import { schedules } from "../../utopia/package";
import { links } from "../../utopia/perms";
import { callable, linksOn, setLinks } from "../../utopia/runlink";
import { link } from "../../brand";
import app from "../../../apps/system/flows.utopia.json";
import { tile, type Sys } from "./kit";

const tried: Record<string, string> = {}; // each rule's last dry run, shown under it
const one = <T>(on: unknown, x: T) => (on ? [x] : []);
const rules = () => ((library.data("workflows")?.flows ?? []) as Flow[]).filter((f) => f && typeof f === "object");

/** `/data`: where your data flows (what each app shares, reads from others, and whether workflows and links may use it), your workflow rules with a dry-run Test each, your apps' schedules, and the last runs. */
export const flows: Sys = {
  app,
  state: () => {
    const runs = flowRuns().slice(0, 20), timed = library.all().flatMap((a) => schedules(a).map((s) => ({ name: a.name, sub: scheduleText(s) })));
    return {
      apps: library.all().map((a) => {
        const u = a.utopia, id = u.id;
        return {
          id, name: a.name, ...tile(a), on: library.flows(id), label: `Workflows can use ${a.name}`,
          shares: one(u.shares?.length, { text: `Shares: ${u.shares?.join(", ")}` }),
          uses: (u.uses ?? []).map((x) => {
            const [src, key] = x.split("/"), from = library.get(src)?.name ?? src;
            return { id, x, title: `${from} › ${key}`, sub: library.granted(id) ? `${a.name} reads it` : "not allowed yet", on: !links.isOff(id, x), label: `${a.name} reads ${from} ${key}` };
          }),
          links: one(callable([a]).length, { id, on: linksOn(id), sub: link(`run/${id}/…`), label: `Links can run ${a.name}'s actions` }),
        };
      }),
      rules: rules().map((f) => ({ id: f.id, name: f.name || f.alias || f.id, tried: tried[f.id] ?? "" })), noRules: one(!rules().length, {}),
      timed, whileOpen: one(timed.length, { text: WHILE_OPEN }),
      runs: runs.map((r) => ({ title: `${r.ok ? "" : "Failed · "}${r.flow}${r.item ? ` · ${r.item}` : ""}`, sub: `${r.text} · ${new Date(r.at).toLocaleString()}`, failed: one(!r.ok, {}) })),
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
    refresh: () => undefined, // every op reads /$sys again
  },
};
