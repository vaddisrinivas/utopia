// In a car (ADR 0035, docs/guide/cars.md): Android Automotive tells the module whether this screen may be used (CarUxRestrictions, per display);
// while it says no, the shell is taken away and a plain message stands in its place, so a game stops and nothing can be tapped. There is no way
// past it and no setting for it: the car decides. A passenger display, which the car leaves free, shows no message and opens on the back seat.
// No module (web, other phones, tests): never a car.
import { requireOptionalNativeModule } from "expo";
import { useEffect, useState } from "react";
import { AppState } from "react-native";

type Sub = { remove(): void };
type Native = { car?(): string; carsOn?(): boolean; setCars?(on: boolean): void; addListener(e: "drive", f: (r: { restricted: boolean }) => void): Sub };
export type CarState = { car: boolean; restricted: boolean; passenger: boolean };

const mod = requireOptionalNativeModule<Native>("UtopiaVoice");
const NONE: CarState = { car: false, restricted: false, passenger: false };

export const readCar = (): CarState => {
  try { return { ...NONE, ...(JSON.parse(mod?.car?.() ?? "{}") as Partial<CarState>) }; } catch { return NONE; }
};

/** "Use in cars": off until the person switches it on. undefined where there is no such switch (web, an iPhone build without CarPlay, a build without the module). */
export const carsAllowed = (): boolean | undefined => mod?.carsOn?.() ?? undefined; // iOS answers null without the entitlement
export const allowCars = (on: boolean) => mod?.setCars?.(on);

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
