# Hooks

Hooks stop token and time waste before it happens. Source: `scripts/hooks/`. Tests: `test/hooks.test.ts` (temp repos, fake hook JSON on stdin).

| Hook | Trigger | What it does or blocks |
| --- | --- | --- |
| `post-merge` (git) | merge or pull in the main checkout (no-op in worktrees) | Regenerates only what changed sources feed: docs → `npm run docs`; contracts/spec v3 → `contracts:update`; apps, spec, capabilities, forge → `catalog`; then `docs/roadmap/prep/status.mjs` if present. `HOOK_DRYRUN=1` prints the commands |
| `install.sh` | run once per clone, in the main checkout | `git config core.hooksPath scripts/hooks` (idempotent) |
| `claude-bash-guard.mjs` (Claude PreToolUse, Bash) | every Bash call | Only when cwd is inside `.claude/worktrees/*`: blocks `mirror.sh`, `gate-steps.sh`, pregate, `vitest run` / `npm test` without test files, the `build:*` scripts, `git add .`/`-A`, `git push`, `git tag`, `sleep N`. Exit 2 with one line and the alternative: `scripts/lane.sh check <ID>`. The main checkout is unaffected |
| `permissions.deny` (Claude, `.claude/settings.json`) | every Read, and Edit/Write of `docs/decisions/core-allow.yaml` | Denies agents editing the core-allow file (owner only, ADR 0090); denies reading `packages/docs/content.gen.ts`, `**/node_modules/**`, `test/golden/**`, `**/*.gen.ts`, `package-lock.json` (large, generated, never useful to read) |

The `commit-msg` and `pre-commit` git hooks were removed (owner, 2026-12-21); the push gate `scripts/mirror.sh` still runs the secret scan, the freeze check and the core guard.

Install the git hook: `scripts/hooks/install.sh`. The Claude hooks load from `.claude/settings.json` with no install.

