// @vitest-environment jsdom
// @no-shell
// The workflow editor's page is shown in a frame with no network: nothing in it may ask the web for a picture.
import { expect, it, vi } from "vitest";
import { applyYaml, flowsYaml } from "@utopia/runner/automation";

(window as unknown as { utopia: object }).utopia = { get: async () => "" }; // the page takes it when it loads

it("asks the web for no picture", async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  document.body.innerHTML = '<select id="open"></select><button id="apply"></button><span id="msg"></span><div id="ws"></div>';
  await import("../packages/runner/workflowEditor");
  const css = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
  expect(css).toMatch(/blockly/);
  expect(css.match(/url\(["']?https?:[^)]*/g)).toBeNull();
  expect(document.body.innerHTML.match(/(?:src|href)="https?:[^"]*"/g)).toBeNull();
});

it("two new workflows left with the same name are two workflows; applying one again changes that one", async () => {
  vi.useFakeTimers();
  let flows: never[] = [];
  const draft = { yaml: "" };
  (window as unknown as { utopia: unknown }).utopia = Object.assign((window as unknown as { utopia?: object }).utopia ?? {}, {
    get: async (p: string) => (p === "/yamlErr" ? "" : flowsYaml(flows)), set: async (_: string, v: string) => void (draft.yaml = v), run: async () => void (flows = applyYaml(draft.yaml, flows) as never[]),
  });
  const open = document.getElementById("open") as HTMLSelectElement, apply = async () => { document.getElementById("apply")!.click(); await vi.advanceTimersByTimeAsync(700); };
  const fresh = () => { open.value = ""; open.dispatchEvent(new Event("change")); };
  fresh(); await apply();
  fresh(); await apply();
  expect(flows).toHaveLength(2);
  await apply();
  expect(flows).toHaveLength(2);
  flows = [{ ...(flows[0] as object), enabled: false, max: 4 }] as never[]; // paused from the app
  await apply(); // reads them again
  open.value = "0"; open.dispatchEvent(new Event("change"));
  await apply();
  expect(flows.map((f: { enabled?: boolean; max?: number }) => [f.enabled, f.max])).toContainEqual([false, 4]); // no block shows these: they stay
  vi.useRealTimers();
});
