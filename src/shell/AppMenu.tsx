// The long-press menu on any app (home tiles, rows and dock, the sidebar), and a folder opened: one kit Menu per screen.
// Moving between them (Move to…, an app held inside a folder) swaps the rows of the open Menu rather than stacking sheets.
import * as Clipboard from "expo-clipboard";
import { router, usePathname } from "expo-router";
import { useState, type ReactNode } from "react";
import { Platform } from "react-native";
import { Menu, toast, type MenuItem } from "../renderer/ui";
import { WHY, undoEdit } from "../utopia/aiedit";
import { library, linkFor } from "../utopia/device";
import { AppIcon, useIconPicker } from "./AppIcon";
import type { HomeFolder } from "../utopia/folder";
import { archived, deleteFolder, folderOf, folders, moveTo, newFolder, renameFolder, setArchived, togglePin } from "../utopia/home";
import type { UtopiaPackage } from "../utopia/package";
import { t } from "./strings";
import { TOOLS_ID, toolGroup } from "./Folders";
import { lockItems } from "./LockedApp";
import { removeApp } from "./undo";

import { w } from "./strings/localize";
type Open = { app: UtopiaPackage; move?: boolean } | { folder: HomeFolder } | null;

async function share(a: UtopiaPackage) {
  const link = linkFor(a);
  try {
    if (Platform.OS === "web" && navigator.share) return void (await navigator.share({ title: a.name, url: link }).catch(() => undefined));
    await Clipboard.setStringAsync(link);
    toast(t("menu.copied"));
  } catch {
    toast(t("menu.copyFailed"));
  }
}

/** `node` goes once on the screen; `app(a)` opens an app's menu, `folder(f)` a folder: its apps, Rename and Delete (Tools, worked out, has neither: its apps by group). */
export function useAppMenu(): { node: ReactNode; app: (a: UtopiaPackage) => void; folder: (f: HomeFolder) => void } {
  const [on, setOn] = useState<Open>(null), path = usePathname(), picker = useIconPicker();
  const appItems = (a: UtopiaPackage): MenuItem[] => {
    const id = a.utopia.id;
    return [
      { label: w("Settings"), icon: "settings", onPress: () => router.push(`/app/${id}/settings` as never) }, // its options, people, permissions, data (ADR 0029)
      { label: t(library.pinned().includes(id) ? "menu.unpin" : "menu.pin"), icon: "push-pin", onPress: () => toast(t(togglePin(id) ? "menu.pinned" : "menu.unpinned", { app: a.name })) },
      { label: t("menu.move"), icon: "drive-file-move", onPress: () => setOn({ app: a, move: true }) }, // pressing a row closes the Menu; this opens it again in the same render
      { label: archived().includes(id) ? w("Unarchive") : w("Archive"), icon: archived().includes(id) ? "unarchive" : "archive", onPress: () => (setArchived(id, !archived().includes(id)), toast(archived().includes(id) ? w("Archived {name}: search still finds it", { name: a.name }) : w("Unarchived {name}", { name: a.name }))) },
      ...(library.history(id).some((h) => h.why === WHY) ? [{ label: w("Undo the last AI edit"), icon: "undo", onPress: () => (undoEdit(id), toast(w("{name} is back as before the AI edit", { name: a.name }))) }] : []),
      { label: t("menu.share"), icon: "ios-share", onPress: () => void share(a) },
      { label: t("menu.icon"), icon: "palette", onPress: () => picker.open(a) },
      ...lockItems(a),
      { label: t("menu.remove"), icon: "delete-outline", danger: true, ask: { title: t("menu.removeQ", { app: a.name }), note: t("menu.removeNote"), yes: t("menu.remove") },
        onPress: () => (toast(w("Removed {name}", { name: a.name }), removeApp(id)), path === `/app/${id}` && router.replace("/")) },
    ];
  };
  const moveItems = (a: UtopiaPackage): MenuItem[] => {
    const id = a.utopia.id, here = folderOf(id);
    return [
      ...folders().filter((f) => f.id !== here?.id).map((f) => ({ label: f.name, icon: "folder", onPress: () => (moveTo(id, f.id), toast(w("Moved {name} to {name2}", { name: a.name, name2: f.name }))) })),
      ...(here ? [{ label: w("Out of {name}", { name: here.name }), icon: "drive-file-move-rtl", onPress: () => (moveTo(id), toast(w("Moved {name} out of {name2}", { name: a.name, name2: here.name }))) }] : []),
      { label: t("menu.newFolder"), icon: "create-new-folder", name: { yes: t("menu.create"), onName: (n) => { const made = newFolder(n, id); toast(t("menu.movedTo", { app: a.name, folder: folders().find((f) => f.id === made)?.name ?? n })); } } },
    ];
  };
  const folderItems = (f: HomeFolder): MenuItem[] => [
    ...f.apps.flatMap((id) => library.get(id) ?? []).map((a) => ({
      label: a.name, left: <AppIcon app={a} size={28} />, onLongPress: () => setOn({ app: a }), group: f.id === TOOLS_ID ? toolGroup(a.utopia.id) : undefined,
      onPress: () => router.push({ pathname: "/app/[id]", params: { id: a.utopia.id } }),
    })),
    ...(f.id === TOOLS_ID ? [] : [
      { label: t("menu.renameFolder"), icon: "drive-file-rename-outline", name: { value: f.name, yes: t("menu.rename"), onName: (n: string) => renameFolder(f.id, n) } },
      { label: t("menu.deleteFolder"), icon: "folder-delete", danger: true, onPress: () => toast(t("menu.deletedFolder", { folder: f.name }), deleteFolder(f.id)) }, // nothing is lost: no question, just Undo
    ]),
  ];
  const items = !on ? [] : "folder" in on ? folderItems(on.folder) : on.move ? moveItems(on.app) : appItems(on.app);
  const title = !on ? "" : "folder" in on ? on.folder.name : on.move ? w("Move {name} to…", { name: on.app.name }) : on.app.name;
  return { node: <>{picker.node}<Menu open={!!on} onClose={() => setOn(null)} title={title} items={items} /></>, app: (a) => setOn({ app: a }), folder: (f) => setOn({ folder: f }) };
}
