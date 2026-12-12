// Head look for the cardboard split screen (ADR 0023, VR lane): the phone's attitude as alpha, beta, gamma (radians) and the screen's turn.
// Phones read expo-sensors' DeviceMotion; the web reads `deviceorientation` (iOS Safari asks first, so call this from a tap). Desktops send nothing: the scene then just keeps its drag-to-look.
import { Dimensions } from "react-native";
import { isWeb } from "../../src/utopia/platform";

const rad = Math.PI / 180;
type Asks = { requestPermission?: () => Promise<string> };
export type Look = (angles: [number, number, number], screen: number) => void;

/** Starts reading the phone's attitude into `on`; returns how to stop. Never throws: no sensor, or motion turned off, gives a no-op. */
export async function startHeadLook(on: Look): Promise<() => void> {
  try {
    if (isWeb()) {
      const Ev = (globalThis as unknown as { DeviceOrientationEvent?: Asks }).DeviceOrientationEvent;
      if (typeof Ev?.requestPermission === "function" && (await Ev.requestPermission()) !== "granted") return () => undefined;
      const h = (e: DeviceOrientationEvent) => { if (e.alpha !== null) on([e.alpha * rad, (e.beta ?? 0) * rad, (e.gamma ?? 0) * rad], (globalThis.screen?.orientation?.angle ?? 0) * rad); };
      globalThis.addEventListener("deviceorientation", h as EventListener);
      return () => globalThis.removeEventListener("deviceorientation", h as EventListener);
    }
    const { DeviceMotion } = await import("expo-sensors");
    DeviceMotion.setUpdateInterval(16);
    const sub = DeviceMotion.addListener((d) => {
      const { width, height } = Dimensions.get("window");
      if (d.rotation) on([d.rotation.alpha, d.rotation.beta, d.rotation.gamma], width > height ? Math.PI / 2 : 0); // cardboard is held in landscape
    });
    return () => sub.remove();
  } catch {
    return () => undefined;
  }
}
