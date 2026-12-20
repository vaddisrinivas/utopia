import { describe, expect, it } from "vitest";
import { claudeBody, takesEffort } from "../packages/ai/ai";

describe("claude request body", () => {
  it("sends effort only to models that accept it", () => {
    for (const m of ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-4-5"]) expect(claudeBody(m, [], "low").output_config).toEqual({ effort: "low" });
    for (const m of ["claude-haiku-4-5", "claude-sonnet-4-5", "claude-opus-4-1", "claude-haiku-3-5"]) { expect(takesEffort(m)).toBe(false); expect(claudeBody(m, [], "low")).not.toHaveProperty("output_config"); }
  });
  it("forces the tool when a schema is given and caches the system text", () => {
    const b = claudeBody("claude-haiku-4-5", [{ role: "user", content: "x" }], "low", "sys", { type: "object" });
    expect(b.tool_choice).toEqual({ type: "tool", name: "app" });
    expect(b.system?.[0].cache_control).toBeTruthy();
    expect(b).not.toHaveProperty("temperature");
  });
});
