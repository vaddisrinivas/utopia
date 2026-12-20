# Scorecards

Real-model app-maker runs (`npm run eval:apps`, see `eval/README.md`). Raw results live in `eval/results/`.

- [gpt-6-luna](gpt-6-luna.md) 2026-12-17: guided 11 percent, freehand 7 percent, about $12.39
- [claude-haiku-5-5](claude-haiku-5-5.md) 2026-12-17 reference eval (re-make real apps): skill only 5 percent, skill + example 16 percent, about $30

Read a scorecard's `--attempts` first: 1 means freehand got no repair rounds (see `docs/guide/ai.md`). EV1 subset rerun of the gpt-6-luna freehand failures: [gpt-6-luna.md](gpt-6-luna.md#ev1-subset-rerun).

## Rerun (E1 harness)
- `npm run eval:apps -- --provider azure --model gpt-6-luna --tier all --mode both --attempts 3`: attempts default 3; `--attempts 1` needs `--no-repair`. Guided is scored only on list/log/counter items (`GUIDED_KINDS` in packages/ai/appEval.ts), so it is not comparable with older guided numbers. Estimated $20-30 at an assumed $5/$30 per million tokens.
