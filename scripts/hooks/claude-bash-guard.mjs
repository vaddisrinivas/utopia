#!/usr/bin/env node
// Claude Code PreToolUse (Bash) hook. Inside .claude/worktrees/* it blocks commands that waste tokens or break lane rules.
// stdin: hook JSON {cwd, tool_input:{command}}. Exit 2 + one line on stderr = blocked; exit 0 = allowed. See docs/contributor/hooks.md.
import { readFileSync } from "node:fs";

const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const cwd = input.cwd ?? "", cmd = input.tool_input?.command ?? "";
if (!/[/\\]\.claude[/\\]worktrees[/\\]/.test(cwd + "/")) process.exit(0);

const CHECK = "scripts/lane.sh check <ID>";
const hasFile = (toks) => toks.some((t) => !t.startsWith("-") && /[/.]/.test(t));
const rules = (seg) => {
  const t = seg.trim().split(/\s+/);
  if (/(^|\/)(mirror\.sh|gate-steps\.sh)\b|\bpregate\b/.test(seg)) return "the full gate is the merge's job";
  const vi = t.indexOf("vitest");
  if (vi >= 0 && t[vi + 1] === "run" && !hasFile(t.slice(vi + 2))) return "vitest run without test files runs the whole suite";
  if (t[0] === "npm" && ["test", "t"].includes(t[1]) && !hasFile(t.slice(2))) return "npm test without test files runs the whole suite";
  if (t[0] === "npm" && t[1] === "run" && /^build(:|$)/.test(t[2] ?? "")) return "builds are the merge's job";
  if (t[0] === "git" && t[1] === "add" && t.slice(2).some((a) => [".", "-A", "--all", "-a"].includes(a))) return "stage named files only";
  if (t[0] === "git" && t[1] === "push") return "lanes never push";
  if (t[0] === "git" && t[1] === "tag" && !t.slice(2).some((a) => ["-l", "--list"].includes(a))) return "lanes never tag";
  if (t[0] === "sleep" && /^\d/.test(t[1] ?? "")) return "no sleep polling; run in the background or read the error";
  return null;
};
for (const seg of cmd.split(/&&|\|\||;|\||\n/)) {
  const why = rules(seg);
  if (why) { console.error(`blocked in a lane worktree: ${why}. Use: ${CHECK} (or vitest related <files>).`); process.exit(2); }
}
