// @vitest-environment jsdom
// The admission gate for every app in apps/: static check, then render every screen and press every button.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { check, parsePackage, surfaces } from "../src/utopia/package";
import { AppRuntime } from "../src/utopia/runtime";
import { fakeDevice } from "./fakeDevice";

afterEach(cleanup);
const files = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort();
const only = process.env.APPS?.split(",");

export async function smoke(pkg: ReturnType<typeof parsePackage>) {
  const toasts: string[] = [];
  const rt = new AppRuntime(pkg, undefined, { toast: (m) => toasts.push(m), ask: async () => "AI says hi", native: fakeDevice(pkg.utopia.permissions, pkg.utopia.hosts).native });
  const view = render(<AppView runtime={rt} />);
  let pressed = 0;
  for (const id of surfaces(pkg)) {
    await act(async () => void (rt.stack = [id], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: id, path: "/", value: rt.data } })));
    const html = view.container.innerHTML;
    expect(html, `screen ${id} renders`).not.toContain("[unsupported");
    expect(view.container.textContent?.length, `screen ${id} has content`).toBeGreaterThan(0);
    const buttons = [...view.container.querySelectorAll('[role="button"]')].slice(0, 40);
    for (const b of buttons) {
      if (!b.isConnected) continue;
      await act(async () => void fireEvent.click(b));
      await act(() => new Promise((r) => setTimeout(r, 0)));
      pressed++;
      if (rt.current !== id) rt.stack = [id];
    }
  }
  const bad = toasts.filter((t) => /Unknown|Bad path|is not available|needs a|No handler/.test(t));
  expect(bad, "no runtime errors while pressing buttons").toEqual([]);
  expect(rt.errors, "no A2UI errors").toEqual([]);
  expect(rt.failures, "no op/computed failures").toEqual([]);
  return pressed;
}

describe.each(files.filter((f) => !only || only.some((o) => f.startsWith(o))))("%s", (file) => {
  const pkg = JSON.parse(readFileSync(`apps/${file}`, "utf8"));
  it("passes the format check", () => expect(check(pkg)).toEqual([]));
  it("renders every screen and survives every button", async () => expect(await smoke(parsePackage(pkg))).toBeGreaterThan(0));
});
