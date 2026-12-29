# Agent guide

Utopia is a thin shell that runs apps written as JSON (A2UI v1.0 plus a `utopia` block) on phone, web, Mac, TV, watch and car. Read [docs/index.md](docs/index.md) for the layers and [docs/decisions](docs/decisions/index.md) before changing anything big.

## Rules

1. **Data, not code.** Apps, screens, games, scenes, settings and words are data. New behaviour is a typed, permission-checked capability, never generated code (ADR 0002, 0021, 0036).
2. **One definition.** A component, op, capability or contract is defined once in `contracts/` or `packages/spec`; types, schema, `check()` and docs come from it.
3. **Standard first, library second, code last.** Name the standard and the maintained library you tried before writing code by hand (ADR 0009).
4. **Delete before you add.** `npm run size:code` is a budget; a change that grows code says why.
5. **One way per thing.** If a second way to do something appears, fold it into the first.
6. **ADR before building** anything architectural. Reversing an accepted ADR needs a new ADR.
7. **No data loss, no security traded away, the relay is never trusted** (ADR 0020, 0022).
8. **Core is frozen** (ADR 0059): `packages/core`, `packages/a2ui`, `src/app` (boot and routes), `packages/util/brand*.ts`, `src/profile.ts` and `packages/native/registry.ts` never change for a feature. New features are JSON apps (`apps/`) or packages (`packages/`), never core; a core change needs an Accepted ADR named `ADR NNNN` in the commit message (`scripts/core-guard.mts` fails otherwise).

Skills: read `docs/skills/user.md` to use Utopia, `developer.md` to make an app, `contributor.md` to change Utopia, `maintainer.md` to release it.

## Commands

```bash
npm run setup         # first time
npm run web           # the app in a browser
npm run test:changed  # tests for what you changed
npm run check         # typecheck and every test
npm run check-app -- apps/<id>.utopia.json
npm run lint && npm run knip && npm run typecheck
```

Builds are local (no EAS). `ios/` and `android/` are generated from `app.json` and `plugins/`; never edit them. Expo changes every SDK: read the docs for the `expo` major in `package.json` before touching an Expo API.

## Working in lanes

- Branch from local `master`, never from `origin/main` (the public snapshot).
- Before merging: `git diff --stat master <branch> | tail -1` and check the merge base is on `master`.
- Words files: union-merge keys, then grep for `<<<<<<<` and JSON-parse every words file.
- Never push, tag, publish or delete without the owner's go-ahead. `scripts/mirror.sh` is the only path to public `main`.
