import "./nav";
import { whileOpen } from "../../../packages/runner/schedule";
import { provide, system } from "../capabilities";
import app from "../../../apps/system/data.utopia.json";

/** Settings › Data: the way to Your data (`nav.go` /data), and when schedules and timed rules run on this device. */
provide("data", "When schedules and timed rules run on this device", () => ({ whileOpen: whileOpen() }));
export const data = system("data", app);
