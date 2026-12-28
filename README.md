# Utopia tools

The source of the 1,115 built-in tool apps, kept off `master` the way the apps live on the `apps` branch. `master` has only the host contract
(`src/utopia/toolhost.ts`), the assistant's JS sandbox (`packages/tools/chef-g-p-jsrun.ts`, it runs in-process), the loader (`src/utopia/toolload.ts`), the tool list (`packages/tools/list.json`) and the family map + publisher key (`packages/tools/catalog.json`).

- `packages/tools/`: every tool (`families.ts` groups them into 9 families).
- `test/tools*.test.ts`, `test/toolHarness.ts`: each tool's own tests.
- `scripts/build-tools.mts`: bundles each family into one script, signs the index with the publisher key (same signing as the apps catalog).
- `scripts/tools-list.mts`: rewrites `list.json` and `catalog.json` after a tool changes.
- `sdk/`: the TypeScript SDK, put aside when it left the core in 2.8.10; not a tool ([sdk/README.md](sdk/README.md)).
- `handtools/`: scripts run by hand, put aside when they left the core in 2.8.10; not tools ([handtools/README.md](handtools/README.md)).
- `dist/`: the last published build (`index.json` + `<family>.<sha>.js`). The Pages build copies it to `/toolpack/`.

Work on it from a `master` checkout:

```
npm run tools:dev        # lays this branch's files over the checkout (git restore --source=origin/tools --worktree -- packages scripts test)
npx vitest run test/tools   # the tools' tests
npx tsx scripts/tools-list.mts   # after adding or changing a tool
npm run build:tools -- dist      # needs .utopia-key (or UTOPIA_KEY=<file>); signs and writes dist/
```

Then commit the files under `packages/tools`, `test` and `scripts` to this branch, not `master`. `catalog.json` and `list.json` are the two generated files that also live on `master`.
