// A case that runs out of time is not stopped by vitest: its steps go on, on the devices and folders the next case uses, and spoil it. Import this
// in a file whose cases share such things, and call alive() where they are reached: a timed-out case then ends at its next step.
import { AsyncLocalStorage } from "node:async_hooks";
import { aroundEach } from "vitest";

const running = new AsyncLocalStorage<AbortSignal>();
aroundEach((run, { signal }) => running.run(signal, run));
export const alive = () => running.getStore()?.throwIfAborted();
