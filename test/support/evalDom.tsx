import { act, cleanup, render } from "@testing-library/react";
import { AppView } from "../../src/renderer/AppView";
import { surfaces, type UtopiaPackage } from "../../packages/runtime/package";
import { parseV1 as parsePackage } from "./v1";
import { AppRuntime } from "../../packages/runtime/runtime";
import { fakeDevice } from "../fakeDevice";

/** Opens each screen in the real renderer: any unsupported component or empty screen is an error. */
export const dom = async (pkg: UtopiaPackage) => {
  const p = parsePackage(pkg), rt = new AppRuntime(p, undefined, { native: fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors).native });
  const view = render(<AppView runtime={rt} />);
  for (const id of surfaces(p)) {
    rt.stack = [id];
    await act(async () => void rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: id, path: "/", value: rt.data } }));
    if (view.container.innerHTML.includes("[unsupported")) return `screen ${id} has an unsupported component`;
    if (!view.container.textContent?.length) return `screen ${id} is empty`;
  }
  cleanup();
  return undefined;
};
