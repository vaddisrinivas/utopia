// The car's part of the shell (ADR 0035, ADR 0209): what only a car's screen needs, announced in the capability registry (src/shell/capabilities.ts).
// The words and the held ask go to Android Auto and CarPlay over the voice bridge (src/shell/voice.ts).
// The driving lock itself is mounted by src/app/_layout.tsx, and what the car says is read by packages/native/car.ts.
import { allowCars, carsAllowed, readCar } from "@utopia/native/car";
import type { VoiceDone } from "@utopia/device/voice";
import { ops, provide } from "../../shell/capabilities";
import { t } from "../../shell/strings";
import { w } from "../../shell/strings/localize";

export { carsAllowed };

/** The words a car draws and says, in the person's language. */
export const carWords = () => ({ today: t("car.today"), apps: t("car.apps"), actions: t("car.actions"), numbers: t("car.numbers"), open: t("car.open"), phone: t("car.phone"), confirm: t("car.confirm"), empty: t("car.empty"), nothing: t("car.nothing"), nonav: t("car.nonav"), quick: t("quick.title"), done: w("Done") });
/** What a car says of an ask that needs a yes: it waits for the phone. Undefined when nothing waits. */
export const carHeld = (d: VoiceDone): VoiceDone | undefined => (d.open?.startsWith("voice/") ? { ...d, text: t("car.confirm") } : undefined);

provide("car", "Whether this is a car's screen, whether the car restricts it now (driving) and whether it is a passenger's", () => readCar());
ops("modes", { cars: ["Let a car show Utopia, or stop it", "on:boolean", (a) => void allowCars(a.on === true)] }); // "Use in cars" is a row of Settings › Modes
