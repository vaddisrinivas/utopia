// @vitest-environment jsdom
// Home folders ({ id, name, apps }): the helpers, a sync round trip between two devices, older snapshots, the long-press menu,
// and how the homes and the sidebar show them: four-icon tiles, sections that open and close, search by name, a Tools folder.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useEffect, useReducer } from "react";
import { Text, View } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "../src/utopia/package";
import "../packages/tools/register"; // the built-in tools, as the app plugs them in

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", Stack: { Screen: () => null }, useFocusEffect: (f: () => void) => useEffect(() => f(), [f]) }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
// two devices, each its own storage
const phone = new Map<string, string>(), laptop = new Map<string, string>();
let disk = phone;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear() } });
const { library } = await import("../src/utopia/device");
const { homeFolders } = await import("../src/utopia/folder"), { syncFolder } = await import("./folderRound");
const { mergeSnapshots } = await import("./folderRound");
const { deleteFolder, folderOf, folders, moveTo, newFolder, onHome, renameFolder, togglePin } = await import("../src/utopia/home");
const { Menu, Tile, Toasts } = await import("../src/renderer/ui");
const { useAppMenu } = await import("../src/shell/AppMenu");
const { Fold, shelve, toolGroup, TOOLS_ID } = await import("../src/shell/Folders");
const { toolApps } = await import("../packages/tools/app");
const { opened } = await import("../src/utopia/home");
const { default: HomeScreen } = await import("../src/app/index");

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const shape = () => folders().map((f) => [f.name, f.apps]);
const memory = (files: Record<string, string> = {}) => ({
  files, name: "mem",
  list: async () => Object.keys(files),
  read: async (n: string) => files[n] ?? null,
  write: async (n: string, t: string) => void (files[n] = t),
  readBytes: async () => null, writeBytes: async () => {},
  remove: async (n: string) => void delete files[n],
  url: async (n: string) => `mem:${n}`,
});

beforeEach(() => {
  phone.clear();
  laptop.clear();
  disk = phone;
  ["notes", "habits", "money"].forEach((id) => library.install(load(id)));
});
afterEach(() => (cleanup(), vi.useRealTimers()));

describe("folder helpers", () => {
  it("make, move, rename and delete; each app sits in one folder at most", () => {
    const heard = vi.fn(), off = onHome(heard);
    const work = newFolder("  Work   stuff ", "notes");
    expect(shape()).toEqual([["Work stuff", ["notes"]]]);
    moveTo("money", work);
    const life = newFolder("Life", "notes"); // a new folder takes the app out of the other
    expect(shape()).toEqual([["Work stuff", ["money"]], ["Life", ["notes"]]]);
    moveTo("money", life);
    expect(folderOf("money")?.name).toBe("Life");
    moveTo("money"); // back to the top level
    expect(folderOf("money")).toBeUndefined();
    renameFolder(work, "   "); // an empty name changes nothing
    renameFolder(life, "x".repeat(60));
    expect(shape()).toEqual([["Work stuff", []], ["x".repeat(40), ["notes"]]]);
    expect(heard).toHaveBeenCalled();
    off();
  });

  it("deleting a folder returns its apps to the top level; Undo puts it back in its place", () => {
    const a = newFolder("A", "notes"), b = newFolder("B", "habits");
    newFolder("C");
    const undo = deleteFolder(b);
    expect(shape()).toEqual([["A", ["notes"]], ["C", []]]);
    expect(folderOf("habits")).toBeUndefined();
    moveTo("notes", a);
    undo();
    expect(shape()).toEqual([["A", ["notes"]], ["B", ["habits"]], ["C", []]]);
    expect(deleteFolder("nope")).toBeTypeOf("function");
  });

  it("a removed app keeps its folder, so getting it again puts it back there", () => {
    newFolder("Work", "notes");
    library.remove("notes");
    expect(folderOf("notes")?.name).toBe("Work");
    library.install(load("notes"));
    expect(folderOf("notes")?.name).toBe("Work");
  });

  it("folders from elsewhere are tidied: bad entries go, ids once, an app in the first folder that has it", () => {
    expect(homeFolders([{ id: "a", name: " A ", apps: ["notes", 3, "money"] }, null, { id: "a", name: "dup", apps: [] }, { id: "b", name: 7, apps: ["notes", "habits"] }, { name: "no id" }, "x"]))
      .toEqual([{ id: "a", name: "A", apps: ["notes", "money"] }, { id: "b", name: "Folder", apps: ["habits"] }]);
    expect(homeFolders({ not: "a list" })).toEqual([]);
  });
});

