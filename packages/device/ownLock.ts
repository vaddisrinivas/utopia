import { native } from "@utopia/util/nativePort";
import { mayOpen } from "@utopia/net/rules";
import { UserError } from "@utopia/util/say";
import type { SettingField, UtopiaPackage } from "@utopia/runtime/package";
import { setOption } from "@utopia/runtime/appsettings";
import { library } from "@utopia/util/libraryPort";
import { coverRow, isLocked, isShut, setOwnOpen } from "@utopia/runtime/shut";

/** This device's check (Face ID, fingerprint or its passcode; on the web a passkey the person turned on). Throws when it didn't pass or can't be made here. */
async function check(id: string) {
  const name = library.get(id)?.name ?? id;
  if ((await native("unlock", { reason: `Unlock ${name}` }, id)) !== true) throw new UserError("{name} didn't open: the check didn't pass", { name });
}
/** The lock screen's Unlock over an open app. */
export const uncover = async (id: string) => { await check(id); setOwnOpen(id, true); coverRow(id, false); };
/** Does something that shows or changes an app shut by its own lock, after this device's check (Face ID, fingerprint). Not shut: just does it. */
export async function unlockFirst<T>(id: string, run: () => T | Promise<T>): Promise<T> {
  if (!mayOpen(id)) throw new UserError("This app is turned off here"); // by whoever manages this device: no check of the person's opens it
  if (!isShut(id)) return run();
  await check(id);
  setOwnOpen(id, true);
  try { return await run(); } finally { setOwnOpen(id, false); }
}
/** Saves an option. The app's own lock asks both ways: off, and on, so that nobody locks an app on a device that can't open it. */
export async function setOptionAsked(pkg: UtopiaPackage, id: string, f: SettingField, v: unknown) {
  if (f.path !== "/settings/lock") return setOption(pkg, id, f, v);
  if (v === true && !isLocked(id)) await check(id);
  return v === true ? setOption(pkg, id, f, v) : unlockFirst(id, () => setOption(pkg, id, f, v));
}
