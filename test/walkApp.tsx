// The T2 walk, shared: open every screen of an app and press every button on it, then say what went wrong (nothing, if it works).
import { act, fireEvent, render } from "@testing-library/react";
import { expect } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { surfaces, type parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";
import { fakeDevice } from "./fakeDevice";
import "./stubs/layout";

/** Draw a running app, open every screen and press every button; fails on a runtime or A2UI error. `expected` matches the op failures a run without a device has. */
export async function pressAll(pkg: ReturnType<typeof parsePackage>, rt: AppRuntime, toasts: string[], { label = "", expected }: { label?: string; expected?: RegExp } = {}) {
  const view = render(<AppView runtime={rt} />);
  let pressed = 0;
  for (const id of surfaces(pkg)) {
    await act(async () => void (rt.stack = [id], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: id, path: "/", value: rt.data } })));
    expect(view.container.innerHTML, `${label} screen ${id} renders`).not.toContain("[unsupported");
    for (const b of [...view.container.querySelectorAll('[role="button"]')]) {
      if (!b.isConnected) continue;
      await act(async () => void fireEvent.click(b));
      await act(() => new Promise((r) => setTimeout(r, 0)));
      pressed++;
      if (rt.current !== id) rt.stack = [id];
    }
  }
  expect(toasts.filter((t) => /Unknown|Bad path|is not available|needs a|No handler/.test(t)), `${label} no runtime errors while pressing buttons`).toEqual([]);
  expect(rt.errors, `${label} no A2UI errors`).toEqual([]);
  expect(expected ? rt.failures.filter((f) => !expected.test(String(f))) : rt.failures, `${label} no op/computed failures`).toEqual([]);
  return pressed;
}

/** Open every screen and press every button on it (the T2 walk). */
export async function walk(pkg: ReturnType<typeof parsePackage>) {
  const toasts: string[] = [];
  await loadTypes(pkg); // the app page does this when it opens
  const rt = new AppRuntime(pkg, undefined, { toast: (m) => toasts.push(m), ask: async () => "x", native: fakeDevice(pkg.utopia.permissions, pkg.utopia.hosts, {}, pkg.utopia.connectors).native });
  return pressAll(pkg, rt, toasts);
}
