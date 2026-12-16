// W1 (ADR 0066): an app that declares step-list migrations opens old data migrated, keeps the old shape until a sync finishes, and a finished sync drops it.
import { expect, it } from "vitest";
import { parseV1 as parsePackage } from "../support/v1";
import { AppRuntime } from "../../packages/runtime/runtime";
import { BACKUP_KEY, backupOf, confirmSynced } from "../../packages/spec/src/migrate";

const pkg = () => parsePackage({ name: "Tiny", description: "d", utopia: { v: 1, id: "tiny", dataVersion: 2, migrations: { "2": [{ do: "rename", from: "/title", to: "/name" }, { do: "default", path: "/n", value: 0 }] } },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { name: "", n: 0 }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
it("old saved data opens migrated, with the old copy kept until a sync is confirmed", () => {
  const rt = new AppRuntime(pkg(), { $version: 1, title: "Ada" } as never), d = rt.data as Record<string, unknown>;
  expect(d).toMatchObject({ name: "Ada", n: 0, $version: 2 });
  expect(backupOf(d as never)).toMatchObject({ title: "Ada" });
  expect(BACKUP_KEY in confirmSynced(d as never)).toBe(false);
  expect(new AppRuntime(pkg(), confirmSynced(d as never) as never).data).toMatchObject({ name: "Ada", $version: 2 }); // idempotent
});
