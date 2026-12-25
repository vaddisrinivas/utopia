import { defineCapability } from "../types";

// Calls (K11): no component of its own; the calling code is not built yet; it will need the camera and microphone permissions only when they add media.
export default defineCapability({
  name: "rtc",
  order: 30,
  components: {},
  permissions: { rtc: { name: "the microphone and camera for calls", why: "Microphone and camera for calls with up to 4 people" } },
  fallback: "Calls need a browser or app with WebRTC; without it the call button shows a one-line note",
  targets: { devices: ["phone", "tablet", "desktop", "web"], input: ["touch"] },
});
