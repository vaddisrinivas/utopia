// The only device -> native edge (ADR 0097): src/shell/sysHost.tsx (core) reads `native` from packages/device/device.ts, so device.ts re-exports the
// native layer from here. Loading it also registers the media natives (mediaNative.ts) and, through native/device.ts, the reminders hook.
import "@utopia/native/asked"; // whatever opens the library, with or without a layout, has the guard for a phone put back from a backup
export * from "@utopia/native/device";
import "@utopia/native/mediaNative";