describe("folders sync", () => {
  it("survive a round trip through a sync folder, both ways, deletions too", async () => {
    const f = memory();
    const work = newFolder("Work", "notes", "money");
    let phoneBase = library.apply(await syncFolder(f, library.snapshot(), null));
    expect(JSON.parse(f.files["utopia.json"]).folders).toEqual([{ id: work, name: "Work", apps: ["notes", "money"] }]); // in the index, a name never in a file name
    expect(Object.keys(f.files).some((n) => n.includes("Work"))).toBe(false);

    disk = laptop; // a second device, empty, joins
    let laptopBase = library.apply(await syncFolder(f, library.snapshot(), null));
    expect(library.ids().sort()).toEqual(["habits", "money", "notes"]);
    expect(shape()).toEqual([["Work", ["notes", "money"]]]);
    renameFolder(work, "Office");
    moveTo("money");
    newFolder("Home", "habits");
    laptopBase = library.apply(await syncFolder(f, library.snapshot(), laptopBase));

    disk = phone;
    phoneBase = library.apply(await syncFolder(f, library.snapshot(), phoneBase));
    expect(shape()).toEqual([["Office", ["notes"]], ["Home", ["habits"]]]);
    deleteFolder(work);
    library.apply(await syncFolder(f, library.snapshot(), phoneBase));

    disk = laptop;
    library.apply(await syncFolder(f, library.snapshot(), laptopBase));
    expect(shape()).toEqual([["Home", ["habits"]]]);
    expect(folderOf("notes")).toBeUndefined();
  });

  it("folders made on two devices at once both survive the merge", () => {
    const base = library.snapshot();
    newFolder("Phone's", "notes");
    const mine = library.snapshot();
    const theirs = { ...base, folders: [{ id: "f2", name: "Laptop's", apps: ["habits"] }] };
    library.apply(mergeSnapshots(base, mine, theirs) as typeof base);
    expect(shape().sort()).toEqual([["Laptop's", ["habits"]], ["Phone's", ["notes"]]]);
  });

  it("an older snapshot, folder index or device without folders still loads and keeps yours", async () => {
    newFolder("Work", "notes");
    const { folders: _f, ...old } = library.snapshot();
    expect(library.apply(old).folders).toEqual(folders()); // what an older Utopia sends: apps load, your folders stay
    expect(shape()).toEqual([["Work", ["notes"]]]);
    const f = memory();
    await syncFolder(f, old, null); // an index written by an older Utopia: no folders in it
    expect(JSON.parse(f.files["utopia.json"]).folders).toBeUndefined();
    library.apply(await syncFolder(f, library.snapshot(), null));
    expect(shape()).toEqual([["Work", ["notes"]]]);
    expect(JSON.parse(f.files["utopia.json"]).folders).toHaveLength(1);
  });
});

describe("the long-press menu", () => {
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  function Home() {
    const m = useAppMenu();
    return (
      <>
        <Tile label="Notes" width={80} onPress={() => undefined} onLongPress={() => m.app(library.get("notes")!)}>{null}</Tile>
        <Tile label="Folder" width={80} onPress={() => folders()[0] && m.folder(folders()[0])}>{null}</Tile>
        {m.node}
        <Toasts />
      </>
    );
  }

  it("opens on right-click or Shift+F10; Move to… New folder takes a name; Pin keeps today's pins", () => {
    render(<Home />);
    fireEvent.contextMenu(screen.getByLabelText("Notes"));
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")).filter((l) => l !== "Close")).toEqual(["Settings", "Pin", "Move to…", "Archive", "Share", "Change icon", "Remove"]);
    press("Pin");
    expect(library.pinned()).toEqual(["notes"]);
    fireEvent.keyDown(screen.getByLabelText("Notes"), { key: "F10", shiftKey: true });
    expect(screen.getByRole("button", { name: "Unpin" })).toBeTruthy();
    press("Move to…");
    press("New folder");
    expect(screen.getByRole("button", { name: "Create" }).getAttribute("aria-disabled")).toBe("true"); // no name yet
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: " Work " } });
    press("Create");
    expect(shape()).toEqual([["Work", ["notes"]]]);
    expect(screen.getByText("Moved Notes to Work")).toBeTruthy();
    expect(togglePin("notes")).toBe(false);
  });

  it("a folder lists its apps, renames, and deletes with Undo; Remove asks, then Undo brings the app back to its folder", () => {
    newFolder("Work", "notes", "money");
    render(<Home />);
    fireEvent.click(screen.getByLabelText("Folder"));
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")).filter((l) => l !== "Close")).toEqual(["Notes", "Money", "Rename folder", "Delete folder"]);
    press("Rename folder");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Work");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Office" } });
    press("Rename");
    expect(shape()).toEqual([["Office", ["notes", "money"]]]);
    fireEvent.click(screen.getByLabelText("Folder"));
    fireEvent.contextMenu(screen.getByRole("button", { name: "Money" })); // an app inside has its own menu
    press("Move to…");
    press("Out of Office");
    expect(shape()).toEqual([["Office", ["notes"]]]);
    fireEvent.click(screen.getByLabelText("Folder"));
    press("Delete folder");
    expect(folders()).toEqual([]);
    press("Undo");
    expect(shape()).toEqual([["Office", ["notes"]]]);

    fireEvent.contextMenu(screen.getByLabelText("Notes"));
    press("Remove");
    expect(library.get("notes")).not.toBeNull(); // asks first
    act(() => press("Remove"));
    expect(library.get("notes")).toBeNull();
    press("Undo");
    expect(library.get("notes")).not.toBeNull();
    expect(folderOf("notes")?.name).toBe("Office");
  });

  it("a Menu name step: Cancel runs nothing", () => {
    const named = vi.fn(), close = vi.fn();
    render(<Menu open onClose={close} title="Habits" items={[{ label: "New folder", icon: "create-new-folder", name: { yes: "Create", onName: named } }]} />);
    expect(screen.getByText("Habits")).toBeTruthy();
    press("New folder");
    press("Cancel");
    expect(named).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });
});

