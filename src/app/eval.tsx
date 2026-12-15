import { Redirect, Stack } from "expo-router";
import { useRef, useState } from "react";
import { Platform, ScrollView, Text } from "react-native";
import { deviceAI, onDevice } from "../../packages/ai/ai";
import { PROMPTS, TIERS, markdown, runOne, type Run, type Scorecard } from "../../packages/ai/appEval";
import { theme } from "../renderer/theme";
import { Btn, Muted, Row, page } from "../renderer/ui";

/**
 * /eval: the app-maker benchmark (eval/apps, packages/ai/appEval.ts) on this browser's own model (Chrome's built-in one), for browsers where it
 * cannot run headless. Pick tiers, run, download the scorecard (markdown and JSON). Nothing leaves the device: the model, the app checks and the
 * judge (the same model, which the scorecard says) all run here. Scores the same as `npm run eval:apps`, except there is no DOM render pass: an app
 * "opens" when every screen builds in the runtime without an error. Chrome: chrome://flags → "Prompt API for Gemini Nano" and "Enable on device model".
 */
const save = (name: string, text: string, type: string) => {
  if (Platform.OS !== "web") return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

function Eval() {
  const c = theme.color, [tier, setTier] = useState(1), [status, setStatus] = useState(""), [runs, setRuns] = useState<Run[]>([]), [busy, setBusy] = useState(false), stop = useRef(false);
  const card = (): Scorecard => ({ model: "Chrome built-in model", date: new Date().toISOString().slice(0, 10), attempts: 2, judge: "the same built-in model", judgeCalls: 0, priceNote: "free: on device, tokens not counted", runs });
  const go = async () => {
    setBusy(true); stop.current = false; setRuns([]);
    const ready = await onDevice();
    if (!/available|download/.test(ready)) { setStatus(`This browser has no built-in model (${ready || "LanguageModel missing"}). Use Chrome with the Prompt API on: chrome://flags → Prompt API for Gemini Nano.`); return setBusy(false); }
    const ai = deviceAI(), done: Run[] = [];
    for (const p of PROMPTS.filter((x) => x.tier === tier)) {
      if (stop.current) break;
      setStatus(`${p.id}…`);
      const r = await runOne(ai, p, "guided", { attempts: 2, judge: ai }); // the built-in model builds apps the guided way only (ai.ts: small)
      done.push(r);
      setRuns([...done]);
    }
    setStatus(stop.current ? "Stopped." : "Done. Download the scorecard below.");
    setBusy(false);
  };
  const md = runs.length ? markdown({ ...card(), runs }) : "";
  return (
    <ScrollView contentContainerStyle={page}>
      <Stack.Screen options={{ title: "App maker eval" }} />
      <Muted>{`Runs ${PROMPTS.filter((p) => p.tier === tier).length} prompts of tier ${tier} (${TIERS[tier - 1].name}) through this browser's built-in model, the guided way, and scores them. Nothing is sent anywhere.`}</Muted>
      {TIERS.map((t) => <Row key={t.tier} title={`Tier ${t.tier}: ${t.name}`} sub={`${t.prompts.length} prompts`} checked={t.tier === tier} onPress={() => !busy && setTier(t.tier)} />)}
      <Btn label={busy ? "Running…" : "Run"} kind="primary" disabled={busy} onPress={() => void go()} />
      {busy ? <Btn label="Stop" onPress={() => void (stop.current = true)} /> : null}
      <Text testID="eval-status" style={{ color: c.muted, fontSize: theme.size.sm }}>{status}</Text>
      {runs.map((r) => <Row key={`${r.prompt}${r.mode}`} title={`${r.pass ? "✓" : "✗"} ${r.prompt}`} sub={`coverage ${Math.round(r.coverage * 100)}% · ${r.calls} model calls · ${Math.round(r.ms / 1000)} s${r.error ? ` · ${r.error.slice(0, 80)}` : ""}`} />)}
      {runs.length ? (["md", "json"] as const).map((ext) => <Btn key={ext} label={`Download scorecard (.${ext})`} onPress={() => save(`scorecard-builtin-tier${tier}.${ext}`, ext === "md" ? md : JSON.stringify(card(), null, 1), ext === "md" ? "text/markdown" : "application/json")} />) : null}
    </ScrollView>
  );
}

// A developer screen: only in builds made with EXPO_PUBLIC_UTOPIA_DEBUG=1 (as /debug); any other build sends it home.
export default process.env.EXPO_PUBLIC_UTOPIA_DEBUG === "1" ? Eval : () => <Redirect href="/" />;
