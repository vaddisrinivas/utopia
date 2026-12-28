// @vitest-environment jsdom
// App settings: "Save AI notes" is offered only once the field holds the notes being edited, so it cannot empty them.
import { expect, it } from "vitest";
import app from "../apps/system/appsettings.utopia.json";

const json = app as unknown as { utopia: object; data?: object; messages: { createSurface?: { dataModel: Record<string, unknown>; components: { id: string; children?: unknown }[] } }[] };
const s = json.messages.find((m) => m.createSurface)!.createSurface!;
const kids = (id: string) => s.components.find((c) => c.id === id)!.children;
const actions = (app as any).utopia.actions ?? (app as any).data.actions;

it("shows the AI notes field and Save only after Edit, and hides them after saving", () => {
  expect(kids("assistBody")).not.toContain("assistSave");
  expect(s.dataModel.notesOpen).toEqual([]);
  expect(kids("notesBox")).toEqual({ componentId: "notesForm", path: "/notesOpen" });
  expect(kids("notesForm")).toEqual(["aPrompt", "assistSave"]);
  expect(actions.editNotes).toContainEqual({ op: "add", path: "/notesOpen", value: [{}] });
  expect(actions.saveNotes).toContainEqual({ op: "add", path: "/notesOpen", value: [] });
});
