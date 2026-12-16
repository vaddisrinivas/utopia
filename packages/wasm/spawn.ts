import type { Endpoint } from "./worker";
/** Native and Node: no Worker (native uses the JSI module, Node and tests run inline). */
export function spawnWorker(): Endpoint | undefined { return undefined; }
