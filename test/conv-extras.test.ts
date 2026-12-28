import { describe, expect, it } from "vitest";
import { withExtras } from "../scripts/lib/decompile";

const app = (actions: object, computed: object, ui: object) => ({ utopia: { id: "t", actions, computed, lists: {}, permissions: [] }, messages: [{ createSurface: { surfaceId: "home", components: [], dataModel: { ui } } }] });
describe("a spec's extras over its family's app", () => {
  const orig = app({ rate: [{ set: "/x", to: 2 }] }, { "/view/r": { "@call": "add" } }, { q: "", heard: "" });
  const made = app({ rate: [{ set: "/x", to: 1 }] }, { "/view/r": { "@call": "sub" } }, { q: "", said: "" });
  it("an action and a computed path the family has with another body come back as the app's", () => {
    expect(withExtras(made, { actions: orig.utopia.actions, computed: orig.utopia.computed }).utopia).toMatchObject({ actions: orig.utopia.actions, computed: orig.utopia.computed });
  });
  it("the app's ui defaults win and the family's other keys stay", () => {
    const ui = withExtras(made, { data: { ui: { q: "", said: "", heard: "" } } }).messages[0].createSurface.dataModel.ui;
    expect(ui).toEqual({ q: "", said: "", heard: "" });
  });
});

describe("a list default that is an array never reaches a text input (NIGHTFIX 13)", () => {
  const made = (picker: boolean) => ({ utopia: { id: "t", lists: {}, permissions: [] }, messages: [{ createSurface: { surfaceId: "home", components: picker ? [{ id: "k", component: "ChoicePicker", value: { "@path": "/draft/kind" } }] : [{ id: "k", component: "TextField", value: { "@path": "/draft/kind" } }], dataModel: { draft: {} } } }] });
  const draft = (picker: boolean) => withExtras(made(picker), { data: { draft: { kind: ["Meat"] } } } as never).messages[0].createSurface.dataModel.draft;
  it("text input gets the first value, a ChoicePicker keeps the array", () => {
    expect(draft(false)).toEqual({ kind: "Meat" });
    expect(draft(true)).toEqual({ kind: ["Meat"] });
  });
});
