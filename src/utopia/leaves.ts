import { PERMISSIONS } from "../../packages/spec/src/format";

/** What leaves this device, per feature (H083): one table the Privacy screen shows and docs/guide/privacy.md mirrors. `perm` ties a row to the permission that gates it (a test checks each is real). */
export type Flow = { feature: string; leaves: string; to: string; perm?: (typeof PERMISSIONS)[number]; when: string };
export const FLOWS: readonly Flow[] = [
  { feature: "AI chat and app making", leaves: "Your messages and the app you are editing", to: "The AI provider you set (or the on-device model: nothing leaves)", perm: "ai", when: "When you ask" },
  { feature: "Sync", leaves: "Your apps and data, encrypted", to: "The relay you set, or the public Nostr relays", when: "While sync is on" },
  { feature: "Sharing an app", leaves: "That app's data, encrypted for its members", to: "Your relay", perm: "share", when: "While shared" },
  { feature: "Connectors", leaves: "The call an app makes, signed with your account", to: "That service only (or your relay if you turned it on)", perm: "web", when: "When an app you allowed calls it" },
  { feature: "Backup", leaves: "An encrypted copy of your apps and data", to: "The folder or cloud you chose", when: "On each backup" },
  { feature: "App sources", leaves: "Nothing of yours: a request for the list", to: "Each source you added", when: "When you refresh Discover" },
  { feature: "Tool packs", leaves: "Nothing of yours: a download", to: "The project's own site", when: "First use of a tool family" },
  { feature: "Notifications from outside", leaves: "Your device's push address", to: "Expo's push service", perm: "notify", when: "If you turn push on" },
  { feature: "Crash reports", leaves: "A sealed report, never sent on its own", to: "The address the build names", when: "Only when you choose to send" },
];
