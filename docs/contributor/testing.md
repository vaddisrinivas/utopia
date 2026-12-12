# Testing

Back to the [contributor guide](index.md).

## The fast loop

| Command | What it runs |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest: `test/**/*.test.{ts,tsx}` (react-native renders through react-native-web in jsdom, native modules stubbed in `test/stubs/`) |
| `npm run check` | typecheck, lint and tests |
| `npm run knip` | unused files, exports and dependencies |
| `npm run brand:check` | the brand config is consistent (forks) |
| `npm run docs` | regenerate the reference and the in-app docs bundle (add `-- --check` to only verify) |

The default test timeout is 20 s because the tools' JavaScript sandbox starts slowly on CI runners.

## What the suite guarantees

- **Every app parses and renders.** `test/apps.test.tsx` loads every file in `apps/`. Run one: `APPS=your-id npx vitest run test/apps.test.tsx`.
- **Schema equals code.** `test/schema.test.ts` runs the JSON Schema and `check()` over every app and compares their lists (keys, ops, natives, permissions, categories).
- **Docs match code.** `test/docs.test.ts`: every Settings section has a Help page, every connector, native op, permission and trigger is in the reference, the generated reference and the bundle are current, links resolve, and no email addresses or phone numbers appear.
- **Goldens.** `test/golden.test.ts` and `test/golden/` pin rendered output; change them only on purpose (`npm run golden:update`).
- **Parity.** `test/parity.test.ts` and `test/parity/` replay recordings so the same app behaves the same on web, iOS and Android ([parity design](../design/parity.md)).
- **Tools.** `test/tools-*.test.ts` check known-correct outputs; `test/tools.test.ts` keeps `list.json` current.
- **Sync, signing, backup, locks, workflows, connectors, accessibility** each have their own files in `test/`.

## Browser end to end

`npm run e2e` runs Playwright checks (`scripts/os-check.mts`, `scripts/device-check.mts`, and others) against a running web build. Expect the app on port 8094 and the sync relay on 8787, as CI starts them:

```bash
npm run build:web && cp dist/index.html dist/404.html
node scripts/serve.mjs dist 8094 & npx tsx scripts/relay.mts 8787 &
npm run e2e
```

A debug build (`EXPO_PUBLIC_UTOPIA_DEBUG=1`) carries the hidden `/debug` parity screen; the Pages build must never contain it, and CI checks that.

## Device checks

Phones and the Mac app are checked by scripts that stay off your screen:

- `scripts/devices/android.sh --profile modern|lowmem` boots an emulator, replays parity recordings, shoots the shell screens (dark and light) and tests Settings, Phone features with hardware faked through adb.
- `scripts/devices/ios.sh --device "<simulator name>"` does the same on iOS simulators.
- `sh scripts/vmac.sh start` runs the Mac app on a virtual display so a driver can use it without taking your window or focus.
- Screenshots are compared to per-platform baselines in `test/baselines/<platform>`. New baselines land under `review/screens/new/<platform>`; commit them only after looking.

These are the maintainers' pre-release gate: [device matrix](../maintainer/devices.md).

## Writing a good test

- Test behaviour a person would notice, with a known-correct expected value.
- Use `examples` and `tests` inside an app file for app logic ([developer guide](../developer/index.md)).
- A change to behaviour needs a test change in the same commit. A change to a golden needs a sentence saying why.
