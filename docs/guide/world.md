---
title: Physical world apps
summary: Three world apps: place objects in real rooms, physics toys, and haptic patterns you can feel.
---

# Physical world apps

Three apps from the `world` family (`catalog/families/world.template.json`): World Placements (objects placed in real rooms with the AR scene), World Toys (physics toys with materials) and World Haptics (patterns you can feel).

Each is one list. Make another with a spec in `catalog/variants/world/<id>.json` and `npm run gen:family catalog/variants/world/<id>.json`; no code is written. The 31 features checked against rivals are in `catalog/families/world.features.json`.

AR, motion and haptic steps are the platform's own (`docs/guide/ar.md`, `docs/guide/games.md`); the family only lists and tracks what you made. Note: the family id `world` is added to `packages/device/families.ts` and the features schema by K33; until then `test/familyFeatures.test.ts` flags the new matrix.
