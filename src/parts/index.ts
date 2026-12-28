// The optional parts (ADR 0208): each keeps its code in a folder of its own here and loads the first time it is used, so a fault in one stays in it.
// The shell loads this list at start; packages/ knows only the registries it fills (natives and the load port), never a part. test/boundaries.test.ts holds both to it.
import { defineNative, type NativeDef } from "@utopia/native/registry";
import { setLoads } from "@utopia/util/loadPort";
import { UserError } from "@utopia/util/say";

/** Gives an op its code; its permission is in packages/native, where the checks of an app file read it. */
const op = (kind: string, load: () => Promise<{ run: NativeDef["run"] }>) => defineNative(kind, { run: async (c) => {
  const part = await load().catch(() => null);
  if (!part?.run) throw new UserError("This part couldn't open. The rest still works"); // a phone can answer a file that failed with an empty module
  return part.run(c);
} });

op("arStart", () => import("./ar/ops"));
setLoads({ arView: () => import("./ar/view"), arScreen: () => import("./ar/screen") });
op("smsCode", () => import("./sms/ops"));
