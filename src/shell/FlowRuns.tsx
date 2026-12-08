import { useState } from "react";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Btn, Muted, Row, Section } from "../renderer/ui";
import { library } from "../utopia/device";
import { flowRuns, testFlow, type Flow } from "../utopia/flows";
import { schedules } from "../utopia/package";
import { scheduleText, WHILE_OPEN } from "../utopia/schedule";

const c = theme.color;

/** Your workflow rules with a dry-run Test each, your apps' schedules, and the last runs of both (what fired, what it did, what failed). */
export function FlowRuns() {
  const [, redraw] = useState(0), [tried, setTried] = useState<Record<string, string>>({});
  const flows = ((library.data("workflows")?.flows ?? []) as Flow[]).filter((f) => f && typeof f === "object");
  const runs = flowRuns().slice(0, 20), timed = library.all().flatMap((a) => schedules(a).map((s) => [a, s] as const));
  const test = (f: Flow) => {
    const r = testFlow(f);
    setTried({ ...tried, [f.id]: r.ok ? r.text : `Would fail: ${r.text}` });
  };
  return (
    <>
      <Section title="Workflow rules">
        {flows.length ? null : <Muted>No rules yet. Add them in the Workflows app.</Muted>}
        {flows.map((f) => <Row key={f.id} title={f.name || f.id} sub={tried[f.id] ?? ""} right={<Btn small label="Test" onPress={() => test(f)} />} />)}
      </Section>
      {timed.length ? (
        <Section title="Schedules">
          {timed.map(([a, s], i) => <Row key={i} title={a.name} sub={scheduleText(s)} />)}
          <Muted>{WHILE_OPEN}</Muted>
        </Section>
      ) : null}
      <Section title="Recent runs">
        {runs.length ? null : <Muted>Nothing has run yet.</Muted>}
        {runs.map((r, i) => (
          <Row key={i} line={i < runs.length - 1} title={`${r.ok ? "" : "Failed · "}${r.flow}${r.item ? ` · ${r.item}` : ""}`}
            sub={<Muted>{r.text} · {new Date(r.at).toLocaleString()}</Muted>} right={r.ok ? undefined : glyph("error-outline", 18, c.danger)} />
        ))}
        {runs.length ? <Btn kind="ghost" label="Refresh" onPress={() => redraw((n) => n + 1)} /> : null}
      </Section>
    </>
  );
}
