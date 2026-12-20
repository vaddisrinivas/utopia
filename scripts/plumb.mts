// Pure helpers for scripts/merge-lane.sh (verdict, budget hint) and scripts/pq-doctor.sh (stuck jobs). Tested in test/plumb.test.ts.
export type Job = { id: number; command: string; status: string; startedMin: number; cpu: number };

/** size:code output -> "raise by N, why?" when a budget is exceeded by <=1% (never an auto-raise; the owner decides). */
export function budgetHint(out: string): string {
  const hints: string[] = [];
  for (const m of out.matchAll(/(\w+)\/ is (\d+) lines, over its budget of (\d+)/g)) {
    const over = +m[2] - +m[3];
    if (over > 0 && over <= +m[3] * 0.01) hints.push(`${m[1]}/ over its budget by ${over} (${((over / +m[3]) * 100).toFixed(2)}%): raise by ${over}, why?`);
  }
  for (const m of out.matchAll(/code is (\d+) lines over the baseline \(limit (\d+)\)/g)) {
    const over = +m[1] - +m[2];
    if (over > 0 && over <= +m[2] * 0.01) hints.push(`total over limit by ${over}: raise by ${over}, why?`);
  }
  return hints.join("\n");
}

/** Last line of a merge: only a landed commit on master whose subject starts with "<id>:" counts. */
export function verdict(id: string, before: string, after: string, subject: string, reason = ""): string {
  if (after && after !== before && subject.startsWith(`${id}:`)) return `MERGED ${after.slice(0, 9)} ${subject}`;
  return `NOT MERGED: ${reason || (after === before ? "master did not move" : `master tip is "${subject}"`)}`;
}

/** Jobs running >30 min with ~no CPU, or a `tail -f --pid` wait, hold the whole queue at parallel 1. */
export function stuckJobs(jobs: Job[], limitMin = 30): { job: Job; why: string }[] {
  const out: { job: Job; why: string }[] = [];
  for (const job of jobs) {
    if (job.status !== "Running") continue;
    if (/tail\s+-f\b.*--pid/.test(job.command)) out.push({ job, why: "tail -f --pid never exits on its own" });
    else if (job.startedMin > limitMin && job.cpu < 0.5) out.push({ job, why: `running ${Math.round(job.startedMin)} min at ${job.cpu}% CPU` });
  }
  return out;
}
