// A small app in the SDK: `npx tsx packages/forge/sdk/bin/build.mts packages/forge/sdk/examples/tiny.ts > tiny.utopia.json`
import { app, call, demo, event, machine, path, screen, step, ui } from "../src/index";

const home = screen("home", [
  ui.Text("count", { text: path("/n") }),
  ui.Text("add_t", { text: "Add one" }),
  ui.Button("add", { child: "add_t", action: event("bump"), variant: "primary" }),
  ui.Column("root", { children: ["count", "add"] }),
], { dataModel: { n: 0 } });

export default app({
  name: "Tiny",
  description: "A counter, written in the SDK.",
  screens: [home],
  utopia: { id: "tiny", actions: { bump: [{ set: "/n", to: call("add", { a: path("/n"), b: 1 }) }] } },
  // spec 3 fields: any of these makes the file spec 3
  logic: { sync: machine({ initial: "idle", states: { idle: { on: { bump: "busy" } }, busy: { invoke: { src: "save", onDone: "idle", onError: "idle" } } } }) },
  demo: demo([step("add", "Tap to add one", { action: "tap", still: { caption: "One added" } })], { title: "Tour" }),
});
