import { UserError } from "./say";
import switches from "./switches.json";

/**
 * What a release ships switched on, for everybody (switches.json): `erase`, erasing a device from afar; `managed`, managed devices and orders between devices; `workspaceShareAndHandOver`,
 * sharing a whole workspace, and for one shared app too: handing it over, taking it over, a stand-in, one's own devices as heirs. Off closes every way in, also for what arrives; ways out stay open and what is saved stays as it is.
 */
export type Switch = keyof typeof switches;
export const isOn = (s: Switch): boolean => switches[s];
/** Where a feature starts: refuses in words while it is off. */
export function need(s: Switch) { if (!isOn(s)) throw new UserError("This is switched off in this version of Utopia"); }
