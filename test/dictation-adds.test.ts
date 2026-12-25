// Speaking into a field a person has written in adds to it, as in 2.8.7; what they typed is never replaced.
import { expect, it } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import { shipped } from "./support/families";

it.each([
  ["quizzard-facts", "say_title", "/draft/fact"],
  ["cart-pal", "dictate", "/draft/name"],
  ["grocery-run", "dictate", "/draft/name"],
  ["family-table", "dictate", "/draft/name"],
  ["calorie-log", "dictate", "/ui/say"],
  ["nutri-meal-plan-week", "dictate", "/ui/say"],
  ["media-studio", "caption_say", "/ed/caption"],
  ["live-hub", "dictate_draft", "/ui/draft"],
])("%s %s: what was there stays, and an empty field holds just what was said", async (id, action, path) => {
  const rt = new AppRuntime(shipped(id), undefined as never, { toast: () => undefined, failed: () => undefined, native: async () => "said aloud" } as never);
  const read = () => path.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], rt.data);
  for (const [was, is] of [["typed", "typed said aloud"], ["", "said aloud"]]) {
    await rt.run([{ set: path, to: was } as never], {});
    await rt.onAction({ version: "1.0", action: { name: action, surfaceId: rt.current, sourceComponentId: "t", timestamp: "", context: {} } } as never);
    expect(read()).toBe(is);
  }
});
