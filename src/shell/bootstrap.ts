// Which bootstrap this device boots (ADR 0076): bootstrap/<device>.utopia.json, checked against bootstrap/manifest.json (packages/device/bootstrap.ts), the phone's when the device's own
// is refused. The `bootstrap` system app is that file; the navigation layout (sidebar from which window class, tabs up to which) is read from it, so a broken or edited layer never changes how a device starts.
import { Dimensions, Platform } from "react-native";
import { isTV } from "@utopia/util/tv";
import { boot, deviceOf, type Boot, type Device, type Manifest } from "@utopia/device/bootstrap";
import { crashes, record, shape } from "@utopia/device/crash";
import { readCar } from "@utopia/native/car";
import { theme } from "@utopia/theme/theme";
import car from "../../bootstrap/car.utopia.json";
import desktop from "../../bootstrap/desktop.utopia.json";
import manifest from "../../bootstrap/manifest.json";
import phone from "../../bootstrap/phone.utopia.json";
import tablet from "../../bootstrap/tablet.utopia.json";
import tv from "../../bootstrap/tv.utopia.json";
import watch from "../../bootstrap/watch.utopia.json";

const FILES = { phone, tablet, desktop, watch, tv, car };
/** The device class now: a TV, a car's screen, else the window (the web and the Mac app are a desktop once the window is wide). */
export const deviceClass = (): Device => deviceOf({ tv: isTV(), car: readCar().car, desktop: Platform.OS === "web" || Platform.OS === "macos", width: Dimensions.get("window").width, medium: theme.breakpoint.medium, expanded: theme.breakpoint.expanded });

/** The bootstrap for `device` (default: this one), or null when even the phone's is refused (then the release gate was skipped). Each refusal is reported once, as a crash note. */
export function bootstrap(device: Device = deviceClass(), files: Partial<Record<Device, object>> = FILES, signed: Manifest = manifest as Manifest): Boot | null {
  return boot(device, files, signed, (why) => { const e = new Error(why), { msg } = shape(e); if (!crashes().some((c) => c.msg === msg)) record(e); });
}
/** Its navigation layout (`data.layout`): where the sidebar and the tab bar show; none (null) on a watch, a TV, a car. */
export type Layout = { side: { from: string } | null; bottom: { to: string } | null };
export const layoutOf = (b: Boot | null = bootstrap()): Layout => (b?.app as { utopia: { data: { layout: Layout } } } | null)?.utopia.data.layout ?? { side: { from: "medium" }, bottom: { to: "compact" } };
