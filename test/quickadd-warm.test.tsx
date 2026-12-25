// @vitest-environment jsdom
// My Day's quick add reads a clock time with minutes or in 24-hour form: the field loads the date reader on focus, and the action asks it.
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID, parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { parseQuick } from "@utopia/util/quickadd";
import { checkV1 as check, parseV1 } from "./support/v1";

const now = new Date(2026, 11, 22, 8, 0);
const host = { save: () => undefined, native: async () => undefined };

describe("quick add in an app", () => {
  it("has the date reader ready for the first line of a field that only submits", async () => {
    const pkg = parseV1({ name: "T", description: "t", utopia: { v: 1, id: "t", actions: { added: [{ set: "/ui/q", to: "" }] } },
      messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: { q: "" } }, components: [{ id: "root", component: "TextField", label: "Add", value: { "@path": "/ui/q" }, onSubmit: { event: { name: "added" } } }] } }] });
    expect(check(pkg)).toEqual([]);
    render(<AppView runtime={new AppRuntime(pkg, undefined, host)} />);
    fireEvent.focus(screen.getByLabelText("Add"));
    await vi.dynamicImportSettled();
    expect(parseQuick("x today 11:02am", now)).toMatchObject({ title: "x", time: "11:02" });
  });
  it.each([["today 11:02am", "11:02"], ["today 23:02", "23:02"], ["9:15pm", "21:15"], ["tomorrow 9am", "09:00"]])("My Day keeps the time of %s", async (words, time) => {
    const rt = new AppRuntime(parsePackage(JSON.parse(readFileSync("apps/my-day.utopia.json", "utf8"))), undefined, host);
    rt.write("/ui/quick", `pingalpha ${words}`);
    await rt.call("quick");
    const row = (rt.read("/tasks") as { title: string; time: string; due: string }[]).find((r) => r.title.startsWith("pingalpha"))!;
    expect([row.title, row.time, row.due !== ""]).toEqual(["pingalpha", time, true]);
  });
});
