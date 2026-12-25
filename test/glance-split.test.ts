// @no-shell
// CONV3 safety bar: splitting the family `glance` part (widget/home/shortcuts) from `voiceadd` (dictate button, microphone) must not change what any app is granted or asked for.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lint } from "@utopia/runtime/package";

const part = (id: string) => JSON.parse(readFileSync(`catalog/parts/${id}.json`, "utf8"));
describe("glance / voiceadd split", () => {
  it("glance alone never asks for the microphone", () => {
    const g = part("glance");
    expect(g.perms ?? []).toEqual([]);
    expect(JSON.stringify(g)).not.toMatch(/dictate|microphone/);
    expect(part("voiceadd").perms).toEqual(["microphone"]);
  });
  it("a shortcut counts as the trigger of its action", () => {
    const app = { v: 1, id: "t", permissions: [], lists: { a: { title: "text" } }, actions: { add_by_voice: [{ toast: "x" }] }, contributes: { shortcuts: [{ label: "New", action: "add_by_voice", phrase: "add" }] } };
    expect(lint({ name: "T", utopia: app, messages: [] } as never).filter((w) => /add_by_voice/.test(w))).toEqual([]);
  });
});