describe("folders on the homes and in the sidebar", () => {
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const tools = (...ids: string[]) => ids.forEach((id) => library.install(toolApps().find((a) => a.utopia.id === id)!));
  const labels = () => screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")).filter((l) => l !== "Close");

  it("built-in tools sit in a Tools folder by group, worked out (never stored or synced); filing one in your folder takes it out", () => {
    tools("tool-text-uppercase", "tool-render-pdf", "tool-text-roman");
    expect([toolGroup("tool-render-pdf"), toolGroup("tool-text-roman"), toolGroup("tool-text-uppercase"), toolGroup("notes")]).toEqual(["PDF", "Number", "Text", undefined]);
    newFolder("Work", "notes", "tool-text-roman");
    library.remove("habits");
    const { shelves, loose } = shelve(library.all());
    expect(shelves.map((f) => [f.name, f.apps])).toEqual([["Work", ["notes", "tool-text-roman"]], ["Tools", ["tool-render-pdf", "tool-text-uppercase"]]]); // PDF before Text
    expect(loose.map((a) => a.utopia.id)).toEqual(["money"]);
    expect(folders().map((f) => f.name)).toEqual(["Work"]);
    expect(library.snapshot().folders?.map((f) => f.name)).toEqual(["Work"]);
    moveTo("tool-text-roman"); // out of Work: back among the tools
    expect(shelve(library.all()).shelves.find((f) => f.id === TOOLS_ID)?.apps).toEqual(["tool-text-roman", "tool-render-pdf", "tool-text-uppercase"]);
  });

  it("the Tools folder lists its tools under their group, with no Rename or Delete", () => {
    tools("tool-text-uppercase", "tool-render-pdf");
    function Home() {
      const m = useAppMenu();
      return <><Tile label="Tools" width={80} onPress={() => m.folder(shelve(library.all()).shelves[0])}>{null}</Tile>{m.node}</>;
    }
    render(<Home />);
    fireEvent.click(screen.getByLabelText("Tools"));
    expect(labels()).toEqual(["Render PDF", "Uppercase"]);
    expect(screen.getByText("PDF")).toBeTruthy();
    expect(screen.getByText("Text")).toBeTruthy();
  });

  it("a folder section opens and closes (remembered on this device) and holds for its menu", () => {
    newFolder("Work", "notes");
    const held = vi.fn();
    function List() {
      const [, redraw] = useReducer((n: number) => n + 1, 0);
      useEffect(() => onHome(redraw), []);
      return <>{shelve(library.all()).shelves.map((f) => <Fold key={f.id} f={f} row={(a) => <Text>{a.name}</Text>} onHold={() => held(f.name)} />)}</>;
    }
    render(<List />);
    const head = () => screen.getByRole("button", { name: "Folder Work" });
    expect(head().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Notes")).toBeNull();
    act(() => fireEvent.click(head()));
    expect(head().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Notes")).toBeTruthy();
    expect(opened()).toEqual([folders()[0].id]);
    fireEvent.contextMenu(head());
    expect(held).toHaveBeenCalledWith("Work");
    cleanup();
    render(<List />);
    expect(screen.getByText("Notes")).toBeTruthy(); // still open
    act(() => fireEvent.click(head()));
    expect(opened()).toEqual([]);
  });

  it("the Index home shows folders as sections and search finds one by name; Command shows four of its apps in one tile", async () => {
    globalThis.localStorage.setItem("utopia:home", "index");
    newFolder("Weekend plans", "notes", "habits");
    render(<HomeScreen />);
    expect(screen.getByRole("button", { name: "Folder Weekend plans" }).getAttribute("aria-expanded")).toBe("false");
    fireEvent.change(screen.getByPlaceholderText(/^Search/), { target: { value: "weekend" } });
    expect(screen.getByText("Folder · 2 apps")).toBeTruthy();
    press("Folder Weekend plans");
    expect(labels()).toContain("Rename folder");
    expect(screen.getByRole("button", { name: "Habits" })).toBeTruthy();
    cleanup();

    globalThis.localStorage.setItem("utopia:home", "command");
    ["reading-list", "bird-sightings", "my-day"].forEach((id) => library.install(load(id)));
    ["money", "reading-list", "bird-sightings", "my-day"].forEach((id) => moveTo(id, folders()[0].id));
    render(<HomeScreen />);
    const tile = screen.getByLabelText("Folder Weekend plans"), icons = (id: string) => library.get(id)!.utopia.icon!;
    expect(["notes", "habits", "money", "reading-list"].every((id) => tile.textContent!.includes(icons(id)))).toBe(true); // the first four
    expect(tile.textContent!.includes(icons("bird-sightings"))).toBe(false);
  });
});
