import { router } from "expo-router";
import { whileOpen } from "../../../packages/runner/schedule";
import app from "../../../apps/system/data.utopia.json";
import type { Sys } from "./kit";

/** Settings › Data: the way to Your data (what apps share, which may join workflows), and when schedules and timed rules run on this device. */
export const data: Sys = { app, state: () => ({ whileOpen: whileOpen() }), ops: { open: () => router.push("/data") } };
