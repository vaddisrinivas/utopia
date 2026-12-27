// @vitest-environment jsdom
// A Merge restore of an older backup: an example the person has since edited is theirs, and stays theirs.
import { expect, it } from "vitest";
import { library } from "@utopia/device/device";
import { makeBackup, restoreBackup } from "@utopia/device/backup";
import { parsePackage } from "@utopia/runtime/package";
import { demoCount } from "@utopia/runtime/demoData";

const app = (id: string) => parsePackage({ spec: "2", name: id, description: "A fixture", utopia: { id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", components: [{ id: "root", component: "Text", text: "hi" }] } }] }, true);
const example = { id: "1", title: "Example", $demo: true };

it("Merge does not put the sample mark back on an edited entry", () => {
  for (const id of ["tiny", "other"]) (library.install(app(id)), library.save(id, { items: [example] }));
  const old = makeBackup();
  library.save("tiny", { items: [{ id: "1", title: "Mine now" }] });
  restoreBackup(old, "merge");
  expect(library.data("tiny")!.items).toEqual([{ id: "1", title: "Mine now" }]);
  expect(demoCount(library.data("other"))).toBe(1); // an untouched example stays one, though the other app edited the same id
});
