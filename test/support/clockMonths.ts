// The long random run's counting. A history that loses something is replayed with the same seed and right clocks. The loss is gone and a clock was wrong by a month or more: the known class
// (row CLOCK-months), listed with its seed, and the run goes on. Any other loss, a deleted entry that comes back, or devices that disagree: a new find: listed too, and the run goes on, but red.
export type Life = { lost: string[]; back: string[]; apart: boolean; months: boolean };
export const isClockMonths = (x: Life, rightClocks: () => Life) => x.lost.length > 0 && !x.apart && !x.back.length && x.months && !rightClocks().lost.length;

const found = (x: Life) => [x.lost.length && `lost ${x.lost}`, x.back.length && `back ${x.back}`, x.apart && "devices disagree"].filter(Boolean).join(", ") || "nothing";
/** One line of the list: what the history did, and what the same one does with right clocks, so a red one shows whether the clocks made it. */
export const line = (is: string, name: string, x: Life, rightClocks: () => Life) => `${is} ${name}: ${found(x)}; a clock wrong by months: ${x.months ? "yes" : "no"}; with right clocks: ${found(rightClocks())}`;

/** `end`: the closing lines. Only a run that took its whole time and found nothing else may say "no other loss". `listed`: the line to write for a find, none past the first `cap` of its kind; all are counted. */
export function tally(ms: number, now = Date.now, cap = 200) {
  const kinds = new Map<string, number>(), t0 = now(), n = { lives: 0, months: 0, clockMonths: 0, other: 0 }; // months: histories with a clock wrong by a month or more
  const verdict = () => (n.other ? "RED" : now() - t0 < ms || !n.months ? "CUT SHORT" : "NO OTHER LOSS");
  return {
    n, verdict,
    listed(is: string, name: string, seed: number, x: Life, rightClocks: () => Life): string | undefined {
      const right = rightClocks(), what = (y: Life) => found({ ...y, lost: y.lost.map(() => "").slice(0, 1), back: y.back.map(() => "").slice(0, 1) }).replace(/ (?=,|$)/g, "");
      const kind = `${is} "${name}": ${what(x)}; with right clocks: ${what(right)}`, k = (kinds.get(kind) ?? 0) + 1;
      kinds.set(kind, k);
      return k > cap ? undefined : line(is, `seed ${seed} "${name}"`, x, () => right);
    },
    kinds: () => [...kinds].sort((a, b) => b[1] - a[1]).map(([kind, k]) => `${k} x ${kind}${k > cap ? ` (the first ${cap} are listed)` : ""}`),
    add(x: Life, rightClocks: () => Life): "ok" | "clockMonths" | "other" {
      n.lives++; if (x.months) n.months++;
      const is = !x.lost.length && !x.back.length && !x.apart ? "ok" : isClockMonths(x, rightClocks) ? "clockMonths" : "other";
      if (is !== "ok") n[is]++;
      return is;
    },
    going: () => now() - t0 < ms,
    end() {
      const due = n.months / 200, lines = [`${{ RED: `RED, ${n.other} other finds${now() - t0 < ms ? " (cut short)" : ""}`, "CUT SHORT": "CUT SHORT, proves nothing", "NO OTHER LOSS": "no other loss" }[verdict()]}, ${n.clockMonths} of ${n.months} histories with a clock wrong by months lost a value (${n.lives} histories in all)`];
      if (n.clockMonths >= 3 && n.clockMonths > due + 2 * Math.sqrt(due)) lines.push(`MORE THAN KNOWN: 1 in ${Math.round(n.months / n.clockMonths)}, known was 1 in 200`); // two standard deviations above, and not on one or two alone
      return lines;
    },
  };
}
