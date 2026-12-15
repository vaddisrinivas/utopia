// Folders as the homes and the sidebar show them: yours (home.ts), then Tools, worked out from the built-in tools you have.
// Tools is never stored, so it doesn't sync as a folder: each device groups its own tools, and filing one in your own folder takes it out.
import { t as tr } from "./strings";
import { Fragment, type ReactNode } from "react";
import { Text, View } from "react-native";
import { Image } from "expo-image";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Icon, Row } from "../renderer/ui";
import type { HomeFolder } from "../../packages/sync/folder";
import { library } from "../../packages/device/device";
import { folderCover, folders, installed, opened, toggleOpen } from "../../packages/device/home";
import type { UtopiaPackage } from "../../packages/runtime/package";
import { toolGroup as hostGroup } from "../../packages/ai/toolhost";

import { w } from "./strings/localize";
const { color: c, size: t, space: s } = theme;

/** The Tools folder's id: a stored folder's id is hex (newId), so it can't be one. */
export const TOOLS_ID = ":tools";
/** A built-in tool app's group as a heading ("Text", "PDF"), else undefined. */
export const toolGroup = (id: string) => (id.startsWith("tool-") ? hostGroup(id) : undefined);

/** A folder with its installed apps. */
export type Shelf = HomeFolder & { list: UtopiaPackage[] };
/** Your folders (installed apps, in their order), then Tools (built-in tools you haven't filed, by group, then name); `loose` is the rest, in the order given. */
export function shelve(apps: UtopiaPackage[]): { shelves: Shelf[]; loose: UtopiaPackage[] } {
  const byId = new Map(apps.map((a) => [a.utopia.id, a])), g = (a: UtopiaPackage) => toolGroup(a.utopia.id) ?? "";
  const shelves: Shelf[] = folders().map((f) => { const list = f.apps.flatMap((id) => byId.get(id) ?? []); return { ...f, apps: list.map((a) => a.utopia.id), list }; });
  const filed = new Set(shelves.flatMap((f) => f.apps));
  const tools = apps.filter((a) => !filed.has(a.utopia.id) && g(a)).sort((a, b) => g(a).localeCompare(g(b)) || a.name.localeCompare(b.name));
  if (tools.length) shelves.push({ id: TOOLS_ID, name: tr("launch.tools"), apps: tools.map((a) => a.utopia.id), list: tools });
  return { shelves, loose: apps.filter((a) => !filed.has(a.utopia.id) && !g(a)) };
}

/** Installed apps as the sidebar ranks them: pinned first, then most used. */
export function ranked(): UtopiaPackage[] {
  const use = library.usage(), pins = library.pinned(), score = (id: string) => (pins.includes(id) ? 1e9 : 0) + (use[id]?.n ?? 0);
  return installed().sort((a, b) => score(b.utopia.id) - score(a.utopia.id));
}
/** App ids in the order the sidebar shows them: loose apps, then each folder's. Apps in a closed folder aren't shown, so they're left out. */
export function railIds(): string[] {
  const { shelves, loose } = shelve(ranked()), open = opened();
  return [...loose, ...shelves.filter((f) => open.includes(f.id)).flatMap((f) => f.list)].map((a) => a.utopia.id);
}

/** A folder as one icon: your cover image when set, else its first four apps, small (an empty one shows a folder). */
function FolderIcon({ f, size = 56 }: { f: Shelf; size?: number }) {
  const cover = folderCover(f.id);
  if (cover) return <Image source={{ uri: cover }} accessibilityIgnoresInvertColors style={{ width: size, height: size, borderRadius: size * 0.28 }} contentFit="cover" />;
  if (!f.list.length) return <Icon size={size}>{glyph("folder", size * 0.5, c.text)}</Icon>;
  const m = Math.floor(size * 0.36), gap = Math.floor((size - 2 * m) / 3), pad = (size - 2 * m - gap) / 2; // two across, whole pixels
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: c.raised, padding: pad, gap, flexDirection: "row", flexWrap: "wrap", alignContent: "flex-start" }}>
      {f.list.slice(0, 4).map((a) => <Icon key={a.utopia.id} icon={a.utopia.icon} color={a.utopia.color} size={m} />)}
    </View>
  );
}

/**
 * A folder as a list section (the sidebar, the Index home): its header opens and closes it (remembered on this device) and holds for its menu;
 * open, its apps under it (Tools by group). In the sidebar (`nav`) a closed folder lights up when the app on screen (`here`, the path) is in it.
 */
export function Fold({ f, row, onHold, nav, here }: { f: Shelf; row: (a: UtopiaPackage) => ReactNode; onHold?: () => void; nav?: boolean; here?: string }) {
  const open = opened().includes(f.id), g = (i: number) => (f.id === TOOLS_ID && i >= 0 ? toolGroup(f.list[i].utopia.id) : undefined);
  return (
    <>
      <Row line={!nav} on={nav ? !open && f.apps.some((id) => here === `/app/${id}`) : undefined} expanded={open} accessibilityLabel={w("Folder {name}", { name: f.name })} title={f.name} onPress={() => toggleOpen(f.id)} onLongPress={onHold}
        left={<View style={{ width: nav ? 24 : 32, alignItems: "center" }}>{glyph(open ? "mdi:folder-open-outline" : "mdi:folder-outline", 20, c.muted)}</View>}
        right={<View style={{ flexDirection: "row", alignItems: "center", gap: s(1) }}><Text style={{ color: c.muted, fontSize: t.sm, fontWeight: "600" }}>{f.list.length}</Text>{glyph(open ? "expand-less" : "expand-more", 18, c.muted)}</View>} />
      {open && (
        <View style={{ paddingLeft: s(nav ? 3 : 4) }}>
          {f.list.map((a, i) => (
            <Fragment key={a.utopia.id}>
              {g(i) && g(i) !== g(i - 1) ? <Text style={{ color: c.muted, fontSize: t.xs, marginTop: s(2), marginLeft: nav ? s(2) : 0 }}>{g(i)}</Text> : null}
              {row(a)}
            </Fragment>
          ))}
        </View>
      )}
    </>
  );
}
