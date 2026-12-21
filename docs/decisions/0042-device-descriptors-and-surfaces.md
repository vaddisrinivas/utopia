# ADR 0042: Devices say what they are: descriptors, roles and surface families

- Status: Accepted (owner delegated, 2026-12-14)
- Date: 2026-12-14

## Context

The device matrix ([ADR 0025](0025-capability-manifests.md), [0030](0030-one-file-every-device.md)) guesses from the platform name. Watch companions ([0033](0033-watch-companions.md)), TV ([0034](0034-tv.md)), car ([0035](0035-car.md)) and live play ([0032](0032-play-together-live.md)) each invent their own "what can this device do". Hand-off, casting and a runner on a stronger device need devices to say it once.

## Decision

- **`device.descriptor`**: `id` (the device's public key, as in `devicekeys.ts`), `name`, `roles`, `surfaces`, `compute` (cores, memory MB, gpu, models that can run), `screen` (size, pixel ratio, touch, shape), `input`, `sensors`, `power` (`mains` | `battery`), `via` (how reached: `self`, `phone`, `relay`, `nearby`).
- **Roles** (what it does in a session): `screen` (shows the state), `controller` (sends input), `sensor` (sends readings), `remote` (drives another device's UI), `companion` (a paired extension, such as a watch to its phone), `node` (runs jobs, no UI). A device may hold several; a session assigns them.
- **Surface families** (what it can render): `screen`, `glance`, `template`, `immersive`, `headless`, exactly the families of the roadmap's phase 4. An app lists the families it supports in `targets.surfaces`; the shell shows what will not work here.
- **Published, not probed.** Each device signs its descriptor and shares it over sync and sessions. Facts that change (battery level, online) are presence ([ADR 0043](0043-one-session-model.md)), not stored.
- **A microcontroller** is a `sensor` or `remote` that appears through ESPHome/MQTT as a capability; its descriptor is written by the bridge.

## Why

One shape lets the shell pick the screen for a casting, the node for a heavy job and the controller for a game with no per-feature code.

## Standard and library considered

W3C Web of Things Thing Description, Matter device types, the Web's `navigator.deviceMemory`, `getGamepads`, Media Capabilities, Material window size classes, Apple trait collections. Libraries: none needed; values come from Expo's `expo-device` and web APIs already used by `targets.ts`.

## Why no better way

WoT TD and Matter describe things on a network with a controller, not a person's own phones with roles per session; using them would add a vocabulary we map back. We borrow their ideas (affordance lists, signed descriptions) and keep the names the roadmap already uses.

## Alternatives considered

- Keep guessing from `Platform.OS`: wrong on iPad-as-desktop, foldables, TVs in a browser.
- A role per device kind: a phone is a screen and a controller in different games.

## Consequences

`targets` (devices, input, orientation, bestOn) stays; its `devices` keep meaning "where it works", and gains `surfaces`. `packages/runtime/targets.ts` becomes one reader of descriptors. No runtime change yet.
Descriptors are kept in the device ring and are as trusted as ring membership: the ring's MAC covers them, there is no separate signature.
