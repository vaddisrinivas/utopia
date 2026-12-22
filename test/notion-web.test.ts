import { describe, expect, it } from "vitest";
import spec from "../apps/system/notion.utopia.json";

type C = { id: string; children?: string[] | { path: string } };
const comps = (spec.messages.find((m: { createSurface?: unknown }) => m.createSurface) as { createSurface: { components: C[] } }).createSurface.components;
const kids = (id: string) => comps.find((c) => c.id === id)?.children;

describe("Notion page on the web", () => {
  it("keeps every form and the localhost redirect behind the native-only template", () => {
    expect(kids("root")).toEqual(expect.not.arrayContaining(["linkBox", "tokenBox", "oauthBox", "pickBox", "outBox"]));
    expect(kids("native")).toEqual({ componentId: "nativeBox", path: "/$sys/notion/native" });
    expect(kids("nativeBox")).toEqual(["linkBox", "tokenBox", "oauthBox", "pickBox", "outBox"]);
  });
});
