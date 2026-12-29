// @vitest-environment jsdom
// Putting something of your own away offers Undo, and Undo puts it back as it was: the Inbox, an app's pin, folder or place on Home, a quick action.
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const router = { push: vi.fn(), replace: vi.fn(), canDismiss: () => false, setParams: vi.fn() };
vi.doMock("expo-router", () => ({ router }));
vi.doMock("@utopia/runtime/bundled", async (o) => ({ ...(await o<object>()), catalog: async () => [] }));
const { SYSTEM } = await import("../src/shell/sys");
const { library } = await import("@utopia/device/device");
const { current, toast } = await import("@utopia/util/toast");
const { archived, folderOf, newFolder } = await import("@utopia/device/home");
const { addQuick, quick } = await import("@utopia/device/quick");

beforeEach(() => { localStorage.clear(); toast(""); library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")))); });
const run = (id: string, op: string, a: object) => SYSTEM[id].run!(op, a as never, {}), back = () => current()!.undo!();

it("clearing the Inbox", async () => {
  library.note({ app: "habits", title: "First", body: "" }, 1000); library.note({ app: "habits", title: "Second", body: "", info: true }, 2000);
  const was = library.inbox();
  await run("inbox", "inbox.clear", {});
  expect(library.inbox()).toEqual([]);
  library.note({ app: "habits", title: "Came meanwhile", body: "" }, 3000);
  back();
  expect(library.inbox().slice(1)).toEqual(was);
  expect(library.inbox()[0].title).toBe("Came meanwhile");
});
it("clearing the Inbox, then an app erased for good: Undo brings back the others' notes only", async () => {
  library.note({ app: "habits", title: "Private words", body: "" }, 1000); library.note({ app: "utopia", title: "Backup", body: "" }, 2000);
  await run("inbox", "inbox.clear", {});
  const undo = current()!.undo!;
  library.remove("habits"); library.emptyTrash(); undo();
  expect(library.inbox().map((n) => n.title)).toEqual(["Backup"]);
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")))); library.note({ app: "habits", title: "Kept", body: "" }, 3000);
  await run("inbox", "inbox.clear", {});
  const again = current()!.undo!;
  library.remove("habits"); again(); // only removed: it can come back, and so do its notes
  expect(library.inbox().map((n) => n.title)).toEqual(["Kept", "Backup"]);
});
it("archiving an app, unpinning it, moving it to a folder and out", async () => {
  await run("start", "library.archive", { id: "habits", on: true }); expect(archived()).toEqual(["habits"]);
  back(); expect(archived()).toEqual([]);
  library.pin("habits"); await run("start", "library.unpin", { id: "habits" }); expect(library.pinned()).toEqual([]);
  back(); expect(library.pinned()).toEqual(["habits"]);
  const one = newFolder("One"), two = newFolder("Two", "habits");
  await run("start", "library.move", { id: "habits", folder: one }); expect(folderOf("habits")?.id).toBe(one);
  back(); expect(folderOf("habits")?.id).toBe(two);
  await run("start", "library.move", { id: "habits" }); expect(folderOf("habits")).toBeUndefined();
  back(); expect(folderOf("habits")?.id).toBe(two);
});
it("removing a quick action: its key comes back too, so its links and shortcuts work again", async () => {
  const ask = { do: "run" as const, app: "shell", action: "sync" }, was = [addQuick(ask, "One"), addQuick(ask, "Two"), addQuick(ask, "Three")];
  await run("quick", "quick.remove", { key: was[1].key }); expect(quick()).toEqual([was[0], was[2]]);
  back(); expect(quick()).toEqual(was);
});
