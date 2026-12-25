import { vi } from "vitest";

/** Days that really pass: a test that moves the date on by a day lets the time this run has lasted go on too, as it does on a device, and the relay's own date with it. `relay`: its date "stays" when only this device's clock is moved, or is "unread" (an older relay in a browser). */
export function daysPass(relay: "goes" | "stays" | "unread" = "goes") {
  let ran = 0; vi.spyOn(performance, "now").mockImplementation(() => (ran += 9e5));
  const real = globalThis.fetch;
  if (relay !== "stays") vi.spyOn(globalThis, "fetch").mockImplementation(async (u, i) => { const r = await real(u, i); return String(u).endsWith("/health") ? new Response("{}", { headers: relay === "goes" ? { date: new Date().toUTCString() } : {} }) : r; });
}
