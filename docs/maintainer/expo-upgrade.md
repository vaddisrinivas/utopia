# Expo SDK upgrade playbook

Back to the [maintainer guide](index.md). Policy for packages: [dependencies](dependencies.md). Gate: [release](release.md).

Utopia pins one Expo SDK (`expo` in `package.json`) and React Native to what it pins. An SDK bump touches native code, so it goes on a canary branch first and reaches `main` only when the gate passes.

## Steps

1. **Read first.** Read the new SDK's changelog and its upgrade guide from the Expo docs. Do not work from memory ([AGENTS.md](../../AGENTS.md)).
2. **Canary branch.** `git switch -c canary/expo-<major>` from `main`. Never bump on `main`.
3. **Bump with Expo's tool.** `npx expo install expo@latest`, then `npx expo install --fix`, then `npx expo-doctor`. Fix every doctor error; warnings need a note in the PR.
4. **Regenerate native code.** Run `npx expo prebuild --clean` on the canary only. Never hand-edit `ios/` or `android/`. Check that config plugins still apply ([native config](../guide/devices.md)).
5. **Gate.** `npm run check`, `npm run build:web`, `npx knip`, and the full `npx vitest run`. Then the device matrix in [devices](devices.md) on the canary build: web, iPhone, Android, Mac.
6. **Expo Go is not a gate.** Native modules need a development build. Test that build.
7. **Watch the bundle.** `npm run build:web` size and the start-up measure in the release notes must not regress without a reason.
8. **Merge.** One PR for the SDK bump. It goes through the normal review and the one-release rule ([ADR 0015](../decisions/0015-one-release-after-device-checks.md)).
9. **Rollback.** If a device check fails after merge and before release, revert the bump commit. Do not patch around the SDK version on `main`.

## Who decides

The maintainer runs the steps. The owner decides when to take a major SDK, because it changes what phones need.
