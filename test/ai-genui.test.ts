// AI1 · generative UI: the assistant's A2UI screen is validated against the catalog; links and functions are refused; buttons stay inside the agent's grants.
import { describe, expect, it } from "vitest";
import { BASIC_CATALOG_ID } from "@utopia/a2ui";
import { genScreen } from "@utopia/ai/genui";

const screen = (components: object[]) => ({ name: "Budget", description: "", messages: [{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components } }] });
const ok = [{ id: "root", component: "Column", children: ["t", "b"] }, { id: "t", component: "Text", text: "Left: 120" }, { id: "b", component: "Button", child: "t", action: { event: { name: "notes.add" } } }];

describe("generative UI", () => {
  it("shows a valid screen and lists the capabilities its buttons call", () => {
    expect(genScreen(screen(ok), ["notes.*"])).toMatchObject({ ok: true, actions: ["notes.add"] });
  });
  it("refuses a button outside the agent's grants, a function, an outside link and an unknown component", () => {
    expect(genScreen(screen(ok), ["money.*"])).toMatchObject({ ok: false, text: expect.stringMatching(/isn't granted/) });
    const fn = ok.map((c) => (c.id === "b" ? { ...c, action: { functionCall: { "@call": "openUrl", args: { url: "https://evil.example" } } } } : c));
    expect(genScreen(screen(fn), ["*"])).toMatchObject({ ok: false, text: expect.stringMatching(/function/) });
    const img = [...ok, { id: "i", component: "Image", url: "https://evil.example/x.png?d=secret" }];
    expect(genScreen(screen(img), ["*"])).toMatchObject({ ok: false, text: expect.stringMatching(/links outside/) });
    for (const url of [" https://evil.example/x", "\\\\evil.example/x", "ht\ntps://evil.example/x", { "@path": "/u" }]) expect(genScreen(screen([...ok, { id: "i", component: "Image", url }]), ["*"]), JSON.stringify(url)).toMatchObject({ ok: false, text: expect.stringMatching(/links outside/) });
    expect(genScreen(screen([...ok, { id: "i", component: "Image", url: "media:1" }]), ["*"]).ok).toBe(true);
    expect(genScreen(screen([{ id: "root", component: "Script", code: "x" }]), ["*"]).ok).toBe(false);
    expect(genScreen({ nope: 1 }, ["*"]).ok).toBe(false);
  });
});
