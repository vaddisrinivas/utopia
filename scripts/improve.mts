// Remix apps with their review feedback. tsx scripts/improve.mts <reviewDir> <maxTotalScore> [limit]
// Picks apps whose look+usability+usefulness ≤ maxTotalScore (worst first), asks the model to fix what the reviewer
// said, and overwrites apps/<id>.utopia.json only if the result passes check(). Re-run review.mts on them afterwards.
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { client, generate } from "../packages/ai/ai";
import { v1to2, v2to1 } from "../packages/spec/src/v1to2";

const [dir = "review", max = "18", limit = "500"] = process.argv.slice(2);
const ai = client(process.env.OPENAI_API_KEY)!;
const picks = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => ({ id: f.slice(0, -5), score: JSON.parse(readFileSync(`${dir}/${f}`, "utf8")).score }))
  .filter((r) => r.score && r.score.look + r.score.usability + r.score.usefulness <= +max)
  .sort((a, b) => a.score.look + a.score.usability + a.score.usefulness - (b.score.look + b.score.usability + b.score.usefulness))
  .slice(0, +limit);
console.log(`improving ${picks.length} apps`);

const GOAL = `Make this app genuinely worth keeping on a phone. A critical reviewer tested it.
Problems they found:\n- %I\nTheir suggestions:\n- %F
Also: put the main add action at the top; let people edit and delete entries; compute the things a person actually wants to know
(what's due/overdue next, streaks, totals for this week, what to do now) with utopia functions like today, daysBetween, addDays, filter, sort, count, sum;
show the most useful item first; keep labels short and plain; keep seed data realistic. Keep the same purpose and id.`;

let ok = 0;
const q = [...picks];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let r; (r = q.shift()); ) {
    const file = `apps/${r.id}.utopia.json`;
    try {
      const base = v2to1(JSON.parse(readFileSync(file, "utf8"))) as never;
      const pkg = await generate(ai, GOAL.replace("%I", (r.score.issues ?? []).join("\n- ")).replace("%F", (r.score.fixes ?? []).join("\n- ")), base);
      pkg.utopia.id = r.id;
      writeFileSync(file, JSON.stringify(v1to2(pkg as never)));
      appendFileSync("specs/improved.txt", `${r.id}\n`); // forge leaves these alone
      console.log(`✓ ${r.id}`), ok++;
    } catch (e) {
      console.error(`✗ ${r.id}: ${(e as Error).message.split("\n")[0]}`);
    }
  }
}));
console.log(`improved ${ok}/${picks.length}`);
