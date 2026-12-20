# Hooks

Hooks stop token and time waste before it happens. Source: `scripts/hooks/`. Tests: `test/hooks.test.ts` (temp repos, fake hook JSON on stdin).

| Hook | Trigger | What it does or blocks |
| --- | --- | --- |
| `commit-msg` (git) | every commit | Checks the message (`scripts/commit-msg.mts`) |
| `pre-commit` (git) | every commit | In a lane worktree (`.claude/worktrees/*`): refuses staged generated files (the `GEN=` line of `scripts/lane.sh`, read at runtime). Anywhere: `gitleaks` on the staged diff (skipped with a note if not installed); typecheck when `.ts`/`.tsx`/`.mts` is staged (`tsgo`, else `tsc`, from `node_modules/.bin`; skipped with a note if neither) |
| `commit-msg` rule 2 (ADR 0090) | a commit that changes `docs/decisions/core-allow.yaml` | Needs the trailer `Approved-by: owner` and must not come from `.claude/worktrees/*`; a commit that only lowers `budget.src` (the ratchet) or edits it while it is not yet on master is exempt. Friction, not security |
| `commit-msg` rule 3 (ADR 0090) | a commit that changes `test/core-fitness.json` | Any number higher than on master needs `Approved-by: owner` and a non-lane commit; decreases are free. Hook-only: no Edit/Write deny rule, so the ratchet script can lower it |
| `post-merge` (git) | merge or pull in the main checkout (no-op in worktrees) | Regenerates only what changed sources feed: docs → `npm run docs`; contracts/spec v3 → `contracts:update`; apps, spec, capabilities, forge → `catalog`; then `docs/roadmap/prep/status.mjs` if present. `HOOK_DRYRUN=1` prints the commands |
| `install.sh` | run once per clone, in the main checkout | `git config core.hooksPath scripts/hooks` (idempotent) |
| `claude-bash-guard.mjs` (Claude PreToolUse, Bash) | every Bash call | Only when cwd is inside `.claude/worktrees/*`: blocks `mirror.sh`, `gate-steps.sh`, pregate, `vitest run` / `npm test` without test files, the `build:*` scripts, `git add .`/`-A`, `git push`, `git tag`, `sleep N`. Exit 2 with one line and the alternative: `scripts/lane.sh check <ID>`. The main checkout is unaffected |
| `permissions.deny` (Claude, `.claude/settings.json`) | every Read, and Edit/Write of `docs/decisions/core-allow.yaml` | Denies agents editing the core-allow file (owner only, ADR 0090); denies reading `packages/docs/content.gen.ts`, `**/node_modules/**`, `test/golden/**`, `**/*.gen.ts`, `package-lock.json` (large, generated, never useful to read) |

Install git hooks: `scripts/hooks/install.sh`. The Claude hooks load from `.claude/settings.json` with no install.

`lane.sh merge` commits in a temp worktree with `UTOPIA_LANE_MERGE=1`; `pre-commit` then skips the generated-files rule (regenerated files are the point). Lane commits stay blocked. The temp worktree and `merge/<id>` branch are removed on any exit.
