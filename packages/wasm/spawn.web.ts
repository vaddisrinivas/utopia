import type { Endpoint } from "./worker";
/** Web: a dedicated module Worker running workerEntry.web.ts. */
export function spawnWorker(): Endpoint | undefined {
  if (typeof Worker === "undefined") return undefined;
  return new Worker(new URL("./workerEntry.web.ts", import.meta.url), { type: "module" }) as unknown as Endpoint;
}
