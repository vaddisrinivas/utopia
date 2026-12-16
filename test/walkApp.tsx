// The T2 walk, shared: open every screen of an app and press every button on it, then say what went wrong (nothing, if it works).
import { act, fireEvent, render } from "@testing-library/react";
import { expect } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { surfaces, type parsePackage } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";
import { loadTypes } from "../packages/runtime/typefns";
import { fakeDevice } from "./fakeDevice";
import "./stubs/layout";

/** Open every screen and press every button on it (the T2 walk). */
export async function walk(pkg: ReturnType<typeof parsePackage>) {
  const toasts: string[] = [];
  await loadTypes(pkg); // the app page does this when it opens
  const rt = new AppRuntime(pkg, undefined, { toast: (m) => toasts.push(m), ask: async () => "x", native: fakeDevice(pkg.utopia.permissions, pkg.utopia.hosts, {}, pkg.utopia.connectors).native });
  const view = render(<AppView runtime={rt} />);
  let pressed = 0;
  for (const id of surfaces(pkg)) {
    await act(async () => void (rt.stack = [id], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: id, path: "/", value: rt.data } })));
    expect(view.container.innerHTML, `screen ${id} renders`).not.toContain("[unsupported");
    for (const b of [...view.container.querySelectorAll('[role="button"]')]) {
      if (!b.isConnected) continue;
      await act(async () => void fireEvent.click(b));
      await act(() => new Promise((r) => setTimeout(r, 0)));
      pressed++;
      if (rt.current !== id) rt.stack = [id];
    }
  }
  expect(toasts.filter((t) => /Unknown|Bad path|is not available|needs a|No handler/.test(t)), "no runtime errors while pressing buttons").toEqual([]);
  expect(rt.errors, "no A2UI errors").toEqual([]);
  expect(rt.failures, "no op/computed failures").toEqual([]);
  return pressed;
}
