// The describe → app loop, offline: a scripted model replies, the loop validates and asks for fixes.
import { expect, it } from "vitest";
import { generate, type AI } from "../src/utopia/ai";
import { check } from "../src/utopia/package";
import { toolApps } from "../src/utopia/tools/app";

/** A fake model: answers with the given replies in order and records what it was sent. */
function scripted(...replies: string[]) {
  const sent: { system: string; messages: { role: string; content: string }[] }[] = [];
  const ai = {
    resource: "test",
    messages: {
      stream: (p: { system: { text: string }[]; messages: { role: string; content: string }[] }) => ({
        finalMessage: async () => {
          sent.push({ system: p.system[0].text, messages: p.messages });
          return { stop_reason: "end_turn", content: [{ type: "text", text: replies.shift() ?? "" }] };
        },
      }),
    },
  } as unknown as AI;
  return { ai, sent };
}

const valid = toolApps().find((a) => a.utopia.id === "tool-wc")!;

it("a valid reply becomes the app", async () => {
  const { ai, sent } = scripted("```json\n" + JSON.stringify(valid) + "\n```");
  const app = await generate(ai, "count words");
  expect(check(app)).toEqual([]);
  expect(app.utopia.id).toBe("tool-wc");
  expect(sent).toHaveLength(1);
  expect(sent[0].messages[0].content).toContain("count words");
});

it("an invalid reply is sent back with its problems, and the fixed reply is used", async () => {
  const broken = { ...valid, messages: [] };
  const { ai, sent } = scripted(JSON.stringify(broken), JSON.stringify(valid));
  const statuses: string[] = [];
  const app = await generate(ai, "count words", undefined, (s) => statuses.push(s));
  expect(app.utopia.id).toBe("tool-wc");
  expect(sent).toHaveLength(2);
  expect(sent[1].messages.at(-1)!.content).toMatch(/problem|fix/i);
  expect(statuses).toEqual(["Imagining…", "Fixing 1…"]);
});

it("gives up with the problems after three bad replies", async () => {
  const { ai } = scripted("not json", "still not", "nope");
  await expect(generate(ai, "x")).rejects.toThrow(/Could not build a valid app/);
});

it("the prompt teaches the built-in tools, and its examples are real tools", async () => {
  const { ai, sent } = scripted(JSON.stringify(valid));
  await generate(ai, "x");
  const { TOOLS } = await import("../src/utopia/tools");
  const docs = sent[0].system.match(/"native": "tool"[^\n]*/)![0];
  const ids = [...docs.matchAll(/"([a-z0-9.-]+)" \{/g)].map((m) => m[1]);
  expect(ids.length).toBeGreaterThan(5);
  for (const id of ids) expect(TOOLS.has(id), id).toBe(true);
});
