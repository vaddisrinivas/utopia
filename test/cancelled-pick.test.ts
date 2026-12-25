// @no-shell
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

const open = (id: string, answers: unknown[]) =>
  new AppRuntime(parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))), undefined, { native: async (kind: string) => (kind === "pickVideo" ? answers.shift() : undefined), toast: () => undefined });
const tap = (rt: AppRuntime, name: string) => rt.onAction({ action: { name, context: {} } } as never);
const sent = (rt: AppRuntime) => (rt.data as unknown as { messages: { kind: string; media: unknown }[] }).messages;

it("Live Hub: cancelling the video choice posts nothing, on the first try and after a video was sent", async () => {
  const rt = open("live-hub", [undefined, "file:///one.mp4", undefined]), before = sent(rt).length;
  await tap(rt, "attach_video");
  expect(sent(rt)).toHaveLength(before);
  await tap(rt, "attach_video");
  expect(sent(rt).filter((m) => m.media === "file:///one.mp4")).toHaveLength(1);
  await tap(rt, "attach_video");
  expect(sent(rt)).toHaveLength(before + 1);
});

it("a cancelled pick leaves what was chosen before", async () => {
  const rt = open("live-hub", [undefined]);
  const r = await rt.run([{ set: "/ui/pv", to: "file:///old.mp4" }, { native: "pickVideo", into: "/ui/pv" }] as never, {});
  expect(r).toEqual({ status: "ok", errors: [] });
  expect((rt.data as unknown as { ui: { pv: string } }).ui.pv).toBe("file:///old.mp4");
});
