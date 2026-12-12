## What

<!-- One or two lines. The PR title is the changelog line: `type(scope): what` (feat, fix, docs, refactor, perf, test, build, ci, chore). -->

## Checklist

- [ ] `npm run check` passes (typecheck + tests, including every app); `npm run test:changed` while you work
- [ ] A fix comes with a test that failed before it (no test possible? label `no-test-needed` and say why here)
- [ ] New or changed apps validate and render (`npm test` covers `apps/`)
- [ ] No keys, tokens, `.utopia-key` or personal data in the diff
- [ ] Screenshots for UI changes
- [ ] A change to a workflow, a signing or sync path, or a dependency says why in the description
