// The developer screens (ADR 0079, ADR 0076): design (every token and shell component), eval (the app-maker benchmark on this browser's own model) and debug (parity replays), as system apps.
// Only in builds made with EXPO_PUBLIC_UTOPIA_DEBUG=1: the flag is inlined at build time, so any other build folds the require in registry.ts away (no recordings, no replayer, no benchmark in the bundle).
import { Platform } from "react-native";
import designApp from "../../../apps/system/design.utopia.json";
import evalApp from "../../../apps/system/eval.utopia.json";
import debugApp from "../../../apps/system/debug.utopia.json";
import { deviceAI, onDevice } from "../../../packages/ai/ai";
import { PROMPTS, TIERS, markdown, runOne, type Run, type Scorecard } from "../../../packages/ai/appEval";
import { ACCENTS, theme, variants } from "../../renderer/theme";
import { ops, provide, system } from "../capabilities";
import { tell } from "../undo";

// --- design ---
const ROLES = ["bg", "surface", "raised", "border", "text", "muted", "accent", "danger", "good", "warn"] as const, { size: t, round: r, space: s } = theme;
const chip = (name: string, color: string) => ({ name, color, colors: [color, color] });
provide("design", "The design tokens as the page shows them: each theme's colours (light, dark and their high-contrast versions), the accents, type sizes, corners, spacing and motion", () => ({
  themes: variants().map((v) => ({ id: v.id, roles: ROLES.map((k) => chip(k, v.palette[k])), series: v.palette.series.map((c, i) => chip(`series${i}`, c)) })),
  accents: Object.entries(ACCENTS).map(([k, hex]) => chip(k, hex ?? theme.color.accent)),
  type: (Object.keys(t) as (keyof typeof t)[]).map((k) => ({ line: `${k} · ${t[k]}` })),
  scale: `${Object.entries(r).map(([k, v]) => `${k} ${v}`).join(" · ")} · ${[1, 2, 3, 4, 5].map((n) => `space(${n}) ${s(n)}`).join(" · ")}`,
  motion: Object.entries(theme.motion).map(([k, v]) => `${k} ${v}`).join(" · "),
}));
export const design = system("design", designApp);

// --- eval: /eval, the benchmark on Chrome's built-in model, for browsers where it cannot run headless ---
let tier = 1, status = "", runs: Run[] = [], busy = false, stop = false;
const card = (): Scorecard => ({ model: "Chrome built-in model", date: new Date().toISOString().slice(0, 10), attempts: 2, judge: "the same built-in model", judgeCalls: 0, priceNote: "free: on device, tokens not counted", runs });
const save = (name: string, text: string, type: string) => {
  if (Platform.OS !== "web") return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
provide("eval", "The app-maker benchmark: tiers (one chosen), the status line and each run's result", () => ({
  note: `Runs ${PROMPTS.filter((p) => p.tier === tier).length} prompts of tier ${tier} (${TIERS[tier - 1].name}) through this browser's built-in model, the guided way, and scores them. Nothing is sent anywhere.`,
  tiers: TIERS.map((x) => ({ tier: x.tier, title: `Tier ${x.tier}: ${x.name}`, sub: `${x.prompts.length} prompts`, on: x.tier === tier })),
  status, busy: busy ? [{}] : [], idle: busy ? [] : [{}], some: runs.length ? [{}] : [],
  runs: runs.map((x) => ({ title: `${x.pass ? "✓" : "✗"} ${x.prompt}`, sub: `coverage ${Math.round(x.coverage * 100)}% · ${x.calls} model calls · ${Math.round(x.ms / 1000)} s${x.error ? ` · ${x.error.slice(0, 80)}` : ""}` })),
}), { reset: () => { if (!busy) { status = ""; runs = []; } } });
ops("eval", {
  tier: ["Choose a tier to run", "tier:number", (a) => { if (!busy) tier = Number(a.tier); }],
  run: ["Run the chosen tier through this browser's built-in model, one prompt at a time", "", async () => {
    busy = true; stop = false; runs = [];
    try {
      const ready = await onDevice();
      if (!/available|download/.test(ready)) return void (status = `This browser has no built-in model (${ready || "LanguageModel missing"}). Use Chrome with the Prompt API on: chrome://flags → Prompt API for Gemini Nano.`);
      const ai = deviceAI();
      for (const p of PROMPTS.filter((x) => x.tier === tier)) {
        if (stop) break;
        status = `${p.id}…`; tell();
        runs = [...runs, await runOne(ai, p, "guided", { attempts: 2, judge: ai })]; // the built-in model builds apps the guided way only (ai.ts: small)
      }
      status = stop ? "Stopped." : "Done. Download the scorecard below.";
    } finally { busy = false; }
  }],
  stop: ["Stop after the prompt now running", "", () => void (stop = true)],
  download: ["Download the scorecard as markdown (md) or JSON", "ext:string", (a) => save(`scorecard-builtin-tier${tier}.${a.ext}`, a.ext === "md" ? markdown(card()) : JSON.stringify(card(), null, 1), a.ext === "md" ? "text/markdown" : "application/json")],
});
export const evalScreen = system("eval", evalApp);

// --- debug: the parity screen (docs/design/parity.md, step 2): replays test/parity's recordings on this engine and shows each hash beside the Node one ---
type Parity = typeof import("../../../test/parity/replay");
type Result = { app: string; hash: string; want?: string };
let rows: Result[] = [], done = false;
const line = (p: Parity) => { const at = p.here(); return { at, same: rows.filter((x) => x.hash === x.want).length, result: JSON.stringify({ ...at, done, hashes: Object.fromEntries(rows.map((x) => [x.app, x.hash])) }) }; }; // one line of JSON for scripts/parity-web.mts (and for copying off a phone)
provide("debug", "Parity replays: where this engine runs, how many hashes match Node, the one-line result and each app's hash", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would bundle it everywhere
  const p: Parity = require("../../../test/parity/replay"), { at, same, result } = line(p);
  return { head: `${at.zone} · ${at.locale} · ${at.recorded ? `${same} of ${rows.length} match Node` : "no Node hashes for this zone"}${done ? " · done" : " · running…"}`, result, rows: rows.map((x) => ({ title: x.app, sub: x.hash, mark: !x.want ? "–" : x.hash === x.want ? "✓" : `✗ ${x.want}`, tone: !x.want ? "muted" : x.hash === x.want ? "good" : "bad" })) };
}, {
  warm: async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would bundle it everywhere
    const p: Parity = require("../../../test/parity/replay"), at = p.here();
    rows = []; done = false;
    for (const rec of p.recordings.recordings) {
      const hash = await p.replay(rec).then((x) => x.hash, (e: Error) => `error: ${e.message}`);
      rows = [...rows, { app: rec.app, hash, want: at.recorded && rec.hash[at.recorded] }];
      tell();
      await new Promise((ok) => setTimeout(ok)); // paint between apps
    }
    done = true;
    console.log(`parity-result ${line(p).result}`); // read by scripts/devices from logcat, the simulator log or the Mac app's stdout
  },
  reset: () => { rows = []; done = false; },
});
export const debugScreen = system("debug", debugApp);
