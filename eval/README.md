# App-maker eval

45 prompts in 6 tiers (`apps/tier1..6.json`; tier 6 is 3D, AR and games, each prompt with its expected app in `eval/3d`, checked by `test/ai3d.test.ts`), each with a checklist of required features. `npm run eval:apps` builds each prompt the way the app does (guided spec and freehand, `packages/ai/ai.ts`), then scores it (`packages/ai/appEval.ts`).

```bash
npm run eval:apps -- --dry-run                       # mocked models, no network: what CI runs
npm run eval:apps -- --model claude-haiku-4-5        # all tiers, both modes, at most 2 model calls per prompt
npm run eval:apps -- --model gpt-6-luna --tier 3     # one tier
```

Flags: `--tier 1-6|all`, `--mode guided|freehand|both`, `--attempts 2`, `--limit n` (prompts per tier), `--prompt <id>`, `--judge <model>` (default `claude-haiku-4-5`), `--price in,out` ($ per million tokens), `--out eval/results`.
Keys come from `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` or `GEMINI_API_KEY` in the environment (the model name picks one; the judge needs `ANTHROPIC_API_KEY`). They are never printed or stored; provider errors are scrubbed before they reach a scorecard. The run stops without a scorecard if the provider refuses every request (no credit, bad key).

Output: `eval/results/<model>/scorecard.{md,json}` (judge reasons are in the JSON), the generated apps in `apps/`, and `eval/results/LEADERBOARD.md`.

**A prompt passes** when `check()` is clean, every screen opens in the real renderer with no error, the scripted add / edit / run actions do not fail, and at least 80% of its checklist is met. **A tier passes** at two thirds of its prompts. Checklist items are checked structurally (lists, relations, states, rules, permissions, schedule, session, components, text); only items with no structural check (`kind: judge`, one per prompt: "fits the request") go to the judge.

**The browser's built-in model** cannot run headless (Chrome reports it `unavailable` without a real profile and the model download). Open `/eval` in a Chrome that has the Prompt API on (`chrome://flags` → *Prompt API for Gemini Nano*, *Enable on device model*), pick a tier, Run, and download the scorecard.
