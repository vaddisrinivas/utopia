// A tool app's passwords and keys are for this run only: they reach the tool and are never saved with the app (nor synced or backed up).
import { expect, it } from "vitest";
import { ownData } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { refreshToolApps, toolApp, toolApps } from "@utopia/tools/app";
import "@utopia/tools/register";
import { checkV1 as check } from "./support/v1";

it("a password typed into a tool is used, not kept, and Clear empties it", async () => {
  const app = toolApp({ id: "t.lock", name: "Lock", summary: "", group: "crypto", in: [{ name: "text" }, { name: "password", kind: "secret" }], out: "text" } as never), saved: unknown[] = [], asked: unknown[] = [];
  expect(check(app)).toEqual([]);
  const fields = (app.messages[0] as { createSurface: { components: { label?: string; value?: { "@path": string } }[] } }).createSurface.components, path = (label: string) => fields.find((c) => c.label === label)!.value!["@path"];
  const rt = new AppRuntime(app, undefined, { save: (d: unknown) => void saved.push(structuredClone(d)), native: async (_n: string, a: unknown) => { asked.push(a); return { text: "done", files: [] }; } } as never);
  await rt.run([{ set: path("Text"), to: "hello" }, { set: path("Password"), to: "hunter2" }] as never, {});
  await rt.run(app.utopia.actions!.run!, {});
  expect(asked[0]).toMatchObject({ id: "t.lock", input: { text: "hello", password: "hunter2" } });
  expect(JSON.stringify([saved, ownData(rt.data)])).toContain("hello");
  expect(JSON.stringify([saved, ownData(rt.data)])).not.toContain("hunter2");
  await rt.run(app.utopia.actions!.clear!, {});
  expect(JSON.stringify(rt.data)).not.toContain("hunter2");
});
it("a password an older version saved with the tool's data is taken out at the next start; the rest stays", () => {
  const app = toolApps().find((a) => JSON.stringify(a.messages).includes('"$session"'))!, name = Object.keys((app.messages[0] as unknown as { createSurface: { dataModel: { $session: object } } }).createSurface.dataModel.$session)[0]!;
  let data: Record<string, unknown> = { in: { text: "hello", [name]: "hunter2" }, out: {} };
  const change = (_: string, edit: (d: never) => object | void) => void (data = { ...data, ...edit(data as never) });
  refreshToolApps({ all: () => [app], install: () => undefined, change } as never);
  expect(data).toEqual({ in: { text: "hello" }, out: {} });
});
