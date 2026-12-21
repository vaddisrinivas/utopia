// RN-free (EVAL6): the noise band of repeated identical eval runs. A run "passes" a prompt when `ok`; per prompt and mode, count passes over the scorecards.
export type Row = { prompt: string; mode: string; ok: boolean };
export type Band = { mode: string; runs: number; passes: number[]; min: number; max: number; spread: number; flaky: string[] };
export function noiseBand(cards: { runs: Row[] }[]): Band[] {
  const modes = [...new Set(cards.flatMap((c) => c.runs.map((r) => r.mode)))].sort();
  return modes.map((mode) => {
    const per = cards.map((c) => c.runs.filter((r) => r.mode === mode));
    const passes = per.map((rs) => rs.filter((r) => r.ok).length);
    const prompts = [...new Set(per.flatMap((rs) => rs.map((r) => r.prompt)))].sort();
    const flaky = prompts.filter((p) => new Set(per.map((rs) => rs.find((r) => r.prompt === p)?.ok ?? null)).size > 1);
    const min = Math.min(...passes), max = Math.max(...passes);
    return { mode, runs: cards.length, passes, min, max, spread: max - min, flaky };
  });
}
