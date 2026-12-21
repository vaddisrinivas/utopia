# ADR 0103: Voice and camera everywhere are capabilities, not per-app code

- Status: Proposed (golden-alpha lane R27A; owner away)
- Date: 2026-12-20

## Context

Voice and camera exist as capabilities (docs/guide/voice.md, docs/guide/ar.md; ADR 0041 capabilities as tools; per-device matrix in docs/guide/known-limits.md). "Everywhere" means every shell (web, phone, desktop, watch, TV, car) either offers them or says why not.

## Options

1. Per-app voice/camera code.
2. Keep them as capabilities; the device matrix states what each shell lacks.
3. Build a new unified pipeline.

## Decision

Option 2. No new code. Remaining gaps are per-device and device-gated (owner step: verify on each physical shell); they are listed in the device matrix, not fixed here.

## Consequences

- Nothing to build or verify in this lane; claims of "works on X" need device proof from the matrix lanes.
- Backward compatible.
