// In a car (ADR 0035, docs/guide/cars.md): Android Automotive tells the module whether this screen may be used (CarUxRestrictions, per display);
// while it says no, the shell is taken away and a plain message stands in its place, so a game stops and nothing can be tapped. There is no way
// past it and no setting for it: the car decides. A passenger display, which the car leaves free, shows no message and opens on the back seat.
// No module (web, other phones, tests): never a car.
import { requireOptionalNativeModule } from "expo";
import { useEffect, useState } from "react";
import { AppState, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { w } from "./strings/localize";

type Sub = { remove(): void };
type Native = { car?(): string; addListener(e: "drive", f: (r: { restricted: boolean }) => void): Sub };
export type CarState = { car: boolean; restricted: boolean; passenger: boolean };

const mod = requireOptionalNativeModule<Native>("UtopiaVoice");
const NONE: CarState = { car: false, restricted: false, passenger: false };

export const readCar = (): CarState => {
  try { return { ...NONE, ...(JSON.parse(mod?.car?.() ?? "{}") as Partial<CarState>) }; } catch { return NONE; }
};

/** Where this is running: in a car or not, whether the car restricts this screen now, whether it is a passenger's. Read again when the car says it changed and when the app returns. */
export function useCar(): CarState {
  const [s, set] = useState(readCar);
  useEffect(() => {
    const again = () => set(readCar());
    const sub = mod?.addListener?.("drive", again), app = AppState.addEventListener("change", (st) => st === "active" && again());
    again();
    return () => (sub?.remove(), app.remove());
  }, []);
  return s;
}

/** What stands where Utopia was while the car says no. Plain words, no button. */
export function DrivingLock() {
  const c = theme.color;
  return (
    <View accessibilityRole="alert" style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 48, backgroundColor: c.bg }}>
      <Text style={{ color: c.text, fontSize: theme.font.title, fontWeight: "700", textAlign: "center" }}>{w("Locked while the car is moving")}</Text>
      <Text style={{ color: c.muted, fontSize: theme.size.xl, textAlign: "center", marginTop: theme.space(4) }}>{w("Park to play games and use your apps. Music and messages still work through the car's own screens.")}</Text>
    </View>
  );
}
