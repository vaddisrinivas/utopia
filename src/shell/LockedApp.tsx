// A locked app (applock.ts): whether it is shut. Its screen is the locked system app (sys/consent.ts); locking it is the appframe menu's (sys/appframe.ts).
import { useSyncExternalStore } from "react";
import { SysApp } from "./sys";
import { isShut, onLocks } from "../../packages/device/applock";

/** True while the app is locked and not open: redraws on unlock, relock and a sync's locks. */
export const useShut = (id: string) => useSyncExternalStore(onLocks, () => isShut(id), () => isShut(id));

/** The lock screen: the locked system app (apps/system/locked.utopia.json). */
export const LockedApp = ({ id }: { id: string }) => <SysApp id="locked" params={{ id }} />;
