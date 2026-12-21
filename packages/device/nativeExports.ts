// The only device -> native edge (ADR 0097): packages/core/sysApp.tsx (core) reads `native` from packages/device/device.ts, so device.ts re-exports the
// native layer from here. Loading it also registers the media natives (mediaNative.ts) and, through native/device.ts, the reminders hook.
export * from "@utopia/native/device";
import "@utopia/native/mediaNative";
