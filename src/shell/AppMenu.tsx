// The long-press menu on any app (home tiles, rows and dock, the sidebar), and a folder opened: one kit Menu per screen.
// Moving between them (Move to…, an app held inside a folder) swaps the rows of the open Menu rather than stacking sheets.
import * as Clipboard from "expo-clipboard";
import { router, usePathname } from "expo-router";
import { useState, type ReactNode } from "react";
import { Platform } from "react-native";
import { Menu, toast, type MenuItem } from "../renderer/ui";
import { library, linkFor } from "../utopia/device";
import { AppIcon, useIconPicker } from "./AppIcon";
import type { HomeFolder } from "../utopia/folder";
import { deleteFolder, folderOf, folders, moveTo, newFolder, renameFolder, togglePin } from "../utopia/home";
import type { UtopiaPackage } from "../utopia/package";
import { TOOLS_ID, toolGroup } from "./Folders";
import { lockItems } from "./LockedApp";
import { removeApp } from "./undo";

type Open = { app: UtopiaPackage; move?: boolean } | { folder: HomeFolder } | null;

async function share(a: UtopiaPackage) {
  const link = linkFor(a);
  try {
    if (Platform.OS === "web" && navigator.share) return void (await navigator.share({ title: a.name, url: link }).catch(() => undefined));
    await Clipboard.setStringAsync(link);
    toast("Link copied — anyone can open it");
  } catch {
    toast("Couldn't copy the link");
  }
}

/** `node` goes once on the screen; `app(a)` opens an app's menu, `folder(f)` a folder: its apps, Rename and Delete (Tools, worked out, has neither: its apps by group). */
export function useAppMenu(): { node: ReactNode; app: (a: UtopiaPackage) => void; folder: (f: HomeFolder) => void } {
  const [on, setOn] = useState<Open>(null), path = usePathname(), picker = useIconPicker();
  const appItems = (a: UtopiaPackage): MenuItem[] => {
    const id = a.utopia.id;
    return [
      { label: library.pinned().includes(id) ? "Unpin" : "Pin", icon: "push-pin", onPress: () => toast(`${togglePin(id) ? "Pinned" : "Unpinned"} ${a.name}`) },
      { label: "Move to…", icon: "drive-file-move", onPress: () => setOn({ app: a, move: true }) }, // pressing a row closes the Menu; this opens it again in the same render
      { label: "Share", icon: "ios-share", onPress: () => void share(a) },
      { label: "Change icon", icon: "palette", onPress: () => picker.open(a) },
      ...lockItems(a),
      { label: "Remove", icon: "delete-outline", danger: true, ask: { title: `Remove ${a.name}?`, note: "The app and its data leave this device.", yes: "Remove" },
        onPress: () => (toast(`Removed ${a.name}`, removeApp(id)), path === `/app/${id}` && router.replace("/")) },
    ];
  };
  const moveItems = (a: UtopiaPackage): MenuItem[] => {
    const id = a.utopia.id, here = folderOf(id);
    return [
      ...folders().filter((f) => f.id !== here?.id).map((f) => ({ label: f.name, icon: "folder", onPress: () => (moveTo(id, f.id), toast(`Moved ${a.name} to ${f.name}`)) })),
      ...(here ? [{ label: `Out of ${here.name}`, icon: "drive-file-move-rtl", onPress: () => (moveTo(id), toast(`Moved ${a.name} out of ${here.name}`)) }] : []),
      { label: "New folder", icon: "create-new-folder", name: { yes: "Create", onName: (n) => { const made = newFolder(n, id); toast(`Moved ${a.name} to ${folders().find((f) => f.id === made)?.name}`); } } },
    ];
  };
  const folderItems = (f: HomeFolder): MenuItem[] => [
    ...f.apps.flatMap((id) => library.get(id) ?? []).map((a) => ({
      label: a.name, left: <AppIcon app={a} size={28} />, onLongPress: () => setOn({ app: a }), group: f.id === TOOLS_ID ? toolGroup(a.utopia.id) : undefined,
      onPress: () => router.push({ pathname: "/app/[id]", params: { id: a.utopia.id } }),
    })),
    ...(f.id === TOOLS_ID ? [] : [
      { label: "Rename folder", icon: "drive-file-rename-outline", name: { value: f.name, yes: "Rename", onName: (n: string) => renameFolder(f.id, n) } },
      { label: "Delete folder", icon: "folder-delete", danger: true, onPress: () => toast(`Deleted ${f.name}; its apps are back on the home screen`, deleteFolder(f.id)) }, // nothing is lost: no question, just Undo
    ]),
  ];
  const items = !on ? [] : "folder" in on ? folderItems(on.folder) : on.move ? moveItems(on.app) : appItems(on.app);
  const title = !on ? "" : "folder" in on ? on.folder.name : on.move ? `Move ${on.app.name} to…` : on.app.name;
  return { node: <>{picker.node}<Menu open={!!on} onClose={() => setOn(null)} title={title} items={items} /></>, app: (a) => setOn({ app: a }), folder: (f) => setOn({ folder: f }) };
}
