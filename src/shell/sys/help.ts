import { router } from "expo-router";
import { showIntro } from "../Intro";
import app from "../../../apps/system/help.utopia.json";
import type { Sys } from "./kit";

/** Settings › Help: the user guide and reference at /docs (bundled, so it opens offline too), and the first-run intro again. */
export const help: Sys = { app, ops: { intro: () => showIntro(), open: (a) => router.push(`/docs${a.to === "reference" ? "/reference/index" : ""}` as never) } };
