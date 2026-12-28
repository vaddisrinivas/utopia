# TypeScript SDK (put aside)

Write a Utopia app as typed TypeScript and compile it to the app JSON; `decompile` turns an app file back into TypeScript. It was in the core as
`packages/forge/sdk` and was taken out in 2.8.10, because nothing in the repo used it ([ADR 0067](https://github.com/vaddisrinivas/utopia/blob/main/docs/decisions/0067-app-spec-3.md), point 7).
It works against the core as it was at `b2722b892`. It is kept in its own folder because `npm run tools:dev` lays only `packages/`, `scripts/` and `test/` over a checkout.

The files keep their old paths below this folder. To bring it back, in a checkout of the core:

```
git fetch origin tools
git archive origin/tools sdk/packages sdk/test | tar -x --strip-components=1
npx vitest run test/sdk.test.ts test/pkg/sdk-contract.test.ts
npx tsx packages/forge/sdk/bin/build.mts packages/forge/sdk/examples/tiny.ts > tiny.utopia.json
```

Then put `"sdk/bin/*.mts"` back as an entry of `packages/forge` in `knip.ts`, and change the note in ADR 0067.
