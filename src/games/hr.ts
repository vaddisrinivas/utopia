// A heart-rate strap over Web Bluetooth (docs/decisions/0032-play-together-live.md): the Heart Rate service (0x180D), where the browser has it (Chrome on Android, Mac, Windows).
// The person picks the strap in the browser's own picker; only the beats per minute leave this file, never a device id.
type Char = { startNotifications(): Promise<unknown>; stopNotifications(): Promise<unknown>; addEventListener(t: "characteristicvaluechanged", f: (e: { target: { value: DataView } }) => void): void };
type Bluetooth = { requestDevice(o: { filters: { services: string[] }[] }): Promise<{ gatt: { connect(): Promise<{ getPrimaryService(s: string): Promise<{ getCharacteristic(c: string): Promise<Char> }> }>; disconnect(): void } }> };
const bt = () => (typeof navigator === "undefined" ? undefined : (navigator as { bluetooth?: Bluetooth }).bluetooth);

export const strapSupported = () => !!bt();
export const NO_STRAP = "Heart rate needs Web Bluetooth, which this browser doesn't have. Chrome on Android, Mac or Windows does; iPhone browsers have none.";

/** A Heart Rate Measurement value (characteristic 0x2A37): bit 0 of the flags says whether the rate is 16 bits or 8. */
export const bpmOf = (v: DataView) => (v.getUint8(0) & 1 ? v.getUint16(1, true) : v.getUint8(1));

/** Asks for a strap, then calls `onBpm` for every reading; answers how to stop. Rejects with the browser's own words when the person cancels or the strap is out of reach. */
export async function connectStrap(onBpm: (bpm: number) => void): Promise<() => void> {
  const b = bt();
  if (!b) throw new Error(NO_STRAP);
  const dev = await b.requestDevice({ filters: [{ services: ["heart_rate"] }] });
  const c = await (await (await dev.gatt.connect()).getPrimaryService("heart_rate")).getCharacteristic("heart_rate_measurement");
  c.addEventListener("characteristicvaluechanged", (e) => onBpm(bpmOf(e.target.value)));
  await c.startNotifications();
  return () => dev.gatt.disconnect();
}
